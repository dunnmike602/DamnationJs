import {
  DEFAULT_KEY_BINDINGS,
  findConflict,
} from './KeyBindings.js';
import {
  getActiveKeyBindings,
  setActiveKeyBindings,
} from './KeyBindingsRuntime.js';

/** @type {Record<string, string> | null} */
let committed = null;
/** @type {Record<string, string> | null} */
let draft = null;

export function beginKeyBindingsSession() {
  committed = getActiveKeyBindings();
  draft = { ...committed };
  return getDraftKeyBindings();
}

export function endKeyBindingsSession() {
  committed = null;
  draft = null;
}

export function hasKeyBindingsSession() {
  return !!draft && !!committed;
}

export function getDraftKeyBindings() {
  return draft ? { ...draft } : getActiveKeyBindings();
}

export function isKeyBindingsDirty() {
  if (!draft || !committed) return false;
  const ids = new Set([...Object.keys(draft), ...Object.keys(committed)]);
  for (const id of ids) {
    if ((draft[id] || '') !== (committed[id] || '')) return true;
  }
  return false;
}

/**
 * Try to assign. If another action owns the code, return conflict without changing draft.
 * @param {string} actionId
 * @param {string} code
 * @returns {{ ok: boolean, conflict?: import('./KeyBindings.js').KeyActionDef, draft: Record<string, string> }}
 */
export function trySetDraftBinding(actionId, code) {
  if (!draft || !committed) beginKeyBindingsSession();
  if (draft[actionId] === code) {
    return { ok: true, draft: getDraftKeyBindings() };
  }
  const conflict = findConflict(draft, code, actionId);
  if (conflict) {
    return { ok: false, conflict, draft: getDraftKeyBindings() };
  }
  draft = { ...draft, [actionId]: code };
  return { ok: true, draft: getDraftKeyBindings() };
}

/**
 * Assign code to actionId; swap with any other action that held that code.
 * @param {string} actionId
 * @param {string} code
 */
export function applyDraftReassign(actionId, code) {
  if (!draft || !committed) beginKeyBindingsSession();
  const next = { ...draft };
  const previous = next[actionId] || '';
  for (const id of Object.keys(next)) {
    if (id !== actionId && next[id] === code) next[id] = previous;
  }
  next[actionId] = code;
  draft = next;
  return getDraftKeyBindings();
}

/**
 * Clear the binding for an action (unbound until reassigned or reset).
 * @param {string} actionId
 */
export function clearDraftBinding(actionId) {
  if (!draft || !committed) beginKeyBindingsSession();
  draft = { ...draft, [actionId]: '' };
  return getDraftKeyBindings();
}

export function resetDraftToDefaults() {
  if (!draft || !committed) beginKeyBindingsSession();
  draft = { ...DEFAULT_KEY_BINDINGS };
  return getDraftKeyBindings();
}

/**
 * Commit draft. Empty (cleared) entries restore the session's previous value.
 */
export function commitKeyBindings() {
  if (!draft) return getActiveKeyBindings();
  /** @type {Record<string, string>} */
  const next = { ...draft };
  const prior = committed || getActiveKeyBindings();
  for (const id of Object.keys(next)) {
    if (next[id] === '') {
      next[id] = prior[id] || DEFAULT_KEY_BINDINGS[id] || '';
    }
  }
  setActiveKeyBindings(next, { persist: true });
  committed = getActiveKeyBindings();
  draft = { ...committed };
  return getActiveKeyBindings();
}

export function abandonKeyBindings() {
  draft = committed ? { ...committed } : getActiveKeyBindings();
  return getDraftKeyBindings();
}

export { findConflict };
