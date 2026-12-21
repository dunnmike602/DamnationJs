import {
  DEFAULT_PAD_BINDINGS,
  loadPadBindings,
  normalizePadBindings,
  padCodeToIndex,
  PAD_ACTION_BY_ID,
  savePadBindings,
} from './PadBindings.js';

/** @type {Record<string, string>} */
let active = loadPadBindings();

export function getActivePadBindings() {
  return { ...active };
}

/**
 * @param {Record<string, string>} bindings
 * @param {{ persist?: boolean }} [opts]
 */
export function setActivePadBindings(bindings, opts = {}) {
  active = normalizePadBindings(bindings);
  if (opts.persist !== false) savePadBindings(active);
  return getActivePadBindings();
}

/**
 * Primary pad code for an action (active map).
 * @param {string} actionId
 * @returns {string}
 */
export function padCodeFor(actionId) {
  if (Object.prototype.hasOwnProperty.call(active, actionId)) {
    return active[actionId] || '';
  }
  return PAD_ACTION_BY_ID[actionId]?.code || DEFAULT_PAD_BINDINGS[actionId] || '';
}

/**
 * Standard gamepad button index for an action, or null if unbound.
 * @param {string} actionId
 * @returns {number | null}
 */
export function padIndexFor(actionId) {
  return padCodeToIndex(padCodeFor(actionId));
}
