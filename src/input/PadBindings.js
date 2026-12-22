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
  { id: 'padEquipment', label: 'Engine On/Off', code: 'PadTriangle' },
  { id: 'padHeadlights', label: 'Head(Tail)Lights On/Off', code: 'PadL1' },
  { id: 'padNeutral', label: 'Neutral', code: 'PadR1' },
  { id: 'padPrevWeapon', label: 'Previous Weapon', code: '' },
  { id: 'padNextWeapon', label: 'Next Weapon', code: '' },
  { id: 'padTogglePace', label: 'Toggle Walk / Run', code: 'PadL1' },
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
  padPanCamera: 'PadLeftStickClick',
  padFieldKit: 'PadShare',
  padMenu: 'PadOptions',
  padAimDpad: 'PadDpad',
});

const TRUCK_MOVE_ROW = ['padMove', 'Steering Control'];

/** @type {ReadonlyArray<readonly [string, string]>} */
const TRUCK_ROWS = [
  ['padJump', 'Toggle Sights'],
  ['padAimBrake', 'Brake'],
  ['padReloadHandbrake', 'Park'],
  ['padSprintCruise', 'Neutral'],
  ['padNeutral', 'Neutral'],
  ['padEquipment', 'Engine On/Off'],
  ['padHeadlights', 'Head(Tail)Lights On/Off'],
  ['padInteractExit', 'Exit Truck'],
  ['padFire', 'Fire Weapon'],
  ['padAimDpad', 'Aim Gun'],
];

/** Display each action in its playable contexts without creating new binding IDs. */
export const PAD_CONTROL_GROUPS = Object.freeze([
  {
    label: 'Player - On Foot',
    rows: [
      ['padMove', 'Move'],
      ['padLook', 'Look'],
      ['padPanCamera', 'Fast Look'],
      ['padJump', 'Jump'],
      ['padInteractExit', 'Interact'],
      ['padSprintCruise', 'Sprint (hold)'],
      ['padTogglePace', 'Toggle Walk / Run'],
      ['padCameraReset', 'Reset Camera'],
      ['padAimBrake', 'Aim'],
      ['padFire', 'Fire'],
      ['padReloadHandbrake', 'Reload'],
    ],
  },
  {
    label: 'Truck - External',
    rows: [
      TRUCK_MOVE_ROW,
      ['padLook', 'Move Cursor'],
      ['padPanCamera', 'Pan Camera'],
      ['padCameraReset', 'Reset Camera'],
      ...TRUCK_ROWS,
    ],
  },
  {
    label: 'Truck - Internal',
    rows: [
      TRUCK_MOVE_ROW,
      ['padLook', 'Move Cursor'],
      ['padCameraReset', 'Reset View / Hold stick click for views'],
      ['padSprintCruise', 'Reset View'],
      ...TRUCK_ROWS.filter(([id]) => id !== 'padSprintCruise'),
    ],
  },
  {
    label: 'General',
    rows: [
      ['padFieldKit', 'Field Kit'],
      ['padMenu', 'Menu'],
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
    PadLeftStickClick: 'PUSH LEFT STICK',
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
    PadDpad: 'D-PAD',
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
  const available = new Set(PAD_ACTIONS.map(({ code }) => code).filter(Boolean));
  for (const code of Object.values(next)) available.delete(code);
  for (const { id, code } of formerDpadActions) {
    if (id === 'padPrevWeapon' || id === 'padNextWeapon') continue;
    if (available.delete(code)) next[id] = code;
  }
  for (const { id } of formerDpadActions) {
    if (id === 'padPrevWeapon' || id === 'padNextWeapon') continue;
    if (next[id]) continue;
    const code = available.values().next().value;
    if (code) next[id] = code;
    available.delete(code);
  }
  // Weapon cycling is no longer assigned on the controller.
  next.padPrevWeapon = '';
  next.padNextWeapon = '';
  // An older save has no headlights button. Keep L1 unless another truck action already uses it.
  if (raw && typeof raw === 'object' && typeof raw.padHeadlights !== 'string') {
    if (findPadConflict(next, next.padHeadlights, 'padHeadlights')) next.padHeadlights = '';
  }
  // An older save has no Neutral button. Keep R1 unless another truck action already uses it.
  if (raw && typeof raw === 'object' && typeof raw.padNeutral !== 'string') {
    if (findPadConflict(next, next.padNeutral, 'padNeutral')) next.padNeutral = '';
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

/**
 * L1 used to cycle to the previous weapon. Move that default onto Toggle Walk / Run
 * unless the player already saved a walk/run binding or moved L1 somewhere else.
 * @param {Record<string, string>} bindings
 * @param {Partial<Record<string, string>> | null} stored
 */
function migrateWalkRunToggle(bindings, stored) {
  if (stored && typeof stored.padTogglePace === 'string') return bindings;
  if (bindings.padPrevWeapon === 'PadL1') bindings.padPrevWeapon = '';
  const taken = Object.entries(bindings).some(([id, code]) => (
    id !== 'padTogglePace' && code === 'PadL1' && padBindingsShareContext('padTogglePace', id)
  ));
  bindings.padTogglePace = taken ? '' : 'PadL1';
  return bindings;
}

export function loadPadBindings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizePadBindings(null);
    const stored = JSON.parse(raw);
    return migrateWalkRunToggle(migrateLegacyFaceDefaults(normalizePadBindings(stored), stored), stored);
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

const ON_FOOT_PAD_ACTIONS = new Set(['padTogglePace']);
const VEHICLE_PAD_ACTIONS = new Set(['padEquipment', 'padHeadlights', 'padNeutral']);

/**
 * On-foot and truck controls are never active together, so those actions may share a button.
 * @param {string} actionId
 * @param {string} otherId
 */
export function padBindingsShareContext(actionId, otherId) {
  const split = (ON_FOOT_PAD_ACTIONS.has(actionId) && VEHICLE_PAD_ACTIONS.has(otherId))
    || (VEHICLE_PAD_ACTIONS.has(actionId) && ON_FOOT_PAD_ACTIONS.has(otherId));
  return !split;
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
    if (exceptActionId && !padBindingsShareContext(exceptActionId, action.id)) continue;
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
    if (id !== actionId && next[id] === code && padBindingsShareContext(actionId, id)) next[id] = previous;
  }
  next[actionId] = code;
  return next;
}
