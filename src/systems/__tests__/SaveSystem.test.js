import { describe, it, expect, beforeEach } from 'vitest';
import { SaveSystem, slotNameFromData, nextQuickSaveName } from '../SaveSystem.js';
import { validateSaveData, freshState, STATE_VERSION } from '../../world/WorldState.js';

function memoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function validData(overrides = {}) {
  return { ...freshState(), ...overrides };
}

describe('SaveSystem multi-slot', () => {
  /** @type {SaveSystem} */
  let saves;
  /** @type {ReturnType<typeof memoryStorage>} */
  let storage;

  beforeEach(() => {
    storage = memoryStorage();
    saves = new SaveSystem(storage);
  });

  it('starts empty with no saved games', () => {
    expect(saves.listSlots(validateSaveData)).toEqual([]);
    expect(saves.hasAnyValid(validateSaveData)).toBe(false);
    expect(saves.load(validateSaveData)).toBeNull();
  });

  it('migrates legacy damnation-save once with unknown date', () => {
    const legacy = validData({ districtId: 'fort-sable' });
    storage.setItem('damnation-save', JSON.stringify(legacy));

    const slots = saves.listSlots(validateSaveData);
    expect(slots).toHaveLength(1);
    expect(slots[0].savedAt).toBeNull();
    expect(slots[0].lastPlayedAt).toBeNull();
    expect(slots[0].status).toBe('valid');
    expect(slots[0].name).toBeTruthy();
    expect(storage.getItem('damnation-save')).toBeNull();
    expect(storage.getItem('damnation-saves')).toBeTruthy();
  });

  it('does not invent a date for migrated legacy saves', () => {
    storage.setItem('damnation-save', JSON.stringify(validData()));
    const slot = saves.listSlots(validateSaveData)[0];
    expect(slot.savedAt).toBeNull();
  });

  it('creates a slot on first save and updates the active slot afterward', () => {
    expect(saves.save(validData())).toBe(true);
    let slots = saves.listSlots(validateSaveData);
    expect(slots).toHaveLength(1);
    const firstId = slots[0].id;
    const firstSavedAt = slots[0].savedAt;
    expect(typeof firstSavedAt).toBe('number');

    expect(saves.save(validData({ headlightsOn: false }))).toBe(true);
    slots = saves.listSlots(validateSaveData);
    expect(slots).toHaveLength(1);
    expect(slots[0].id).toBe(firstId);
    expect(slots[0].data.headlightsOn).toBe(false);
    expect(slots[0].savedAt).toBeGreaterThanOrEqual(firstSavedAt);
  });

  it('creates a new slot after clearing the active slot', () => {
    saves.save(validData());
    const firstId = saves.getActiveSlotId();
    saves.clearActiveSlot();
    saves.save(validData({ engineOn: true }));
    const slots = saves.listSlots(validateSaveData);
    expect(slots).toHaveLength(2);
    expect(saves.getActiveSlotId()).not.toBe(firstId);
  });

  it('lists newest savedAt first', () => {
    saves.save(validData());
    const olderId = saves.getActiveSlotId();
    saves.clearActiveSlot();
    saves.save(validData({ engineOn: true }));
    const newerId = saves.getActiveSlotId();

    const registry = JSON.parse(storage.getItem('damnation-saves'));
    const older = registry.slots.find((s) => s.id === olderId);
    const newer = registry.slots.find((s) => s.id === newerId);
    older.savedAt = 1000;
    newer.savedAt = 5000;
    storage.setItem('damnation-saves', JSON.stringify(registry));
    saves._migrated = true;

    const slots = saves.listSlots(validateSaveData);
    expect(slots[0].id).toBe(newerId);
    expect(slots[1].id).toBe(olderId);
  });

  it('marks incompatible version without treating it as valid', () => {
    saves.save(validData());
    const registry = JSON.parse(storage.getItem('damnation-saves'));
    registry.slots[0].data.version = STATE_VERSION + 99;
    storage.setItem('damnation-saves', JSON.stringify(registry));
    saves._migrated = true;

    const slots = saves.listSlots(validateSaveData);
    expect(slots[0].status).toBe('incompatible');
    expect(saves.hasAnyValid(validateSaveData)).toBe(false);
    expect(saves.load(validateSaveData)).toBeNull();
    expect(saves.loadSlot(slots[0].id, validateSaveData)).toBeNull();
  });

  it('marks corrupt entries when data is missing', () => {
    storage.setItem('damnation-saves', JSON.stringify({
      format: 1,
      activeSlotId: 'bad',
      slots: [{ id: 'bad', name: 'Broken', savedAt: 1, lastPlayedAt: null }],
    }));
    saves._migrated = true;
    const slots = saves.listSlots(validateSaveData);
    expect(slots[0].status).toBe('corrupt');
  });

  it('deletes a slot and clears active when needed', () => {
    saves.save(validData());
    const id = saves.getActiveSlotId();
    expect(saves.deleteSlot(id)).toBe(true);
    expect(saves.listSlots(validateSaveData)).toHaveLength(0);
    expect(saves.getActiveSlotId()).toBeNull();
  });

  it('loadSlot sets active and lastPlayedAt', () => {
    saves.save(validData());
    saves.clearActiveSlot();
    const id = saves.listSlots(validateSaveData)[0].id;
    const data = saves.loadSlot(id, validateSaveData);
    expect(data).toBeTruthy();
    expect(saves.getActiveSlotId()).toBe(id);
    const slot = saves.listSlots(validateSaveData)[0];
    expect(typeof slot.lastPlayedAt).toBe('number');
  });

  it('slotNameFromData uses district name when known', () => {
    expect(slotNameFromData(validData({ districtId: 'fort-sable' }))).toBeTruthy();
    expect(slotNameFromData(null)).toBe('Saved Game');
  });

  it('quickSave creates QuickSave_0000 then increments the ordinal', () => {
    expect(nextQuickSaveName([])).toBe('QuickSave_0000');
    expect(saves.quickSave(validData())).toBe(true);
    expect(saves.listSlots(validateSaveData)[0].name).toBe('QuickSave_0000');
    expect(saves.quickSave(validData({ engineOn: true }))).toBe(true);
    const names = saves.listSlots(validateSaveData).map((s) => s.name);
    expect(names).toContain('QuickSave_0000');
    expect(names).toContain('QuickSave_0001');
    expect(saves.listSlots(validateSaveData)).toHaveLength(2);
  });

  it('namedSave creates a slot with the given name', () => {
    expect(saves.namedSave(validData(), '  Outpost Alpha  ')).toBe(true);
    const slot = saves.listSlots(validateSaveData)[0];
    expect(slot.name).toBe('Outpost Alpha');
    expect(saves.namedSave(validData(), '   ')).toBe(false);
  });
});
