import { describe, it, expect, beforeEach } from 'vitest';
import {
  SaveSystem,
  slotNameFromData,
  nextQuickSaveName,
  findQuickSaveIndex,
  registryChecksum,
  enforceSlotCap,
  MAX_SAVE_SLOTS,
  QUICK_SAVE_NAME,
} from '../SaveSystem.js';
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
    delete registry.checksum;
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
    delete registry.checksum;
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

  it('quickSave creates one QuickSave slot and updates it in place', () => {
    expect(nextQuickSaveName([])).toBe('QuickSave_0000');
    expect(saves.quickSave(validData({ districtId: 'fort-sable', fuelLitres: 10 }))).toBe(true);
    let slots = saves.listSlots(validateSaveData);
    expect(slots).toHaveLength(1);
    expect(slots[0].name).toBe(QUICK_SAVE_NAME);
    const id = slots[0].id;
    const firstSavedAt = slots[0].savedAt;

    expect(saves.quickSave(validData({ districtId: 'fort-sable', fuelLitres: 77 }))).toBe(true);
    slots = saves.listSlots(validateSaveData);
    expect(slots).toHaveLength(1);
    expect(slots[0].id).toBe(id);
    expect(slots[0].name).toBe(QUICK_SAVE_NAME);
    expect(slots[0].data.fuelLitres).toBe(77);
    expect(slots[0].savedAt).toBeGreaterThanOrEqual(firstSavedAt);
  });

  it('quickSave reuses an older numbered QuickSave slot', () => {
    storage.setItem('damnation-saves', JSON.stringify({
      format: 1,
      activeSlotId: 'old',
      slots: [{
        id: 'old',
        name: 'QuickSave_0003',
        savedAt: 1000,
        lastPlayedAt: null,
        data: validData({ fuelLitres: 1 }),
      }],
    }));
    saves._migrated = true;
    expect(findQuickSaveIndex(saves.readRegistry().slots)).toBe(0);
    expect(saves.quickSave(validData({ fuelLitres: 50 }))).toBe(true);
    const slots = saves.listSlots(validateSaveData);
    expect(slots).toHaveLength(1);
    expect(slots[0].id).toBe('old');
    expect(slots[0].name).toBe(QUICK_SAVE_NAME);
    expect(slots[0].data.fuelLitres).toBe(50);
  });

  it('namedSave creates a slot with the given name', () => {
    expect(saves.namedSave(validData(), '  Outpost Alpha  ')).toBe(true);
    const slot = saves.listSlots(validateSaveData)[0];
    expect(slot.name).toBe('Outpost Alpha');
    expect(saves.namedSave(validData(), '   ')).toBe(false);
  });

  it('writes a checksum and a revision on each save', () => {
    expect(saves.quickSave(validData())).toBe(true);
    const first = JSON.parse(storage.getItem('damnation-saves'));
    expect(first.checksum).toBe(registryChecksum(first));
    expect(first.revision).toBe(1);
    expect(saves.quickSave(validData({ engineOn: true }))).toBe(true);
    const second = JSON.parse(storage.getItem('damnation-saves'));
    expect(second.checksum).toBe(registryChecksum(second));
    expect(second.revision).toBe(2);
  });

  it('treats a wrong checksum as damaged storage', () => {
    saves.quickSave(validData());
    const registry = JSON.parse(storage.getItem('damnation-saves'));
    registry.slots[0].data.fuelLitres = 999;
    storage.setItem('damnation-saves', JSON.stringify(registry));
    saves._migrated = true;
    expect(saves.describeProblem()).toMatch(/changed or damaged/);
    expect(saves.listSlots(validateSaveData)).toHaveLength(0);
  });

  it('accepts a legacy registry with no checksum', () => {
    storage.setItem('damnation-saves', JSON.stringify({
      format: 1,
      activeSlotId: 'legacy',
      slots: [{ id: 'legacy', name: 'Old', savedAt: 1, lastPlayedAt: null, data: validData() }],
    }));
    saves._migrated = true;
    expect(saves.describeProblem()).toBeNull();
    expect(saves.listSlots(validateSaveData)).toHaveLength(1);
  });

  it('refuses a write when another tab changed the storage', () => {
    expect(saves.quickSave(validData())).toBe(true);
    const registry = saves.beginWrite();
    expect(registry).toBeTruthy();
    // Another tab writes a different registry while this tab holds the write.
    storage.setItem('damnation-saves', JSON.stringify({
      format: 1,
      activeSlotId: 'other',
      slots: [{ id: 'other', name: 'Other', savedAt: 9, lastPlayedAt: null, data: validData() }],
    }));
    registry.slots.push({
      id: 'local',
      name: 'Local',
      savedAt: 10,
      lastPlayedAt: null,
      data: validData(),
    });
    expect(saves.writeRegistry(registry)).toBe(false);
    expect(saves.lastWriteConflict).toBe(true);
    const live = JSON.parse(storage.getItem('damnation-saves'));
    expect(live.activeSlotId).toBe('other');
  });

  it('drops the oldest named saves when the slot cap is exceeded', () => {
    for (let index = 0; index < MAX_SAVE_SLOTS; index += 1) {
      expect(saves.namedSave(validData(), `Slot ${index}`)).toBe(true);
    }
    expect(saves.listSlots(validateSaveData)).toHaveLength(MAX_SAVE_SLOTS);
    expect(saves.namedSave(validData(), 'Overflow')).toBe(true);
    const after = saves.listSlots(validateSaveData);
    expect(after).toHaveLength(MAX_SAVE_SLOTS);
    expect(after.map((slot) => slot.name)).toContain('Overflow');
    expect(after.map((slot) => slot.name)).not.toContain('Slot 0');
  });

  it('keeps the single QuickSave when named saves fill the cap', () => {
    expect(saves.quickSave(validData())).toBe(true);
    for (let index = 0; index < MAX_SAVE_SLOTS - 1; index += 1) {
      expect(saves.namedSave(validData(), `Slot ${index}`)).toBe(true);
    }
    expect(saves.listSlots(validateSaveData)).toHaveLength(MAX_SAVE_SLOTS);
    expect(saves.namedSave(validData(), 'Overflow')).toBe(true);
    const names = saves.listSlots(validateSaveData).map((slot) => slot.name);
    expect(names).toHaveLength(MAX_SAVE_SLOTS);
    expect(names).toContain(QUICK_SAVE_NAME);
    expect(names).toContain('Overflow');
  });

  it('prefers removing numbered quick saves over named saves when enforcing the cap', () => {
    const registry = {
      activeSlotId: 'keep',
      slots: [
        { id: 'keep', name: 'Campaign', savedAt: 1, data: {} },
        { id: 'q0', name: 'QuickSave_0000', savedAt: 2, data: {} },
        { id: 'q1', name: 'QuickSave_0001', savedAt: 3, data: {} },
      ],
    };
    enforceSlotCap(registry, 2);
    expect(registry.slots).toHaveLength(2);
    expect(registry.slots.map((slot) => slot.id)).toEqual(['keep', 'q1']);
  });

  it('keeps the fixed QuickSave slot while pruning named saves', () => {
    const registry = {
      activeSlotId: 'n1',
      slots: [
        { id: 'qs', name: QUICK_SAVE_NAME, savedAt: 1, data: {} },
        { id: 'n0', name: 'Old', savedAt: 2, data: {} },
        { id: 'n1', name: 'New', savedAt: 3, data: {} },
      ],
    };
    enforceSlotCap(registry, 2);
    expect(registry.slots.map((slot) => slot.id)).toEqual(['qs', 'n1']);
  });
});
