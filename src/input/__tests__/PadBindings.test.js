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
      'Player - On Foot', 'Truck - External', 'Truck - Internal', 'General',
    ]);
    const [player, exterior, interior, general] = PAD_CONTROL_GROUPS.map(({ rows }) => Object.fromEntries(rows));
    expect(player).toMatchObject({
      padMove: 'Move', padLook: 'Look', padPanCamera: 'Fast Look', padJump: 'Jump', padInteractExit: 'Interact',
      padCameraReset: 'Reset Camera', padTogglePace: 'Toggle Walk / Run',
    });
    expect(DEFAULT_PAD_BINDINGS.padTogglePace).toBe('PadL1');
    expect(DEFAULT_PAD_BINDINGS.padPrevWeapon).toBe('');
    expect(DEFAULT_PAD_BINDINGS.padNextWeapon).toBe('');
    expect(player).not.toHaveProperty('padPrevWeapon');
    expect(player).not.toHaveProperty('padNextWeapon');
    expect(exterior).not.toHaveProperty('padPrevWeapon');
    expect(exterior).not.toHaveProperty('padNextWeapon');
    expect(interior).not.toHaveProperty('padPrevWeapon');
    expect(interior).not.toHaveProperty('padNextWeapon');
    expect(general).toEqual({ padFieldKit: 'Field Kit', padMenu: 'Menu' });
    expect(FIXED_PAD_STICKS.padFieldKit).toBe('PadShare');
    expect(FIXED_PAD_STICKS.padMenu).toBe('PadOptions');
    expect(PAD_CONTROL_GROUPS[0].rows.map(([id]) => id).slice(0, 3)).toEqual(['padMove', 'padLook', 'padPanCamera']);
    expect(PAD_CONTROL_GROUPS[1].rows.map(([id]) => id).slice(0, 4)).toEqual([
      'padMove', 'padLook', 'padPanCamera', 'padCameraReset',
    ]);
    expect(exterior).toMatchObject({
      padMove: 'Steering Control', padLook: 'Move Cursor', padPanCamera: 'Pan Camera',
      padEquipment: 'Engine On/Off', padHeadlights: 'Head(Tail)Lights On/Off', padJump: 'Toggle Sights',
      padCameraReset: 'Reset Camera', padInteractExit: 'Exit Truck', padAimDpad: 'Aim Gun',
      padSprintCruise: 'Neutral', padNeutral: 'Neutral',
    });
    expect(interior).not.toHaveProperty('padPanCamera');
    expect(interior).toMatchObject({
      padMove: 'Steering Control', padLook: 'Move Cursor',
      padEquipment: 'Engine On/Off', padHeadlights: 'Head(Tail)Lights On/Off', padJump: 'Toggle Sights',
      padCameraReset: 'Reset View / Hold stick click for views',
      padSprintCruise: 'Reset View', padNeutral: 'Neutral', padAimDpad: 'Aim Gun',
    });
    expect(player).not.toHaveProperty('padEquipment');
    expect(player).not.toHaveProperty('padHeadlights');
    expect(player).not.toHaveProperty('padNeutral');
    expect(player).not.toHaveProperty('padAimDpad');
    expect(DEFAULT_PAD_BINDINGS.padHeadlights).toBe('PadL1');
    expect(DEFAULT_PAD_BINDINGS.padNeutral).toBe('PadR1');
    expect(FIXED_PAD_STICKS.padAimDpad).toBe('PadDpad');
    expect(DEFAULT_PAD_BINDINGS.padCameraReset).toBe('PadR3');
    expect(FIXED_PAD_STICKS.padLook).toBe('PadRightStick');
    expect(FIXED_PAD_STICKS.padPanCamera).toBe('PadLeftStickClick');
    const actions = new Set(PAD_CONTROL_GROUPS.flatMap(({ rows }) => rows.map(([id]) => id)));
    const listedBindings = Object.keys(DEFAULT_PAD_BINDINGS).filter((id) => id !== 'padPrevWeapon' && id !== 'padNextWeapon');
    expect(actions).toEqual(new Set([...listedBindings, ...Object.keys(FIXED_PAD_STICKS)]));
    for (const id of ['padMap', 'padPause', 'padPrevWeapon', 'padNextWeapon', 'padAimUp', 'padAimDown', 'padAimLeft', 'padAimRight']) {
      expect(actions.has(id)).toBe(false);
    }
    expect(actions.has('padHeadlights')).toBe(true);
    expect(actions.has('padNeutral')).toBe(true);
    expect(actions.has('padAimDpad')).toBe(true);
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
    'PadDpadUp', 'PadDpadDown', 'PadDpadLeft', 'PadDpadRight', 'PadLeftStick', 'PadRightStick', 'PadLeftStickClick',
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
    expect(formatPadBindingLabel(FIXED_PAD_STICKS.padPanCamera)).toBe('PUSH LEFT STICK');
    expect(formatPadBindingLabel(FIXED_PAD_STICKS.padAimDpad)).toBe('D-PAD');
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

  it('lets Toggle Walk / Run and the truck headlights share L1', () => {
    const map = { ...DEFAULT_PAD_BINDINGS };
    expect(findPadConflict(map, 'PadL1', 'padHeadlights')).toBeNull();
    expect(findPadConflict(map, 'PadL1', 'padTogglePace')).toBeNull();
    const next = reassignPadBinding(map, 'padHeadlights', 'PadL1');
    expect(next.padHeadlights).toBe('PadL1');
    expect(next.padTogglePace).toBe('PadL1');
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
    expect(loaded.padHeadlights).toBe('PadL1');
    expect(loaded.padNeutral).toBe('PadR1');
    expect(loaded.padTogglePace).toBe('PadL1');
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

  it('moves the old L1 previous-weapon default onto Toggle Walk / Run', () => {
    const { padTogglePace, ...legacy } = DEFAULT_PAD_BINDINGS;
    memoryStore.set(STORAGE_KEY, JSON.stringify({
      ...legacy,
      padPrevWeapon: 'PadL1',
    }));
    const loaded = loadPadBindings();
    expect(loaded.padTogglePace).toBe('PadL1');
    expect(loaded.padPrevWeapon).toBe('');
    expect(loaded.padNextWeapon).toBe('');
    expect(padTogglePace).toBe('PadL1');
  });

  it('clears saved Previous Weapon and Next Weapon assignments', () => {
    memoryStore.set(STORAGE_KEY, JSON.stringify({
      ...DEFAULT_PAD_BINDINGS,
      padPrevWeapon: 'PadL2',
      padNextWeapon: 'PadR1',
    }));
    const loaded = loadPadBindings();
    expect(loaded.padPrevWeapon).toBe('');
    expect(loaded.padNextWeapon).toBe('');
  });

  it('does not take L1 for walk / run when another action already uses it', () => {
    const { padTogglePace, ...legacy } = DEFAULT_PAD_BINDINGS;
    memoryStore.set(STORAGE_KEY, JSON.stringify({
      ...legacy,
      padPrevWeapon: 'PadR1',
      padNextWeapon: '',
      padFire: 'PadL1',
    }));
    const loaded = loadPadBindings();
    expect(loaded.padFire).toBe('PadL1');
    expect(loaded.padTogglePace).toBe('');
    expect(padTogglePace).toBe('PadL1');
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
    clearDraftPadBinding('padNeutral');
    expect(trySetDraftPadBinding('padHeadlights', 'PadR1').ok).toBe(true);
    expect(trySetDraftPadBinding('padHeadlights', 'PadL1').ok).toBe(true);
    expect(getDraftPadBindings().padTogglePace).toBe('PadL1');
    expect(trySetDraftPadBinding('padTogglePace', 'PadR1').ok).toBe(true);
    expect(trySetDraftPadBinding('padTogglePace', 'PadL1').ok).toBe(true);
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

  it.each(['padMove', 'padLook', 'padPanCamera', 'padAimDpad'])('cannot remap or clear the display-only %s row', (id) => {
    expect(trySetDraftPadBinding(id, 'PadSquare').ok).toBe(false);
    expect(applyDraftPadReassign(id, 'PadSquare')).not.toHaveProperty(id);
    expect(clearDraftPadBinding(id)).not.toHaveProperty(id);
    expect(isPadBindingsDirty()).toBe(false);
  });
});
