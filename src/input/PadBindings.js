/**
 * Canonical DualShock / standard-gamepad action registry for DUSTLINE.
 * Installation preference (localStorage); not part of game saves.
 */

import { BUTTON } from './bindings.js';

export const STORAGE_KEY = 'damnation-pad-bindings';

/**
 * @typedef {'button' | 'stick'} PadBindingKind
 */

/**
 * @typedef {object} PadActionDef
 * @property {string} id
 * @property {string} label
 * @property {string} code  Pad* code
 * @property {PadBindingKind} [kind]
 */

/** Stick codes (analogue pairs, not W3C button indices). */
export const PAD_STICK_CODES = Object.freeze(['PadLeftStick', 'PadRightStick']);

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
  { id: 'padMove', label: 'Move / Steer', code: 'PadLeftStick', kind: 'stick' },
  { id: 'padLook', label: 'Look / Cockpit: Left–Right View, Up–Down Zoom', code: 'PadRightStick', kind: 'stick' },
  { id: 'padJump', label: 'Jump / Confirm / Cockpit: POV_3 View', code: 'PadSquare' },
  { id: 'padReloadHandbrake', label: 'Reload / Park', code: 'PadCircle' },
  { id: 'padInteractExit', label: 'Interact / Exit', code: 'PadCross' },
  { id: 'padEquipment', label: 'Equipment / Engine', code: 'PadTriangle' },
  { id: 'padPrevWeapon', label: 'Previous Weapon', code: 'PadL1' },
  { id: 'padNextWeapon', label: 'Next Weapon', code: 'PadR1' },
  { id: 'padAimBrake', label: 'Aim / Brake', code: 'PadL2' },
  { id: 'padFire', label: 'Fire', code: 'PadR2' },
  { id: 'padSprintCruise', label: 'Hold Sprint / Neutral', code: 'PadL3' },
  { id: 'padCameraReset', label: 'Fast Look (hold) / Reset', code: 'PadR3' },
  { id: 'padPause', label: 'Pause', code: 'PadOptions' },
  { id: 'padMap', label: 'Field Kit', code: 'PadTouchpad' },
  { id: 'padAimUp', label: 'Aim Up', code: 'PadDpadUp' },
  { id: 'padAimDown', label: 'Aim Down', code: 'PadDpadDown' },
  { id: 'padAimLeft', label: 'Aim Left', code: 'PadDpadLeft' },
  { id: 'padAimRight', label: 'Aim Right', code: 'PadDpadRight' },
]);

/** @type {Readonly<Record<string, string>>} */
export const DEFAULT_PAD_BINDINGS = Object.freeze(
  Object.fromEntries(PAD_ACTIONS.map((action) => [action.id, action.code])),
);

/** @type {Readonly<Record<string, PadActionDef>>} */
export const PAD_ACTION_BY_ID = Object.freeze(
  Object.fromEntries(PAD_ACTIONS.map((action) => [action.id, action])),
);

/**
 * @param {string} code
 * @returns {boolean}
 */
export function isPadStickCode(code) {
  return typeof code === 'string' && PAD_STICK_CODES.includes(code);
}

/**
 * @param {string} code
 * @returns {boolean}
 */
export function isPadBindingCode(code) {
  if (typeof code !== 'string') return false;
  if (isPadStickCode(code)) return true;
  return Object.prototype.hasOwnProperty.call(PAD_CODE_TO_INDEX, code);
}

/**
 * @param {string} code
 * @returns {number | null}
 */
export function padCodeToIndex(code) {
  if (!code || isPadStickCode(code)) return null;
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
  if (!isPadBindingCode(code)) return false;
  const action = PAD_ACTION_BY_ID[actionId];
  if (!action) return false;
  const wantsStick = action.kind === 'stick';
  return wantsStick === isPadStickCode(code);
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
  for (const action of PAD_ACTIONS) {
    const value = raw[action.id];
    if (typeof value !== 'string') continue;
    if (value === '') {
      next[action.id] = '';
      continue;
    }
    if (padCodeFitsAction(action.id, value)) next[action.id] = value;
  }
  return next;
}

/**
 * One-time swap when a save still has the previous face defaults
 * (Jump = Cross, Interact = Square). Custom remaps are left alone.
 * @param {Record<string, string>} bindings
 */
function migrateLegacyFaceDefaults(bindings) {
  if (bindings.padJump === 'PadCross' && bindings.padInteractExit === 'PadSquare') {
    bindings.padJump = 'PadSquare';
    bindings.padInteractExit = 'PadCross';
  }
  return bindings;
}

export function loadPadBindings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizePadBindings(null);
    const next = migrateLegacyFaceDefaults(normalizePadBindings(JSON.parse(raw)));
    return next;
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
  const next = { ...bindings };
  const previous = next[actionId] || '';
  for (const id of Object.keys(next)) {
    if (id !== actionId && next[id] === code) next[id] = previous;
  }
  next[actionId] = code;
  return next;
}
