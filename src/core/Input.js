import { GamepadManager } from '../input/GamepadManager.js';
import { codeFor, codesFor, downAction, consumeAction } from '../input/KeyBindingsRuntime.js';
import {
  ACTION_ALIASES,
  AXIS_NAMES,
  DEVICE_SWITCH_MS,
  MODIFIER_ONLY_CODES,
  MOUSE_MOVE_PX,
} from '../input/InputConfig.js';

const NEUTRAL = {
  accelerate: false,
  brake: false,
  reverse: false,
  left: false,
  right: false,
  handbrake: false,
  gear: 'N',
  throttle: 0,
  brakeAxis: 0,
  steer: 0,
};

const STICK_HOLD = 0.35;

/** Input types that accept typed text or use the arrow keys themselves. */
const TEXT_INPUT_TYPES = new Set([
  'text', 'search', 'password', 'email', 'url', 'tel', 'number', 'date', 'time',
  'datetime-local', 'month', 'week', 'range',
]);

/**
 * True when the key event target is a field that uses the keyboard itself
 * (text field, text area, list box, editable element). The game must leave such keys alone.
 * @param {EventTarget | null | undefined} target
 * @returns {boolean}
 */
export function isTypingTarget(target) {
  const element = /** @type {{ tagName?: string, type?: string, isContentEditable?: boolean } | null} */ (target);
  if (!element || typeof element.tagName !== 'string') return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = String(element.type || 'text').toLowerCase();
    return TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/**
 * Centralised input manager: keyboard, mouse, and gamepad feed one action/axis API.
 * Game owns a single instance and calls pollGamepad() once per tick.
 */
export class Input {
  constructor() {
    this.keys = new Set();
    this.edges = new Set();
    /** Codes released since the last endFrame(). */
    this.released = new Set();
    this.held = new Set();
    this.gamepadHolds = new Set();
    /** @type {'keyboard' | 'mouse' | 'gamepad'} */
    this.activeDevice = 'keyboard';
    this._deviceChangedAt = 0;
    /** @type {Set<(device: string, previous: string) => void>} */
    this._deviceListeners = new Set();
    this._mouseX = 0;
    this._mouseY = 0;
    this._mouseReady = false;
    this.profile = 'onFoot';
    /** True while driving in the cockpit, so L3 resets the cabin view. */
    this.cockpit = false;
    this.moveX = 0;
    this.moveY = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.lookStickX = 0;
    this.lookStickY = 0;
    /** Look stick magnitude 0–1 after deadzone (gamepad only). */
    this.lookMag = 0;
    /** Physical right-stick click. Truck cursor uses this, and it is not a binding. */
    this.rightStickClick = false;
    this.throttle = 0;
    this.brakeAxis = 0;
    this.steer = 0;
    this.aiming = false;
    /** On foot: L3 held = temporary run. L1 toggles walk / run. */
    this.sprintHeld = false;
    this.paused = false;
    /** Gamepad-only action edges consumed by Game. */
    this.padActions = {
      fire: false,
      reload: false,
      prevWeapon: false,
      nextWeapon: false,
      pause: false,
      map: false,
      gunTarget: false,
      interact: false,
      confirm: false,
      cancel: false,
      cabinReset: false,
    };
    /** When true, Cross = Yes and Circle = No for Y/N prompts. */
    this.promptModal = false;
    this.gamepad = new GamepadManager();
    this.gamepad.onDisconnect = () => this.onGamepadDisconnect();

    this.onKeyDown = (event) => {
      // A text field handles its own keys: Space, arrows, Home and Delete must reach it.
      if (isTypingTarget(event.target)) return;
      // Let a focused dashboard button take Space without also jumping.
      if (event.code === 'Space' && event.target?.hasAttribute?.('data-ui-space')) return;
      if (
        event.code === 'Space'
        || event.code.startsWith('Arrow')
        || event.code === 'Home'
        || event.code === 'Insert'
        || event.code === 'Delete'
        || event.code === 'PageUp'
        || event.code === 'PageDown'
        || event.code === 'F1'
        || event.code === 'F2'
      ) {
        event.preventDefault();
      }
      if (event.repeat) return;
      if (!this.keys.has(event.code)) this.edges.add(event.code);
      this.keys.add(event.code);
      if (!MODIFIER_ONLY_CODES.has(event.code)) {
        this.setActiveDevice('keyboard');
      }
    };
    this.onKeyUp = (event) => {
      if (this.keys.has(event.code)) this.released.add(event.code);
      this.keys.delete(event.code);
    };
    this.onBlur = () => {
      for (const code of this.keys) this.released.add(code);
      this.keys.clear();
      this.held.clear();
      this.clearGamepadHolds();
      this.clearAxes();
    };
    this.onMouseDown = () => {
      this.setActiveDevice('mouse');
    };
    this.onMouseMove = (event) => {
      const x = event.clientX;
      const y = event.clientY;
      if (!this._mouseReady) {
        this._mouseX = x;
        this._mouseY = y;
        this._mouseReady = true;
        return;
      }
      const dx = x - this._mouseX;
      const dy = y - this._mouseY;
      this._mouseX = x;
      this._mouseY = y;
      if (dx * dx + dy * dy >= MOUSE_MOVE_PX * MOUSE_MOVE_PX) {
        // A held stick keeps the pad in charge, so cockpit mouse jitter cannot hide the cursor.
        if (this.padStickHeld()) return;
        this.setActiveDevice('mouse');
      }
    };
    this.onMouseWheel = () => {
      this.setActiveDevice('mouse');
    };

    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousedown', this.onMouseDown, true);
    window.addEventListener('mousemove', this.onMouseMove, true);
    window.addEventListener('wheel', this.onMouseWheel, { capture: true, passive: true });
  }

  /**
   * Call once at the end of each game tick after all wasReleased consumers.
   */
  endFrame() {
    this.released.clear();
  }

  /**
   * @param {'keyboard' | 'mouse' | 'gamepad'} device
   * @param {{ force?: boolean }} [opts]
   */
  setActiveDevice(device, opts = {}) {
    if (device !== 'keyboard' && device !== 'mouse' && device !== 'gamepad') return;
    if (device === this.activeDevice) return;
    const now = performance.now();
    if (!opts.force && now - this._deviceChangedAt < DEVICE_SWITCH_MS) return;
    const previous = this.activeDevice;
    this.activeDevice = device;
    this._deviceChangedAt = now;
    for (const cb of this._deviceListeners) {
      try {
        cb(device, previous);
      } catch (error) {
        console.warn('Input onDeviceChanged listener failed.', error);
      }
    }
  }

  /**
   * @param {(device: string, previous: string) => void} callback
   * @returns {() => void} unsubscribe
   */
  onDeviceChanged(callback) {
    if (typeof callback !== 'function') return () => {};
    this._deviceListeners.add(callback);
    return () => {
      this._deviceListeners.delete(callback);
    };
  }

  /** Resolve friendly aliases to KeyBindings action ids. */
  resolveAction(action) {
    if (!action) return '';
    if (Object.prototype.hasOwnProperty.call(ACTION_ALIASES, action)) {
      return ACTION_ALIASES[action];
    }
    return action;
  }

  /**
   * Held this frame (keyboard, touch hold, or gamepad-bridged hold).
   * @param {string} action
   */
  isPressed(action) {
    const id = this.resolveAction(action);
    if (id === 'interact') return !!this.padActions.interact;
    if (id === 'sprint' || id === 'togglePace') {
      if (this.sprintHeld) return true;
    }
    return downAction(this, id);
  }

  /**
   * Edge: pressed since last consume (keyboard edge or gamepad pulse).
   * @param {string} action
   */
  wasPressed(action) {
    const id = this.resolveAction(action);
    if (id === 'interact') return this.consumePadAction('interact');
    if (id === 'pause' || id === 'pauseMenu') {
      return this.consumePadAction('pause') || consumeAction(this, 'pauseMenu');
    }
    return consumeAction(this, id);
  }

  /**
   * Edge: released since the last endFrame().
   * @param {string} action
   */
  wasReleased(action) {
    const id = this.resolveAction(action);
    let hit = false;
    for (const code of codesFor(id)) {
      if (code.startsWith('Mouse')) continue;
      if (this.released.has(code)) {
        this.released.delete(code);
        hit = true;
      }
    }
    return hit;
  }

  /**
   * @param {string} name moveX | moveY | lookX | lookY | throttle | brakeAxis | steer
   * @returns {number}
   */
  getAxis(name) {
    if (!AXIS_NAMES.includes(name)) return 0;
    const value = this[name];
    return Number.isFinite(value) ? value : 0;
  }

  /** Normalised locomotion stick / keys as { x, y } in [-1, 1]. */
  getMovement() {
    if (this.activeDevice === 'gamepad') {
      return { x: this.moveX, y: this.moveY };
    }
    const x = (this.down(codeFor('footRight')) ? 1 : 0)
      - (this.down(codeFor('footLeft')) ? 1 : 0);
    const y = (this.down(codeFor('footForward')) ? 1 : 0)
      - (this.down(codeFor('footBackward')) ? 1 : 0);
    return { x, y };
  }

  onGamepadDisconnect() {
    this.clearGamepadHolds();
    this.clearAxes();
    this.gamepad.disarmTriggers();
    this.setActiveDevice('keyboard', { force: true });
  }

  clearAxes() {
    this.moveX = 0;
    this.moveY = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.lookStickX = 0;
    this.lookStickY = 0;
    this.lookMag = 0;
    this.rightStickClick = false;
    this.throttle = 0;
    this.brakeAxis = 0;
    this.steer = 0;
    this.aiming = false;
    this.sprintHeld = false;
    this.padActions.gunTarget = false;
  }

  clearGamepadHolds() {
    for (const code of this.gamepadHolds) this.held.delete(code);
    this.gamepadHolds.clear();
  }

  setGamepadHold(code, active) {
    if (!code || code.startsWith('Mouse')) return;
    if (active) {
      this.held.add(code);
      this.gamepadHolds.add(code);
    } else if (this.gamepadHolds.has(code)) {
      this.held.delete(code);
      this.gamepadHolds.delete(code);
    }
  }

  /**
   * @param {'onFoot' | 'vehicle'} profile
   * @param {number} dt
   */
  setProfile(profile) {
    if (this.profile === profile) return;
    this.profile = profile;
    this.gamepad.disarmTriggers();
    this.clearGamepadHolds();
    this.clearAxes();
  }

  /**
   * Poll gamepad into holds/edges/axes. Call once per frame from Game.tick.
   * @param {'onFoot' | 'vehicle'} profile
   * @param {number} dt
   */
  pollGamepad(profile, dt) {
    this.setProfile(profile);
    const snap = this.gamepad.poll(profile, dt);
    if (!this.gamepad.settings.enabled) {
      this.clearGamepadHolds();
      this.clearAxes();
      return snap;
    }

    if (snap.meaningful) this.setActiveDevice('gamepad', { force: true });

    this.moveX = snap.moveX;
    this.moveY = snap.moveY;
    this.lookX = snap.lookX;
    this.lookY = snap.lookY;
    this.lookStickX = snap.lookStickX ?? 0;
    this.lookStickY = snap.lookStickY ?? 0;
    this.lookMag = snap.lookMag ?? 0;
    this.rightStickClick = !!snap.rightStickClick;
    this.throttle = snap.throttle;
    this.brakeAxis = snap.brakeAxis;
    this.steer = snap.steer;
    this.aiming = !!snap.aiming;
    this.sprintHeld = profile === 'onFoot' && !!snap.sprintHeld;

    this.clearGamepadHolds();
    if (snap.pauseEdge) this.padActions.pause = true;
    if (snap.mapEdge) this.padActions.map = true;

    // Fixed dialog buttons are separate from the gameplay bindings on both profiles.
    this.padActions.confirm = this.promptModal && !!snap.confirmEdge;
    this.padActions.cancel = this.promptModal && !!snap.cancelEdge;
    this.padActions.gunTarget = !this.promptModal && !!snap.gunTargetEdge;
    if (this.promptModal) {
      return snap;
    }

    if (profile === 'onFoot') {
      this.setGamepadHold(codeFor('footForward'), this.moveY > STICK_HOLD);
      this.setGamepadHold(codeFor('footBackward'), this.moveY < -STICK_HOLD);
      this.setGamepadHold(codeFor('footLeft'), this.moveX < -STICK_HOLD);
      this.setGamepadHold(codeFor('footRight'), this.moveX > STICK_HOLD);
      if (snap.jumpEdge) this.pulse(codeFor('handbrakeJump'));
      if (snap.paceEdge) this.pulse(codeFor('togglePace'));
      if (snap.interactEdge) this.padActions.interact = true;
      if (snap.cameraResetEdge) this.pulse(codeFor('cameraReset'));
    } else {
      this.setGamepadHold(codeFor('moveForward'), this.moveY > STICK_HOLD || this.throttle > STICK_HOLD);
      this.setGamepadHold(codeFor('brake'), this.brakeAxis > this.gamepad.settings.triggerThreshold);
      this.setGamepadHold(codeFor('reverse'), this.moveY < -STICK_HOLD);
      this.setGamepadHold(codeFor('steerLeft'), this.steer < -STICK_HOLD);
      this.setGamepadHold(codeFor('steerRight'), this.steer > STICK_HOLD);
      this.setGamepadHold(codeFor('aimUp'), !!snap.aimUp);
      this.setGamepadHold(codeFor('aimDown'), !!snap.aimDown);
      this.setGamepadHold(codeFor('aimLeft'), !!snap.aimLeft);
      this.setGamepadHold(codeFor('aimRight'), !!snap.aimRight);
      if (snap.exitEdge) this.pulse(codeFor('exitVehicle'));
      if (snap.fireEdge) this.pulse(codeFor('fireWeapon'));
      if (snap.parkEdge) this.pulse(codeFor('park'));
      if (snap.neutralEdge) this.pulse(codeFor('neutral'));
      if (snap.cabinResetEdge) {
        if (this.cockpit) this.padActions.cabinReset = true;
        else this.pulse(codeFor('neutral'));
      }
      if (snap.cameraResetEdge) this.pulse(codeFor('cameraReset'));
      if (snap.engineEdge) this.pulse(codeFor('engine'));
      if (snap.headlightsEdge) this.pulse(codeFor('headlights'));
    }

    if (snap.fireEdge) this.padActions.fire = true;
    if (snap.reloadEdge) this.padActions.reload = true;
    if (snap.prevWeaponEdge) this.padActions.prevWeapon = true;
    if (snap.nextWeaponEdge) this.padActions.nextWeapon = true;
    return snap;
  }

  /** True while a stick is pushed far enough to keep the pad as the active device. */
  padStickHeld() {
    const look = Number.isFinite(this.lookMag) ? this.lookMag : 0;
    const move = Math.hypot(this.moveX || 0, this.moveY || 0);
    return look >= 0.1 || move >= 0.1;
  }

  consumePadAction(name) {
    const pressed = !!this.padActions[name];
    this.padActions[name] = false;
    return pressed;
  }

  /** Drop combat pad edges (menu / pause must not keep fire-reload state). */
  clearPadCombatActions() {
    this.padActions.fire = false;
    this.padActions.reload = false;
    this.padActions.prevWeapon = false;
    this.padActions.nextWeapon = false;
    this.padActions.map = false;
    this.padActions.gunTarget = false;
    this.padActions.interact = false;
    this.padActions.cabinReset = false;
    this.padActions.pause = false;
    this.padActions.confirm = false;
    this.padActions.cancel = false;
  }

  down(code) {
    return this.keys.has(code) || this.held.has(code);
  }

  hold(code, active) {
    if (active) this.held.add(code);
    else this.held.delete(code);
  }

  pulse(code) {
    if (!code || code.startsWith('Mouse')) return;
    this.edges.add(code);
  }

  releaseHolds() {
    this.held.clear();
    this.gamepadHolds.clear();
  }

  consume(code) {
    const pressed = this.edges.has(code);
    this.edges.delete(code);
    return pressed;
  }

  read() {
    const threshold = this.gamepad.settings.triggerThreshold;
    const throttle = this.throttle;
    const brakeAxis = this.brakeAxis;
    const steer = this.steer;
    const accelKey = this.down(codeFor('moveForward'));
    const brakeKey = this.down(codeFor('brake'));
    const reverseKey = this.down(codeFor('reverse'));
    const leftKey = this.down(codeFor('steerLeft'));
    const rightKey = this.down(codeFor('steerRight'));

    const accelerate = accelKey || throttle > threshold;
    const brake = brakeKey || brakeAxis > threshold;
    const reverse = reverseKey || (steer === steer && this.moveY < -STICK_HOLD && throttle < threshold && this.profile === 'vehicle');
    const left = leftKey || steer < -STICK_HOLD;
    const right = rightKey || steer > STICK_HOLD;

    return {
      accelerate,
      brake,
      reverse,
      left,
      right,
      // Park brake comes from truck.gear === 'P' in Game.driveInput — not Space.
      handbrake: false,
      throttle: throttle > 0 ? throttle : accelerate ? 1 : 0,
      brakeAxis: brakeAxis > 0 ? brakeAxis : brake ? 1 : 0,
      steer: Math.abs(steer) > 0.001 ? steer : (right ? 1 : 0) - (left ? 1 : 0),
    };
  }

  vibrate(duration, strong, weak) {
    return this.gamepad.vibrate(duration, strong, weak);
  }

  /** Remove window listeners (tests / teardown). */
  destroy() {
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mousedown', this.onMouseDown, true);
    window.removeEventListener('mousemove', this.onMouseMove, true);
    window.removeEventListener('wheel', this.onMouseWheel, true);
    this.gamepad.dispose();
    this._deviceListeners.clear();
    this.keys.clear();
    this.edges.clear();
    this.released.clear();
    this.held.clear();
    this.clearGamepadHolds();
    this.clearAxes();
  }
}

/** Preferred name for the centralised manager (same class as Input). */
export { Input as InputManager };

export { NEUTRAL };
