/**
 * Canonical DualShock / standard-gamepad action registry for DUSTLINE.
 * Installation preference (localStorage); not part of game saves.
 */

import { BUTTON } from './bindings.js';

export const STORAGE_KEY = 'damnation-pad-bindings';

/**
 * @typedef {object} PadActionDef
 * @property {string} id
 * @property {string} label
 * @property {string} code  Pad* code
 */

/** @type {Readonly<Record<string, number>>} */
export const PAD_CODE_TO_INDEX = Object.freeze({
  PadCross: BUTTON.cross,
  PadCircle: BUTTON.circle,
  PadSquare: BUTTON.square,
  PadTriangle: BUTTON.triangle,
  PadL1: BUTTON.l1,
  PadR1: BUTTON.r1,
  PadL2: BUTTON.l2,
  PadR2: BUTTON.r2,
  PadShare: BUTTON.share,
  PadOptions: BUTTON.options,
  PadL3: BUTTON.l3,
  PadR3: BUTTON.r3,
  PadDpadUp: BUTTON.dpadUp,
  PadDpadDown: BUTTON.dpadDown,
  PadDpadLeft: BUTTON.dpadLeft,
  PadDpadRight: BUTTON.dpadRight,
  PadTouchpad: BUTTON.touchpad,
  PadPs: BUTTON.ps,
});

/** @type {Readonly<Record<number, string>>} */
export const PAD_INDEX_TO_CODE = Object.freeze(
  Object.fromEntries(
    Object.entries(PAD_CODE_TO_INDEX).map(([code, index]) => [index, code]),
  ),
);

/** @type {readonly PadActionDef[]} */
export const PAD_ACTIONS = Object.freeze([
  { id: 'padJump', label: 'Jump / Toggle Sights', code: 'PadSquare' },
  { id: 'padReloadHandbrake', label: 'Reload / Park', code: 'PadCircle' },
  { id: 'padInteractExit', label: 'Interact / Exit', code: 'PadCross' },
  { id: 'padEquipment', label: 'Toggle Engine', code: 'PadTriangle' },
  { id: 'padPrevWeapon', label: 'Previous Weapon', code: 'PadL1' },
  { id: 'padNextWeapon', label: 'Next Weapon', code: 'PadR1' },
  { id: 'padAimBrake', label: 'Aim / Brake', code: 'PadL2' },
  { id: 'padFire', label: 'Fire', code: 'PadR2' },
  { id: 'padSprintCruise', label: 'Hold Sprint / Neutral', code: 'PadL3' },
  { id: 'padCameraReset', label: 'Fast Look (hold) / Reset', code: 'PadR3' },
]);

/** @type {Readonly<Record<string, string>>} */
export const DEFAULT_PAD_BINDINGS = Object.freeze(
  Object.fromEntries(PAD_ACTIONS.map((action) => [action.id, action.code])),
);

/** @type {Readonly<Record<string, PadActionDef>>} */
export const PAD_ACTION_BY_ID = Object.freeze(
  Object.fromEntries(PAD_ACTIONS.map((action) => [action.id, action])),
);

/** Display-only controls. The game reads these physical axes directly. */
export const FIXED_PAD_STICKS = Object.freeze({
  padMove: 'PadLeftStick',
  padLook: 'PadRightStick',
});

const TRUCK_MOVE_ROW = ['padMove', 'Steer / Accelerate / Reverse'];

/** @type {ReadonlyArray<readonly [string, string]>} */
const TRUCK_ROWS = [
  ['padJump', 'Toggle Sights'],
  ['padAimBrake', 'Brake'],
  ['padReloadHandbrake', 'Park'],
  ['padSprintCruise', 'Neutral'],
  ['padEquipment', 'Toggle Engine'],
  ['padInteractExit', 'Exit Truck'],
  ['padFire', 'Fire Weapon'],
  ['padPrevWeapon', 'Previous Weapon'],
  ['padNextWeapon', 'Next Weapon'],
];

/** Display each action in its playable contexts without creating new binding IDs. */
export const PAD_CONTROL_GROUPS = Object.freeze([
  {
    label: 'Player',
    rows: [
      ['padMove', 'Move'],
      ['padLook', 'Look'],
      ['padJump', 'Jump'],
      ['padInteractExit', 'Interact'],
      ['padSprintCruise', 'Sprint (hold)'],
      ['padCameraReset', 'Level View / Fast Look (hold)'],
      ['padAimBrake', 'Aim'],
      ['padFire', 'Fire'],
      ['padReloadHandbrake', 'Reload'],
      ['padPrevWeapon', 'Previous Weapon'],
      ['padNextWeapon', 'Next Weapon'],
    ],
  },
  {
    label: 'Truck - External',
    rows: [
      TRUCK_MOVE_ROW,
      ['padLook', 'Orbit Camera'],
      ['padCameraReset', 'Reset Camera / Fast Look (hold)'],
      ...TRUCK_ROWS,
    ],
  },
  {
    label: 'Truck - Internal',
    rows: [
      TRUCK_MOVE_ROW,
      ['padLook', 'Cycle Views incl. Console (left/right) / Zoom (up/down)'],
      ['padCameraReset', 'Reset Zoom'],
      ...TRUCK_ROWS,
    ],
  },
]);

