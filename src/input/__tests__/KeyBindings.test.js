import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_KEY_BINDINGS,
  STORAGE_KEY,
  findConflict,
  formatBindingLabel,
  groupedKeyActions,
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
    saveKeyBindings({ ...DEFAULT_KEY_BINDINGS, mute: 'KeyJ' });
    expect(loadKeyBindings().mute).toBe('KeyJ');
  });

  it('omits the old time shortcuts from Controls and ignores their saved assignments', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      timeBack: 'KeyJ', timeForward: 'BracketRight', mute: 'BracketLeft',
    }));
    const ids = groupedKeyActions().flatMap(({ actions }) => actions.map(({ id }) => id));
    const bindings = loadKeyBindings();
    for (const id of ['timeBack', 'timeForward']) {
      expect(ids).not.toContain(id);
      expect(bindings).not.toHaveProperty(id);
    }
    expect(bindings.mute).toBe('BracketLeft');
  });

  it('lists E as the default engine binding in Vehicle Controls', () => {
    const vehicle = groupedKeyActions().find(({ group }) => group === 'VEHICLE');
    expect(vehicle.actions.find(({ id }) => id === 'engine').code).toBe('KeyE');
    expect(loadKeyBindings().engine).toBe('KeyE');
  });

  it('lists the shared N key and keeps Space as the dedicated Neutral key', () => {
    const interaction = groupedKeyActions().find(({ group }) => group === 'INTERACTION');
    expect(interaction.actions.find(({ id }) => id === 'cancelPrompt')).toMatchObject({
      code: 'KeyN',
      label: 'Cancel Prompt / Neutral (when driving)',
    });
    expect(loadKeyBindings().neutral).toBe('Space');
  });

  it('updates the old engine default and keeps other saved bindings', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ engine: 'KeyI', mute: 'KeyJ' }));
    expect(loadKeyBindings()).toMatchObject({ engine: 'KeyE', mute: 'KeyJ' });
  });

  it('keeps an existing custom binding for E or a remapped engine key', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ engine: 'KeyI', mute: 'KeyE' }));
    expect(loadKeyBindings()).toMatchObject({ engine: 'KeyI', mute: 'KeyE' });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ engine: 'KeyJ' }));
    expect(loadKeyBindings().engine).toBe('KeyJ');
  });

  it('allows I to be assigned explicitly after the default change', () => {
    saveKeyBindings({ ...DEFAULT_KEY_BINDINGS, engine: 'KeyI' });
    expect(loadKeyBindings().engine).toBe('KeyI');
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
    trySetDraftBinding('mute', 'KeyJ');
    expect(isKeyBindingsDirty()).toBe(true);
  });

  it('keeps active bindings until commit', () => {
    beginKeyBindingsSession();
    trySetDraftBinding('mute', 'KeyJ');
    expect(codeFor('mute')).toBe('KeyM');
    expect(getDraftKeyBindings().mute).toBe('KeyJ');
    commitKeyBindings();
    expect(codeFor('mute')).toBe('KeyJ');
    expect(getActiveKeyBindings().mute).toBe('KeyJ');
  });

  it('abandon leaves active unchanged', () => {
    beginKeyBindingsSession();
    trySetDraftBinding('mute', 'KeyJ');
    abandonKeyBindings();
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    expect(codeFor('mute')).toBe('KeyM');
  });

  it('reset only updates draft', () => {
    setActiveKeyBindings({ ...DEFAULT_KEY_BINDINGS, mute: 'KeyJ', engine: 'KeyI' }, { persist: true });
    beginKeyBindingsSession();
    resetDraftToDefaults();
    expect(getDraftKeyBindings().mute).toBe('KeyM');
    expect(getDraftKeyBindings().engine).toBe('KeyE');
    expect(codeFor('mute')).toBe('KeyJ');
    expect(codeFor('engine')).toBe('KeyI');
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

