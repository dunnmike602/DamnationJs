import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_PAD_BINDINGS,
  FIXED_PAD_STICKS,
  findPadConflict,
  formatPadBindingLabel,
  normalizePadBindings,
  PAD_CONTROL_GROUPS,
  padCodeFitsAction,
  reassignPadBinding,
  savePadBindings,
  loadPadBindings,
  STORAGE_KEY,
} from '../PadBindings.js';
import {
  setActivePadBindings,
  padCodeFor,
  padIndexFor,
} from '../PadBindingsRuntime.js';
import {
  abandonPadBindings,
  beginPadBindingsSession,
  commitPadBindings,
  endPadBindingsSession,
  getDraftPadBindings,
  isPadBindingsDirty,
  resetDraftPadToDefaults,
  trySetDraftPadBinding,
  applyDraftPadReassign,
  clearDraftPadBinding,
} from '../PadBindingsSession.js';
import { BUTTON } from '../bindings.js';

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

describe('PadBindings', () => {
  beforeEach(() => {
    installMemoryStorage();
    setActivePadBindings({ ...DEFAULT_PAD_BINDINGS }, { persist: false });
    endPadBindingsSession();
  });

  it('defaults Jump / Toggle Sights to Square and Interact / Exit to Cross', () => {
    expect(DEFAULT_PAD_BINDINGS.padJump).toBe('PadSquare');
    expect(DEFAULT_PAD_BINDINGS.padInteractExit).toBe('PadCross');
  });

  it('lists gameplay in three sections with the labels for each context', () => {
    expect(PAD_CONTROL_GROUPS.map(({ label }) => label)).toEqual([
      'Player', 'Truck - External', 'Truck - Internal',
    ]);
    const [player, exterior, interior] = PAD_CONTROL_GROUPS.map(({ rows }) => Object.fromEntries(rows));
    expect(player).toMatchObject({ padMove: 'Move', padLook: 'Look', padJump: 'Jump', padInteractExit: 'Interact' });
    expect(exterior).toMatchObject({
      padMove: 'Steer / Accelerate / Reverse', padLook: 'Orbit Camera',
      padEquipment: 'Toggle Engine', padJump: 'Toggle Sights',
      padCameraReset: 'Reset Camera / Fast Look (hold)', padInteractExit: 'Exit Truck',
    });
    expect(interior).toMatchObject({
      padMove: 'Steer / Accelerate / Reverse', padLook: 'Cycle Views incl. Console (left/right) / Zoom (up/down)',
      padEquipment: 'Toggle Engine', padJump: 'Toggle Sights', padCameraReset: 'Reset Zoom',
    });
    expect(player).not.toHaveProperty('padEquipment');
    const actions = new Set(PAD_CONTROL_GROUPS.flatMap(({ rows }) => rows.map(([id]) => id)));
    expect(actions).toEqual(new Set([...Object.keys(DEFAULT_PAD_BINDINGS), ...Object.keys(FIXED_PAD_STICKS)]));
    for (const id of ['padMap', 'padPause', 'padAimUp', 'padAimDown', 'padAimLeft', 'padAimRight']) {
      expect(actions.has(id)).toBe(false);
    }
  });

  it('ignores legacy housekeeping remaps without changing other saved gameplay bindings', () => {
    memoryStore.set(STORAGE_KEY, JSON.stringify({
      padPause: 'PadRightStick', padMap: 'PadTriangle',
      padEquipment: 'PadOptions', padInteractExit: 'PadCircle',
    }));
    const loaded = loadPadBindings();
    expect(loaded).not.toHaveProperty('padPause');
    expect(loaded).not.toHaveProperty('padMap');
    expect(loaded.padEquipment).toBe('PadTriangle');
    expect(loaded.padInteractExit).toBe('PadCircle');
  });

  it.each([
    'PadOptions', 'PadPs', 'PadTouchpad', 'PadShare',
    'PadDpadUp', 'PadDpadDown', 'PadDpadLeft', 'PadDpadRight', 'PadLeftStick', 'PadRightStick',
  ])('does not let a remappable button use %s', (code) => {
    expect(padCodeFitsAction('padEquipment', code)).toBe(false);
    expect(trySetDraftPadBinding('padEquipment', code).ok).toBe(false);
    expect(applyDraftPadReassign('padEquipment', code).padEquipment).toBe('PadTriangle');
  });

  it('normalizes unknown and missing ids to defaults', () => {
    expect(normalizePadBindings(null)).toEqual(DEFAULT_PAD_BINDINGS);
    expect(normalizePadBindings({ padJump: 'PadCircle' }).padJump).toBe('PadCircle');
    expect(normalizePadBindings({ padJump: 'PadCircle' }).padFire).toBe('PadR2');
  });

  it('formats pad labels', () => {
    expect(formatPadBindingLabel('PadCross')).toBe('✕ CROSS');
    expect(formatPadBindingLabel('PadL2')).toBe('L2');
    expect(formatPadBindingLabel(FIXED_PAD_STICKS.padMove)).toBe('LEFT STICK');
    expect(formatPadBindingLabel(FIXED_PAD_STICKS.padLook)).toBe('RIGHT STICK');
    expect(formatPadBindingLabel('PadL3')).toBe('L3');
    expect(formatPadBindingLabel('PadR3')).toBe('R3');
    expect(formatPadBindingLabel('')).toBe('—');
  });

  it('detects conflicts and reassigns', () => {
    const map = { ...DEFAULT_PAD_BINDINGS };
    expect(findPadConflict(map, 'PadSquare', 'padFire')?.id).toBe('padJump');
    const next = reassignPadBinding(map, 'padFire', 'PadSquare');
    expect(next.padFire).toBe('PadSquare');
    expect(next.padJump).toBe('PadR2');
  });

  it('restores fixed inputs and moves obsolete D-pad assignments to free buttons', () => {
    memoryStore.set(STORAGE_KEY, JSON.stringify({
      ...DEFAULT_PAD_BINDINGS,
      padMove: 'PadRightStick',
      padLook: 'PadLeftStick',
      padAimUp: 'PadCross',
      padJump: 'PadDpadUp',
      padInteractExit: 'PadSquare',
    }));
    const loaded = loadPadBindings();
    expect(loaded).not.toHaveProperty('padMove');
    expect(loaded).not.toHaveProperty('padLook');
    expect(loaded).not.toHaveProperty('padAimUp');
    expect(loaded.padJump).toBe('PadCross');
    expect(loaded.padInteractExit).toBe('PadSquare');
    expect(new Set(Object.values(loaded)).size).toBe(Object.keys(loaded).length);
  });

  it('keeps the stick click buttons remappable', () => {
    expect(padCodeFitsAction('padFire', 'PadL3')).toBe(true);
    expect(padCodeFitsAction('padFire', 'PadR3')).toBe(true);
  });

  it('persists and loads', () => {
    savePadBindings({ ...DEFAULT_PAD_BINDINGS, padJump: 'PadCross' });
    expect(loadPadBindings().padJump).toBe('PadCross');
  });

  it('migrates the previous Jump/Interact face defaults once on load', () => {
    memoryStore.set(STORAGE_KEY, JSON.stringify({
      ...DEFAULT_PAD_BINDINGS,
      padJump: 'PadCross',
      padInteractExit: 'PadSquare',
    }));
    const loaded = loadPadBindings();
    expect(loaded.padJump).toBe('PadSquare');
    expect(loaded.padInteractExit).toBe('PadCross');
  });

  it('does not migrate a custom Jump/Interact remap', () => {
    memoryStore.set(STORAGE_KEY, JSON.stringify({
      ...DEFAULT_PAD_BINDINGS,
      padJump: 'PadCross',
      padInteractExit: 'PadTriangle',
    }));
    const loaded = loadPadBindings();
    expect(loaded.padJump).toBe('PadCross');
    expect(loaded.padInteractExit).toBe('PadTriangle');
  });

  it('resolves active button indices', () => {
    expect(padCodeFor('padFire')).toBe('PadR2');
    expect(padIndexFor('padFire')).toBe(BUTTON.r2);
    expect(padIndexFor('padJump')).toBe(BUTTON.square);
    expect(padIndexFor('padInteractExit')).toBe(BUTTON.cross);
    expect(padIndexFor('padMove')).toBeNull();
  });
});

