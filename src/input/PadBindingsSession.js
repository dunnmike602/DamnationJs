import {
  DEFAULT_PAD_BINDINGS,
  findPadConflict,
  padCodeFitsAction,
} from './PadBindings.js';
import {
  getActivePadBindings,
  setActivePadBindings,
} from './PadBindingsRuntime.js';

/** @type {Record<string, string> | null} */
let committed = null;
/** @type {Record<string, string> | null} */
let draft = null;

export function beginPadBindingsSession() {
  committed = getActivePadBindings();
  draft = { ...committed };
  return getDraftPadBindings();
}

export function endPadBindingsSession() {
  committed = null;
  draft = null;
}

export function hasPadBindingsSession() {
  return !!draft && !!committed;
}

export function getDraftPadBindings() {
  return draft ? { ...draft } : getActivePadBindings();
}

export function isPadBindingsDirty() {
  if (!draft || !committed) return false;
  const ids = new Set([...Object.keys(draft), ...Object.keys(committed)]);
  for (const id of ids) {
    if ((draft[id] || '') !== (committed[id] || '')) return true;
  }
  return false;
}

/**
 * @param {string} actionId
 * @param {string} code
 * @returns {{ ok: boolean, conflict?: import('./PadBindings.js').PadActionDef, draft: Record<string, string> }}
 */
export function trySetDraftPadBinding(actionId, code) {
  if (!draft || !committed) beginPadBindingsSession();
  if (!padCodeFitsAction(actionId, code)) {
    return { ok: false, draft: getDraftPadBindings() };
  }
  if (draft[actionId] === code) {
    return { ok: true, draft: getDraftPadBindings() };
  }
  const conflict = findPadConflict(draft, code, actionId);
  if (conflict) {
    return { ok: false, conflict, draft: getDraftPadBindings() };
  }
  draft = { ...draft, [actionId]: code };
  return { ok: true, draft: getDraftPadBindings() };
}

/**
 * @param {string} actionId
 * @param {string} code
 */
export function applyDraftPadReassign(actionId, code) {
  if (!draft || !committed) beginPadBindingsSession();
  if (!padCodeFitsAction(actionId, code)) return getDraftPadBindings();
  const next = { ...draft };
  const previous = next[actionId] || '';
  for (const id of Object.keys(next)) {
    if (id !== actionId && next[id] === code) next[id] = previous;
  }
  next[actionId] = code;
  draft = next;
  return getDraftPadBindings();
}

/**
 * @param {string} actionId
 */
export function clearDraftPadBinding(actionId) {
  if (!draft || !committed) beginPadBindingsSession();
  draft = { ...draft, [actionId]: '' };
  return getDraftPadBindings();
}

export function resetDraftPadToDefaults() {
  if (!draft || !committed) beginPadBindingsSession();
  draft = { ...DEFAULT_PAD_BINDINGS };
  return getDraftPadBindings();
}

/**
 * Commit draft. Empty (cleared) entries restore the session's previous value.
 */
export function commitPadBindings() {
  if (!draft) return getActivePadBindings();
  /** @type {Record<string, string>} */
  const next = { ...draft };
  const prior = committed || getActivePadBindings();
  for (const id of Object.keys(next)) {
    if (next[id] === '') {
      next[id] = prior[id] || DEFAULT_PAD_BINDINGS[id] || '';
    }
  }
  setActivePadBindings(next, { persist: true });
  committed = getActivePadBindings();
  draft = { ...committed };
  return getActivePadBindings();
}

export function abandonPadBindings() {
  draft = committed ? { ...committed } : getActivePadBindings();
  return getDraftPadBindings();
}

export { findPadConflict };
