import { GamepadManager } from '../input/GamepadManager.js';
import { codeFor } from '../input/KeyBindingsRuntime.js';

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

export class Input {
  constructor() {
    this.keys = new Set();
    this.edges = new Set();
    this.held = new Set();
    this.latched = new Set();
    this.gamepadHolds = new Set();
    /** @type {'keyboard' | 'gamepad'} */
    this.activeDevice = 'keyboard';
    this.profile = 'onFoot';
    this.moveX = 0;
    this.moveY = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.throttle = 0;
    this.brakeAxis = 0;
    this.steer = 0;
    this.aiming = false;
    /** On foot: L3 held = run. */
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
      interact: false,
      confirm: false,
      cancel: false,
    };
    /** When true, Cross = No and Circle = Yes for Y/N prompts. */
    this.promptModal = false;
    this.gamepad = new GamepadManager();
    this.gamepad.onDisconnect = () => this.onGamepadDisconnect();

    this.onKeyDown = (event) => {
      if (
        event.code === 'Space'
        || event.code.startsWith('Arrow')
        || event.code === 'Home'
        || event.code === 'Insert'
        || event.code === 'Delete'
        || event.code === 'F1'
        || event.code === 'F2'
        || event.code === 'F3'
      ) {
        event.preventDefault();
      }
      if (event.repeat) return;
      if (!this.keys.has(event.code)) this.edges.add(event.code);
      this.keys.add(event.code);
      this.activeDevice = 'keyboard';
    };
    this.onKeyUp = (event) => {
      this.keys.delete(event.code);
    };
    this.onBlur = () => {
      this.keys.clear();
      this.held.clear();
      this.clearGamepadHolds();
      this.clearAxes();
    };
    this.onMouseIntent = () => {
      this.activeDevice = 'keyboard';
    };

    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousedown', this.onMouseIntent, true);
    window.addEventListener('mousemove', this.onMouseIntent, true);
    window.addEventListener('wheel', this.onMouseIntent, { capture: true, passive: true });
  }

  onGamepadDisconnect() {
    this.clearGamepadHolds();
    this.clearAxes();
    this.gamepad.disarmTriggers();
    this.activeDevice = 'keyboard';
  }

  clearAxes() {
    this.moveX = 0;
    this.moveY = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.throttle = 0;
    this.brakeAxis = 0;
    this.steer = 0;
    this.aiming = false;
    this.sprintHeld = false;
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

    if (snap.meaningful) this.activeDevice = 'gamepad';

    this.moveX = snap.moveX;
    this.moveY = snap.moveY;
    this.lookX = snap.lookX;
    this.lookY = snap.lookY;
    this.throttle = snap.throttle;
    this.brakeAxis = snap.brakeAxis;
    this.steer = snap.steer;
    this.aiming = !!snap.aiming;
    this.sprintHeld = profile === 'onFoot' && !!snap.sprintHeld;

    this.clearGamepadHolds();

    if (profile === 'onFoot') {
      this.setGamepadHold(codeFor('moveForward'), this.moveY > STICK_HOLD);
      this.setGamepadHold(codeFor('brake'), this.moveY < -STICK_HOLD);
      this.setGamepadHold(codeFor('reverse'), this.moveY < -STICK_HOLD);
      this.setGamepadHold(codeFor('steerLeft'), this.moveX < -STICK_HOLD);
      this.setGamepadHold(codeFor('steerRight'), this.moveX > STICK_HOLD);
      if (this.promptModal) {
        // DualShock: Circle = Yes, Cross = No while a Y/N prompt is open.
        if (snap.reloadEdge) this.padActions.confirm = true;
        if (snap.jumpEdge) this.padActions.cancel = true;
      } else {
        if (snap.jumpEdge) this.pulse(codeFor('handbrakeJump'));
        if (snap.interactEdge) this.padActions.interact = true;
        if (snap.cameraResetEdge) this.pulse(codeFor('cameraReset'));
      }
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
      if (snap.cameraResetEdge) this.pulse(codeFor('cameraReset'));
      if (snap.equipmentEdge) this.pulse(codeFor('engine'));
    }

    if (!this.promptModal) {
      if (snap.fireEdge) this.padActions.fire = true;
      if (snap.reloadEdge) this.padActions.reload = true;
      if (snap.prevWeaponEdge) this.padActions.prevWeapon = true;
      if (snap.nextWeaponEdge) this.padActions.nextWeapon = true;
    }
    if (snap.pauseEdge) this.padActions.pause = true;
    if (snap.mapEdge) this.padActions.map = true;

    return snap;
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
    this.padActions.interact = false;
    this.padActions.pause = false;
    this.padActions.confirm = false;
    this.padActions.cancel = false;
  }

  down(code) {
    return this.keys.has(code) || this.held.has(code) || this.latched.has(code);
  }

  hold(code, active) {
    if (active) this.held.add(code);
    else this.held.delete(code);
  }

  toggleLatch(code) {
    if (this.latched.has(code)) this.latched.delete(code);
    else this.latched.add(code);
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
}

export { NEUTRAL };
