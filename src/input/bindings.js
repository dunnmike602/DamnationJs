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
  /**
   * Center PS / Guide (Standard Gamepad META, index 16).
   * Often present as a null/placeholder on DualShock 4.
   */
  ps: 16,
  /**
   * DualShock 4 / DualSense touchpad click.
   * Chromium maps this after META as index 17 (not part of the 0–16 standard set).
   */
  touchpad: 17,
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
