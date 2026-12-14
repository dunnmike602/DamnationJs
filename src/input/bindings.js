/**
 * Standard Gamepad mapping indices (W3C) used by DualShock 4 in Chrome/Edge.
 * Face labels follow PlayStation naming.
 */

export const BUTTON = Object.freeze({
  cross: 0,
  circle: 1,
  square: 2,
  triangle: 3,
  l1: 4,
  r1: 5,
  l2: 6,
  r2: 7,
  share: 8,
  options: 9,
  l3: 10,
  r3: 11,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
  touchpad: 16,
  /** Center PS / Guide when a browser exposes it (often absent on DualShock). */
  ps: 17,
});

export const AXIS = Object.freeze({
  leftX: 0,
  leftY: 1,
  rightX: 2,
  rightY: 3,
});

/** @typedef {'onFoot' | 'vehicle'} InputProfile */

/**
 * Logical actions produced by the gamepad layer.
 * Digital actions map into Input hold/pulse; analogue stay as axes.
 */
export const ACTIONS = Object.freeze({
  moveX: 'moveX',
  moveY: 'moveY',
  lookX: 'lookX',
  lookY: 'lookY',
  throttle: 'throttle',
  brake: 'brake',
  steer: 'steer',
  aiming: 'aiming',
  fire: 'fire',
  jump: 'jump',
  reload: 'reload',
  interact: 'interact',
  exit: 'exit',
  handbrake: 'handbrake',
  prevWeapon: 'prevWeapon',
  nextWeapon: 'nextWeapon',
  sprint: 'sprint',
  cameraReset: 'cameraReset',
  cruise: 'cruise',
  pause: 'pause',
  map: 'map',
  equipment: 'equipment',
});
