import {
  KEY_ACTION_BY_ID,
  loadKeyBindings,
  normalizeKeyBindings,
  saveKeyBindings,
} from './KeyBindings.js';

/** @type {Record<string, string>} */
let active = loadKeyBindings();

export function getActiveKeyBindings() {
  return { ...active };
}

/**
 * @param {Record<string, string>} bindings
 * @param {{ persist?: boolean }} [opts]
 */
export function setActiveKeyBindings(bindings, opts = {}) {
  active = normalizeKeyBindings(bindings);
  if (opts.persist !== false) saveKeyBindings(active);
  return getActiveKeyBindings();
}

/**
 * Primary code for an action (active map).
 * @param {string} actionId
 * @returns {string}
 */
export function codeFor(actionId) {
  if (Object.prototype.hasOwnProperty.call(active, actionId)) {
    return active[actionId] || '';
  }
  return KEY_ACTION_BY_ID[actionId]?.code || '';
}

/**
 * Primary + fixed aliases for an action.
 * @param {string} actionId
 * @returns {string[]}
 */
export function codesFor(actionId) {
  const primary = codeFor(actionId);
  const aliases = KEY_ACTION_BY_ID[actionId]?.aliases || [];
  const list = primary ? [primary, ...aliases] : [...aliases];
  return list.filter((code, index, arr) => code && arr.indexOf(code) === index);
}

/**
 * @param {{ down: (code: string) => boolean }} input
 * @param {string} actionId
 */
export function downAction(input, actionId) {
  for (const code of codesFor(actionId)) {
    if (code.startsWith('Mouse')) continue;
    if (input.down(code)) return true;
  }
  return false;
}

/**
 * @param {{ consume: (code: string) => boolean }} input
 * @param {string} actionId
 */
export function consumeAction(input, actionId) {
  let hit = false;
  for (const code of codesFor(actionId)) {
    if (code.startsWith('Mouse')) continue;
    if (input.consume(code)) hit = true;
  }
  return hit;
}

/**
 * Truck-only codes swallowed while on foot (derived from active bindings).
 * @returns {string[]}
 */
export function truckControlCodes() {
  const ids = [
    'engine',
    'headlights',
    'fireWeapon',
    'rightVehicle',
    'cruise',
    'park',
    // Neutral shares Space with Jump — do not swallow it on foot.
    'exitVehicle',
    'cycleReview',
    'displayMode',
    'hudTarget',
    'aimLeft',
    'aimRight',
    'aimUp',
    'aimDown',
    'searchlightToggle',
    'searchlightSpin',
    'searchlightYawLeft',
    'searchlightYawRight',
    'searchlightPitchUp',
    'searchlightPitchDown',
    'cabinSeat1',
    'cabinSeat2',
    'cabinSeat3',
    'cabinSeat4',
    'cabinSeat5',
  ];
  /** @type {string[]} */
  const codes = [];
  for (const id of ids) {
    for (const code of codesFor(id)) {
      if (!code.startsWith('Mouse') && !codes.includes(code)) codes.push(code);
    }
  }
  return codes;
}
