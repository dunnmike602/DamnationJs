import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_PAD_BINDINGS,
  findPadConflict,
  formatPadBindingLabel,
  normalizePadBindings,
  reassignPadBinding,
  savePadBindings,
  loadPadBindings,
  STORAGE_KEY,
} from '../PadBindings.js';
import {
  setActivePadBindings,
  padCodeFor,
  padIndexFor,
  padStickSideFor,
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

  it('defaults Jump / Confirm to Square and Interact / Exit to Cross', () => {
    expect(DEFAULT_PAD_BINDINGS.padJump).toBe('PadSquare');
    expect(DEFAULT_PAD_BINDINGS.padInteractExit).toBe('PadCross');
  });

  it('normalizes unknown and missing ids to defaults', () => {
    expect(normalizePadBindings(null)).toEqual(DEFAULT_PAD_BINDINGS);
    expect(normalizePadBindings({ padJump: 'PadCircle' }).padJump).toBe('PadCircle');
    expect(normalizePadBindings({ padJump: 'PadCircle' }).padFire).toBe('PadR2');
  });

  it('formats pad labels', () => {
    expect(formatPadBindingLabel('PadCross')).toBe('✕ CROSS');
    expect(formatPadBindingLabel('PadL2')).toBe('L2');
    expect(formatPadBindingLabel('PadLeftStick')).toBe('LEFT STICK');
    expect(formatPadBindingLabel('PadRightStick')).toBe('RIGHT STICK');
    expect(formatPadBindingLabel('')).toBe('—');
  });

  it('detects conflicts and reassigns', () => {
    const map = { ...DEFAULT_PAD_BINDINGS };
    expect(findPadConflict(map, 'PadSquare', 'padFire')?.id).toBe('padJump');
    const next = reassignPadBinding(map, 'padFire', 'PadSquare');
    expect(next.padFire).toBe('PadSquare');
    expect(next.padJump).toBe('PadR2');
  });

  it('includes remappable sticks and can swap them', () => {
    expect(DEFAULT_PAD_BINDINGS.padMove).toBe('PadLeftStick');
    expect(DEFAULT_PAD_BINDINGS.padLook).toBe('PadRightStick');
    const next = reassignPadBinding({ ...DEFAULT_PAD_BINDINGS }, 'padMove', 'PadRightStick');
    expect(next.padMove).toBe('PadRightStick');
    expect(next.padLook).toBe('PadLeftStick');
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

  it('resolves active indices and stick sides', () => {
    expect(padCodeFor('padFire')).toBe('PadR2');
    expect(padIndexFor('padFire')).toBe(BUTTON.r2);
    expect(padIndexFor('padJump')).toBe(BUTTON.square);
    expect(padIndexFor('padInteractExit')).toBe(BUTTON.cross);
    expect(padIndexFor('padMove')).toBeNull();
    expect(padStickSideFor('padMove')).toBe('left');
    expect(padStickSideFor('padLook')).toBe('right');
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
});
