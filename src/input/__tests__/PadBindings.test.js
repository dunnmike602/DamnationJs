import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_PAD_BINDINGS,
  findPadConflict,
  formatPadBindingLabel,
  normalizePadBindings,
  reassignPadBinding,
  savePadBindings,
  loadPadBindings,
} from '../PadBindings.js';
import {
  getActivePadBindings,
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
    expect(findPadConflict(map, 'PadCross', 'padFire')?.id).toBe('padJump');
    const next = reassignPadBinding(map, 'padFire', 'PadCross');
    expect(next.padFire).toBe('PadCross');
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
    savePadBindings({ ...DEFAULT_PAD_BINDINGS, padJump: 'PadSquare' });
    expect(loadPadBindings().padJump).toBe('PadSquare');
  });

  it('resolves active indices and stick sides', () => {
    expect(padCodeFor('padFire')).toBe('PadR2');
    expect(padIndexFor('padFire')).toBe(BUTTON.r2);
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
    applyDraftPadReassign('padJump', 'PadSquare');
    expect(padCodeFor('padJump')).toBe('PadCross');
    expect(getDraftPadBindings().padJump).toBe('PadSquare');
    commitPadBindings();
    expect(padCodeFor('padJump')).toBe('PadSquare');
  });

  it('abandon leaves active unchanged', () => {
    beginPadBindingsSession();
    applyDraftPadReassign('padJump', 'PadSquare');
    abandonPadBindings();
    expect(getDraftPadBindings().padJump).toBe('PadCross');
    expect(padCodeFor('padJump')).toBe('PadCross');
  });

  it('reset only updates draft', () => {
    setActivePadBindings({ ...DEFAULT_PAD_BINDINGS, padJump: 'PadSquare' }, { persist: true });
    beginPadBindingsSession();
    resetDraftPadToDefaults();
    expect(getDraftPadBindings().padJump).toBe('PadCross');
    expect(padCodeFor('padJump')).toBe('PadSquare');
  });

  it('reports conflict without mutating draft', () => {
    beginPadBindingsSession();
    const result = trySetDraftPadBinding('padFire', 'PadCross');
    expect(result.ok).toBe(false);
    expect(result.conflict?.id).toBe('padJump');
    applyDraftPadReassign('padFire', 'PadCross');
    expect(getDraftPadBindings().padFire).toBe('PadCross');
    expect(getDraftPadBindings().padJump).toBe('PadR2');
  });

  it('restores cleared bindings to the previous value on save', () => {
    beginPadBindingsSession();
    expect(isPadBindingsDirty()).toBe(false);
    clearDraftPadBinding('padJump');
    expect(getDraftPadBindings().padJump).toBe('');
    expect(isPadBindingsDirty()).toBe(true);
    commitPadBindings();
    expect(padCodeFor('padJump')).toBe('PadCross');
  });
});