describe('PadBindingsSession', () => {
  beforeEach(() => {
    installMemoryStorage();
    setActivePadBindings({ ...DEFAULT_PAD_BINDINGS }, { persist: false });
    endPadBindingsSession();
  });

  it('keeps active bindings until commit', () => {
    beginPadBindingsSession();
    applyDraftPadReassign('padJump', 'PadCross');
    expect(padCodeFor('padJump')).toBe('PadSquare');
    expect(getDraftPadBindings().padJump).toBe('PadCross');
    commitPadBindings();
    expect(padCodeFor('padJump')).toBe('PadCross');
  });

  it('abandon leaves active unchanged', () => {
    beginPadBindingsSession();
    applyDraftPadReassign('padJump', 'PadCross');
    abandonPadBindings();
    expect(getDraftPadBindings().padJump).toBe('PadSquare');
    expect(padCodeFor('padJump')).toBe('PadSquare');
  });

  it('reset only updates draft', () => {
    setActivePadBindings({ ...DEFAULT_PAD_BINDINGS, padJump: 'PadCross' }, { persist: true });
    beginPadBindingsSession();
    resetDraftPadToDefaults();
    expect(getDraftPadBindings().padJump).toBe('PadSquare');
    expect(padCodeFor('padJump')).toBe('PadCross');
  });

  it('reports conflict without mutating draft', () => {
    beginPadBindingsSession();
    const result = trySetDraftPadBinding('padFire', 'PadSquare');
    expect(result.ok).toBe(false);
    expect(result.conflict?.id).toBe('padJump');
    applyDraftPadReassign('padFire', 'PadSquare');
    expect(getDraftPadBindings().padFire).toBe('PadSquare');
    expect(getDraftPadBindings().padJump).toBe('PadR2');
  });

  it('restores cleared bindings to the previous value on save', () => {
    beginPadBindingsSession();
    expect(isPadBindingsDirty()).toBe(false);
    clearDraftPadBinding('padJump');
    expect(getDraftPadBindings().padJump).toBe('');
    expect(isPadBindingsDirty()).toBe(true);
    commitPadBindings();
    expect(padCodeFor('padJump')).toBe('PadSquare');
  });

  it('does not add a fixed function to the draft when asked to clear it', () => {
    expect(clearDraftPadBinding('padMap')).not.toHaveProperty('padMap');
    expect(isPadBindingsDirty()).toBe(false);
  });

  it.each(['padMove', 'padLook'])('cannot remap or clear the display-only %s row', (id) => {
    expect(trySetDraftPadBinding(id, 'PadSquare').ok).toBe(false);
    expect(applyDraftPadReassign(id, 'PadSquare')).not.toHaveProperty(id);
    expect(clearDraftPadBinding(id)).not.toHaveProperty(id);
    expect(isPadBindingsDirty()).toBe(false);
  });
});
