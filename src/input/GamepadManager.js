import { AXIS, BUTTON } from './bindings.js';
import { loadControllerSettings, normalizeControllerSettings, saveControllerSettings } from './ControllerSettings.js';
import { padIndexFor, padStickSideFor } from './PadBindingsRuntime.js';

/** Minimum remapped stick magnitude (0 to 1) that counts as a deliberate push. */
const STICK_CLAIM_MIN = 0.1;

/**
 * Apply radial deadzone; returns 0 inside zone, remapped outside.
 * @param {number} x
 * @param {number} y
 * @param {number} deadzone
 */
export function applyDeadzone2D(x, y, deadzone) {
  const mag = Math.hypot(x, y);
  if (mag <= deadzone || mag === 0) return { x: 0, y: 0, mag: 0 };
  const scale = (mag - deadzone) / (1 - deadzone);
  const nx = (x / mag) * Math.min(1, scale);
  const ny = (y / mag) * Math.min(1, scale);
  return { x: nx, y: ny, mag: Math.min(1, scale) };
}

/**
 * @param {number} value
 * @param {number} deadzone
 */
export function applyDeadzone1D(value, deadzone) {
  const v = Number.isFinite(value) ? value : 0;
  const a = Math.abs(v);
  if (a <= deadzone) return 0;
  const sign = v < 0 ? -1 : 1;
  return sign * Math.min(1, (a - deadzone) / (1 - deadzone));
}

function buttonValue(pad, index) {
  const button = pad.buttons?.[index];
  if (!button) return 0;
  if (typeof button === 'object') {
    if (typeof button.value === 'number') return button.value;
    return button.pressed ? 1 : 0;
  }
  return button ? 1 : 0;
}

function buttonPressed(pad, index, threshold) {
  return buttonValue(pad, index) >= threshold;
}

