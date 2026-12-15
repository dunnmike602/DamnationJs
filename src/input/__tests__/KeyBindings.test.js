import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_KEY_BINDINGS,
  findConflict,
  formatBindingLabel,
  normalizeKeyBindings,
  reassignBinding,
  saveKeyBindings,
  loadKeyBindings,
} from '../KeyBindings.js';
import {
  getActiveKeyBindings,
  setActiveKeyBindings,
  codeFor,
} from '../KeyBindingsRuntime.js';
import {
  abandonKeyBindings,
  beginKeyBindingsSession,
  commitKeyBindings,
  endKeyBindingsSession,
  getDraftKeyBindings,
  isKeyBindingsDirty,
  resetDraftToDefaults,
  trySetDraftBinding,
  applyDraftReassign,
  clearDraftBinding,
} from '../KeyBindingsSession.js';

/** @type {Map<string, string>} */
const memoryStore = new Map();

function installMemoryStorage() {
  memoryStore.clear();
  globalThis.localStorage = {
    getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
    setItem: (key, value) => { memoryStore.set(key, String(value)); },
    removeItem: (key) => { memoryStore.delete(key); },
  };
}

describe('KeyBindings', () => {
  beforeEach(() => {
    installMemoryStorage();
    setActiveKeyBindings({ ...DEFAULT_KEY_BINDINGS }, { persist: false });
    endKeyBindingsSession();
  });

  it('normalizes unknown and missing ids to defaults', () => {
    expect(normalizeKeyBindings(null)).toEqual(DEFAULT_KEY_BINDINGS);
    expect(normalizeKeyBindings({ moveForward: 'KeyE' }).moveForward).toBe('KeyE');
    expect(normalizeKeyBindings({ moveForward: 'KeyE' }).brake).toBe('KeyS');
  });

  it('formats keycap labels', () => {
    expect(formatBindingLabel('KeyW')).toBe('W');
    expect(formatBindingLabel('Space')).toBe('SPACE');
    expect(formatBindingLabel('Mouse0')).toBe('LEFT MOUSE');
    expect(formatBindingLabel('MouseWheel')).toBe('MOUSE WHEEL');
  });

  it('detects conflicts and reassigns', () => {
    const map = { ...DEFAULT_KEY_BINDINGS };
    expect(findConflict(map, 'KeyW', 'brake')?.id).toBe('moveForward');
    expect(findConflict(map, 'KeyW', 'moveForward')).toBeNull();
    const next = reassignBinding(map, 'brake', 'KeyW');
    expect(next.brake).toBe('KeyW');
    expect(next.moveForward).toBe('KeyS');
  });

  it('persists and loads', () => {
    saveKeyBindings({ ...DEFAULT_KEY_BINDINGS, mute: 'KeyE' });
    expect(loadKeyBindings().mute).toBe('KeyE');
  });
});

describe('KeyBindingsSession', () => {
  beforeEach(() => {
    installMemoryStorage();
    setActiveKeyBindings({ ...DEFAULT_KEY_BINDINGS }, { persist: false });
    endKeyBindingsSession();
  });

  it('is not dirty until draft changes', () => {
    beginKeyBindingsSession();
    expect(isKeyBindingsDirty()).toBe(false);
    trySetDraftBinding('mute', 'KeyE');
    expect(isKeyBindingsDirty()).toBe(true);
  });

  it('keeps active bindings until commit', () => {
    beginKeyBindingsSession();
    trySetDraftBinding('mute', 'KeyE');
    expect(codeFor('mute')).toBe('KeyM');
    expect(getDraftKeyBindings().mute).toBe('KeyE');
    commitKeyBindings();
    expect(codeFor('mute')).toBe('KeyE');
    expect(getActiveKeyBindings().mute).toBe('KeyE');
  });

  it('abandon leaves active unchanged', () => {
    beginKeyBindingsSession();
    trySetDraftBinding('mute', 'KeyE');
    abandonKeyBindings();
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    expect(codeFor('mute')).toBe('KeyM');
  });

  it('reset only updates draft', () => {
    setActiveKeyBindings({ ...DEFAULT_KEY_BINDINGS, mute: 'KeyE' }, { persist: true });
    beginKeyBindingsSession();
    resetDraftToDefaults();
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    expect(codeFor('mute')).toBe('KeyE');
  });

  it('reports conflict without mutating draft', () => {
    beginKeyBindingsSession();
    const result = trySetDraftBinding('mute', 'KeyQ');
    expect(result.ok).toBe(false);
    expect(result.conflict?.id).toBe('quickSave');
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    applyDraftReassign('mute', 'KeyQ');
    expect(getDraftKeyBindings().mute).toBe('KeyQ');
    expect(getDraftKeyBindings().quickSave).toBe('KeyM');
  });

  it('clears a draft binding in the session only', () => {
    beginKeyBindingsSession();
    clearDraftBinding('mute');
    expect(getDraftKeyBindings().mute).toBe('');
    expect(codeFor('mute')).toBe('KeyM');
  });

  it('restores cleared bindings to the previous value on save', () => {
    beginKeyBindingsSession();
    clearDraftBinding('mute');
    expect(getDraftKeyBindings().mute).toBe('');
    commitKeyBindings();
    expect(codeFor('mute')).toBe('KeyM');
  });
});