const DPAD_CODES = new Set(['PadDpadUp', 'PadDpadDown', 'PadDpadLeft', 'PadDpadRight']);
const RESERVED_PAD_CODES = new Set(['PadOptions', 'PadPs', 'PadTouchpad', 'PadShare', ...DPAD_CODES]);

/**
 * @param {string} code
 * @returns {number | null}
 */
export function padCodeToIndex(code) {
  if (!Object.prototype.hasOwnProperty.call(PAD_CODE_TO_INDEX, code)) return null;
  return PAD_CODE_TO_INDEX[code];
}

/**
 * @param {number} index
 * @returns {string | null}
 */
export function padIndexToCode(index) {
  if (!Number.isInteger(index)) return null;
  return PAD_INDEX_TO_CODE[index] || null;
}

/**
 * Whether a captured code may bind to this action.
 * @param {string} actionId
 * @param {string} code
 */
export function padCodeFitsAction(actionId, code) {
  return Object.hasOwn(PAD_ACTION_BY_ID, actionId)
    && padCodeToIndex(code) !== null && !RESERVED_PAD_CODES.has(code);
}

/**
 * Human-readable DualShock label.
 * @param {string} code
 */
export function formatPadBindingLabel(code) {
  if (!code || typeof code !== 'string') return '—';
  const labels = {
    PadLeftStick: 'LEFT STICK',
    PadRightStick: 'RIGHT STICK',
    PadCross: '✕ CROSS',
    PadCircle: '○ CIRCLE',
    PadSquare: '□ SQUARE',
    PadTriangle: '△ TRIANGLE',
    PadL1: 'L1',
    PadR1: 'R1',
    PadL2: 'L2',
    PadR2: 'R2',
    PadShare: 'SHARE',
    PadOptions: 'OPTIONS',
    PadL3: 'L3',
    PadR3: 'R3',
    PadDpadUp: 'DPAD UP',
    PadDpadDown: 'DPAD DOWN',
    PadDpadLeft: 'DPAD LEFT',
    PadDpadRight: 'DPAD RIGHT',
    PadTouchpad: 'TOUCH PAD',
    PadPs: 'PS',
  };
  return labels[code] || code.replace(/^Pad/, '').toUpperCase();
}

/**
 * @param {Partial<Record<string, string>> | null | undefined} raw
 * @returns {Record<string, string>}
 */
export function normalizePadBindings(raw) {
  /** @type {Record<string, string>} */
  const next = { ...DEFAULT_PAD_BINDINGS };
  if (!raw || typeof raw !== 'object') return next;
  const formerDpadActions = [];
  for (const action of PAD_ACTIONS) {
    const value = raw[action.id];
    if (typeof value !== 'string') continue;
    if (DPAD_CODES.has(value)) {
      formerDpadActions.push(action);
      next[action.id] = '';
    } else if (value === '' || padCodeFitsAction(action.id, value)) {
      next[action.id] = value;
    }
  }
  // Keep valid saved button remaps. Move old D-pad assignments to free buttons.
  const available = new Set(PAD_ACTIONS.map(({ code }) => code));
  for (const code of Object.values(next)) available.delete(code);
  for (const { id, code } of formerDpadActions) {
    if (available.delete(code)) next[id] = code;
  }
  for (const { id } of formerDpadActions) {
    if (next[id]) continue;
    const code = available.values().next().value;
    if (code) next[id] = code;
    available.delete(code);
  }
  return next;
}

/**
 * One-time swap when a save still has the previous face defaults
 * (Jump = Cross, Interact = Square). Custom remaps are left alone.
 * @param {Record<string, string>} bindings
 * @param {Partial<Record<string, string>> | null} stored
 */
function migrateLegacyFaceDefaults(bindings, stored) {
  if (stored?.padJump === 'PadCross' && stored.padInteractExit === 'PadSquare') {
    bindings.padJump = 'PadSquare';
    bindings.padInteractExit = 'PadCross';
  }
  return bindings;
}

export function loadPadBindings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizePadBindings(null);
    const stored = JSON.parse(raw);
    return migrateLegacyFaceDefaults(normalizePadBindings(stored), stored);
  } catch {
    return normalizePadBindings(null);
  }
}

/** @param {Record<string, string>} bindings */
export function savePadBindings(bindings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizePadBindings(bindings)));
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * @param {Record<string, string>} bindings
 * @param {string} code
 * @param {string} [exceptActionId]
 * @returns {PadActionDef | null}
 */
export function findPadConflict(bindings, code, exceptActionId) {
  if (!code) return null;
  for (const action of PAD_ACTIONS) {
    if (action.id === exceptActionId) continue;
    if (bindings[action.id] === code) return action;
  }
  return null;
}

/**
 * @param {Record<string, string>} bindings
 * @param {string} actionId
 * @param {string} code
 * @returns {Record<string, string>}
 */
export function reassignPadBinding(bindings, actionId, code) {
  if (!padCodeFitsAction(actionId, code)) return { ...bindings };
  const next = { ...bindings };
  const previous = next[actionId] || '';
  for (const id of Object.keys(next)) {
    if (id !== actionId && next[id] === code) next[id] = previous;
  }
  next[actionId] = code;
  return next;
}