function axisValue(pad, index) {
  const v = pad.axes?.[index];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function looksLikeDualShock(pad) {
  const id = String(pad?.id || '').toLowerCase();
  return id.includes('dualshock')
    || id.includes('wireless controller')
    || id.includes('054c')
    || id.includes('playstation')
    || id.includes('ds4');
}

export class GamepadManager {
  constructor(settings = loadControllerSettings()) {
    this.settings = normalizeControllerSettings(settings);
    this.index = null;
    this.padId = '';
    this.connected = false;
    /** True once getPad has returned the device. Browsers hide a pad until its first button press. */
    this.awake = false;
    this.prevButtons = new Float32Array(20);
    this.l2Armed = true;
    this.r2Armed = true;
    this.onConnect = null;
    this.onDisconnect = null;

    this.handleConnect = (event) => {
      this.adoptPad(event.gamepad);
      this.onConnect?.(event.gamepad);
    };
    this.handleDisconnect = (event) => {
      if (this.index != null && event.gamepad?.index === this.index) {
        this.clearPad();
        this.onDisconnect?.(event.gamepad);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', this.handleConnect);
      window.addEventListener('gamepaddisconnected', this.handleDisconnect);
      this.scan();
    }
  }

  dispose() {
    if (typeof window === 'undefined') return;
    window.removeEventListener('gamepadconnected', this.handleConnect);
    window.removeEventListener('gamepaddisconnected', this.handleDisconnect);
  }

  /** @param {Partial<import('./ControllerSettings.js').ControllerSettingsData>} patch */
  updateSettings(patch) {
    this.settings = normalizeControllerSettings({ ...this.settings, ...patch });
    saveControllerSettings(this.settings);
    return this.settings;
  }

  scan() {
    const pads = this.listPads();
    if (!pads.length) {
      this.clearPad();
      return null;
    }
    const preferred = pads.find((pad) => pad.mapping === 'standard')
      || pads.find((pad) => looksLikeDualShock(pad))
      || pads[0];
    this.adoptPad(preferred);
    return preferred;
  }

  listPads() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    return [...navigator.getGamepads()].filter(Boolean);
  }

  adoptPad(pad) {
    if (!pad) return;
    this.index = pad.index;
    this.padId = pad.id || '';
    this.connected = true;
  }

  clearPad() {
    this.index = null;
    this.padId = '';
    this.connected = false;
    this.awake = false;
    this.prevButtons.fill(0);
    this.disarmTriggers();
  }

  disarmTriggers() {
    this.l2Armed = false;
    this.r2Armed = false;
  }

  getPad() {
    if (!this.settings.enabled) return null;
    const pads = this.listPads();
    if (this.index == null) {
      if (!pads.length) return null;
      this.adoptPad(pads.find((pad) => pad.mapping === 'standard') || pads[0]);
    }
    const pad = pads.find((entry) => entry.index === this.index) || null;
    if (!pad) {
      this.clearPad();
      return null;
    }
    this.connected = true;
    this.awake = true;
    return pad;
  }

  /**
   * Record the current button state as the edge baseline without producing edges.
   * Call this while another screen owns the pad, so a button that is still held when
   * polling resumes is not reported as a new press.
   */
  syncEdges() {
    const pad = this.getPad();
    if (!pad) return;
    for (let i = 0; i < this.prevButtons.length; i += 1) {
      this.prevButtons[i] = buttonValue(pad, i);
    }
  }

  /**
   * Snapshot analogue + digital edges for the active profile.
   * @param {'onFoot' | 'vehicle'} profile
   * @param {number} [dt]
   */
  poll(profile = 'onFoot', dt = 1 / 60) {
    const empty = this.emptySnapshot();
    const pad = this.getPad();
    if (!pad) return empty;

    const s = this.settings;
    const threshold = s.triggerThreshold;
    const moveSide = padStickSideFor('padMove') || 'left';
    const lookSide = padStickSideFor('padLook') || 'right';
    const readStick = (side) => {
      if (side === 'right') {
        return applyDeadzone2D(
          axisValue(pad, AXIS.rightX),
          axisValue(pad, AXIS.rightY),
          s.rightDeadzone,
        );
      }
      return applyDeadzone2D(
        axisValue(pad, AXIS.leftX),
        axisValue(pad, AXIS.leftY),
        s.leftDeadzone,
      );
    };
    const left = readStick(moveSide);
    const right = readStick(lookSide);

    let l2 = buttonValue(pad, BUTTON.l2);
    let r2 = buttonValue(pad, BUTTON.r2);
    if (!this.l2Armed) {
      if (l2 < threshold) this.l2Armed = true;
      else l2 = 0;
    }
    if (!this.r2Armed) {
      if (r2 < threshold) this.r2Armed = true;
      else r2 = 0;
    }

    const pressed = (index) => {
      if (index == null || index < 0) return false;
      return buttonPressed(pad, index, index === BUTTON.l2 || index === BUTTON.r2 ? threshold : 0.5);
    };
    const edge = (index) => {
      if (index == null || index < 0) return false;
      const now = buttonValue(pad, index);
      const was = this.prevButtons[index] || 0;
      const gate = index === BUTTON.l2 || index === BUTTON.r2 ? threshold : 0.5;
      return now >= gate && was < gate;
    };
    const actionEdge = (actionId) => {
      const index = padIndexFor(actionId);
      if (index == null) return false;
      if (index === BUTTON.l2 && !this.l2Armed) return false;
      if (index === BUTTON.r2 && !this.r2Armed) return false;
      return edge(index);
    };
    const actionPressed = (actionId) => pressed(padIndexFor(actionId));
    const actionValue = (actionId) => {
      const index = padIndexFor(actionId);
      if (index == null) return 0;
      let value = buttonValue(pad, index);
      if (index === BUTTON.l2 && !this.l2Armed) value = 0;
      if (index === BUTTON.r2 && !this.r2Armed) value = 0;
      return value;
    };

    const aimBrakeValue = actionValue('padAimBrake');
    const fireValue = actionValue('padFire');

    // A resting stick can read just above its dead zone; only a clear push claims the device.
    const meaningful = left.mag >= STICK_CLAIM_MIN
      || right.mag >= STICK_CLAIM_MIN
      || aimBrakeValue >= threshold
      || fireValue >= threshold
      || [...Array(18).keys()].some((i) => pressed(i) && i !== BUTTON.l2 && i !== BUTTON.r2);

    const lookYSign = s.invertY ? -1 : 1;
    const sens = s.cameraSensitivity;
    // Hold R3 (right stick click) = 3× look speed on foot and in the truck.
    const lookBoost = actionPressed('padCameraReset') ? 3 : 1;
    // Look axes as rad/s (Camera.addLookStick multiplies by dt once).
    const lookRate = 2.8 * sens * lookBoost;

    /** @type {import('./bindings.js').InputProfile extends string ? object : object} */
    const snapshot = {
      connected: true,
      meaningful,
      profile,
      moveX: left.x,
      moveY: -left.y,
      lookX: right.x * lookRate,
      lookY: right.y * lookRate * lookYSign,
      // Discrete cockpit controls use the stick without look sensitivity or Y inversion.
      lookStickX: right.x,
      lookStickY: right.y,
      lookMag: right.mag,
      throttle: 0,
      brakeAxis: 0,
      steer: 0,
      aiming: false,
      fireEdge: false,
      jumpEdge: false,
      cabinViewEdge: false,
      reloadEdge: false,
      interactEdge: false,
      exitEdge: false,
      handbrake: false,
      prevWeaponEdge: false,
      nextWeaponEdge: false,
      sprintEdge: false,
      sprintHeld: false,
      cameraResetEdge: false,
      cruiseEdge: false,
      parkEdge: false,
      neutralEdge: false,
      pauseEdge: false,
      mapEdge: false,
      equipmentEdge: false,
      aimUp: false,
      aimDown: false,
      aimLeft: false,
      aimRight: false,
      pad,
    };

    snapshot.fireEdge = actionEdge('padFire');

    if (profile === 'vehicle') {
      snapshot.steer = left.x;
      snapshot.brakeAxis = aimBrakeValue;
      if (left.y < -0.05) {
        snapshot.throttle = Math.min(1, -left.y);
      }
      snapshot.exitEdge = actionEdge('padInteractExit');
      // Circle = Park; L3 = Neutral (cruise stays on keyboard Z only).
      snapshot.parkEdge = actionEdge('padReloadHandbrake');
      snapshot.neutralEdge = actionEdge('padSprintCruise');
      // Tap R3 with stick centred = reset; hold R3 while looking = 3× speed only.
      snapshot.cameraResetEdge = actionEdge('padCameraReset') && right.mag < 0.25;
      snapshot.cabinViewEdge = actionEdge('padJump'); // Square shares the on-foot jump binding.
      snapshot.equipmentEdge = actionEdge('padEquipment');
      snapshot.aimUp = actionPressed('padAimUp');
      snapshot.aimDown = actionPressed('padAimDown');
      snapshot.aimLeft = actionPressed('padAimLeft');
      snapshot.aimRight = actionPressed('padAimRight');
      snapshot.prevWeaponEdge = actionEdge('padPrevWeapon');
      snapshot.nextWeaponEdge = actionEdge('padNextWeapon');
    } else {
      snapshot.aiming = aimBrakeValue >= threshold;
      snapshot.jumpEdge = actionEdge('padJump');
      snapshot.reloadEdge = actionEdge('padReloadHandbrake');
      snapshot.interactEdge = actionEdge('padInteractExit');
      snapshot.sprintHeld = actionPressed('padSprintCruise');
      snapshot.sprintEdge = actionEdge('padSprintCruise');
      snapshot.cameraResetEdge = actionEdge('padCameraReset') && right.mag < 0.25;
      snapshot.equipmentEdge = actionEdge('padEquipment');
      snapshot.prevWeaponEdge = actionEdge('padPrevWeapon');
      snapshot.nextWeaponEdge = actionEdge('padNextWeapon');
    }

    snapshot.pauseEdge = actionEdge('padPause')
      || (padIndexFor('padPause') !== BUTTON.ps && edge(BUTTON.ps));
    // Field Kit = Tab: always accept Touch Pad click, plus the bound padMap action.
    snapshot.mapEdge = actionEdge('padMap')
      || edge(BUTTON.touchpad)
      || (padIndexFor('padMap') !== BUTTON.share && edge(BUTTON.share));

    for (let i = 0; i < this.prevButtons.length; i += 1) {
      this.prevButtons[i] = buttonValue(pad, i);
    }

    return snapshot;
  }

  emptySnapshot() {
    return {
      connected: false,
      meaningful: false,
      profile: 'onFoot',
      moveX: 0,
      moveY: 0,
      lookX: 0,
      lookY: 0,
      lookStickX: 0,
      lookStickY: 0,
      lookMag: 0,
      throttle: 0,
      brakeAxis: 0,
      steer: 0,
      aiming: false,
      fireEdge: false,
      jumpEdge: false,
      cabinViewEdge: false,
      reloadEdge: false,
      interactEdge: false,
      exitEdge: false,
      handbrake: false,
      prevWeaponEdge: false,
      nextWeaponEdge: false,
      sprintEdge: false,
      sprintHeld: false,
      cameraResetEdge: false,
      cruiseEdge: false,
      parkEdge: false,
      neutralEdge: false,
      pauseEdge: false,
      mapEdge: false,
      equipmentEdge: false,
      aimUp: false,
      aimDown: false,
      aimLeft: false,
      aimRight: false,
      pad: null,
    };
  }

  /**
   * @param {number} [duration]
   * @param {number} [strong]
   * @param {number} [weak]
   */
  vibrate(duration = 40, strong = 0.35, weak = 0.15) {
    if (!this.settings.vibrationEnabled) return false;
    const pad = this.getPad();
    if (!pad) return false;
    const actuator = pad.vibrationActuator;
    if (actuator?.playEffect) {
      actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration,
        weakMagnitude: weak,
        strongMagnitude: strong,
      }).catch(() => {});
      return true;
    }
    if (typeof pad.hapticActuators?.[0]?.pulse === 'function') {
      pad.hapticActuators[0].pulse(strong, duration);
      return true;
    }
    return false;
  }
}
