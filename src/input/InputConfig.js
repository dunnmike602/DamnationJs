/**
 * Central tuning for InputManager device detection and action aliases.
 * Gamepad stick deadzones live in ControllerSettings (leftDeadzone / rightDeadzone).
 */

/** Minimum time between active-device changes (ms). */
export const DEVICE_SWITCH_MS = 80;

/** Mouse must move at least this many CSS pixels to count as mouse intent. */
export const MOUSE_MOVE_PX = 3;

/** Keyboard codes that alone do not switch the active device. */
export const MODIFIER_ONLY_CODES = Object.freeze(new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]));

/**
 * Friendly action ids → KeyBindings action ids (and special cases).
 * Prefer KeyBindings ids in gameplay; aliases help new call sites.
 */
export const ACTION_ALIASES = Object.freeze({
  moveForward: 'moveForward',
  moveBackward: 'brake',
  moveLeft: 'steerLeft',
  moveRight: 'steerRight',
  jump: 'handbrakeJump',
  attack: 'fireWeapon',
  pause: 'pauseMenu',
  sprint: 'togglePace',
  interact: 'interact',
});

/** Axis names exposed by getAxis(). */
export const AXIS_NAMES = Object.freeze([
  'moveX',
  'moveY',
  'lookX',
  'lookY',
  'throttle',
  'brakeAxis',
  'steer',
]);
