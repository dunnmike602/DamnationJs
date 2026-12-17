import { describe, it, expect, beforeEach } from 'vitest';
import { SaveSystem } from '../SaveSystem.js';
import { validateSaveData, freshState } from '../../world/WorldState.js';

const KEY = 'damnation-saves';
const BACKUP = 'damnation-saves-corrupt-';

/** A storage with key enumeration. `failWrites` makes every setItem fail, as a full storage does. */
function enumerableStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    failWrites: false,
    failReads: false,
    get length() { return map.size; },
    key(index) { return [...map.keys()][index] ?? null; },
    getItem(key) {
      if (this.failReads) throw new Error('blocked');
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (this.failWrites) throw new Error('quota');
      map.set(key, String(value));
    },
    removeItem(key) { map.delete(key); },
    keys() { return [...map.keys()]; },
  };
}

const backupKeys = (storage) => storage.keys().filter((key) => key.startsWith(BACKUP));
const data = () => ({ ...freshState() });

describe('SaveSystem with damaged stored data', () => {
  let storage;
  let saves;

  beforeEach(() => {
    storage = enumerableStorage();
    saves = new SaveSystem(storage);
  });

  it('keeps a copy of text that is not valid JSON before the first save', () => {
    storage.setItem(KEY, '{"slots":[{"id":"a"');
    expect(saves.describeProblem()).toMatch(/could not be read/);

    expect(saves.quickSave(data())).toBe(true);

    const copies = backupKeys(storage);
    expect(copies).toHaveLength(1);
    expect(storage.getItem(copies[0])).toBe('{"slots":[{"id":"a"');
    expect(saves.listSlots(validateSaveData)).toHaveLength(1);
    expect(saves.describeProblem()).toBeNull();
  });

  it('treats a stored value of the wrong shape as damaged', () => {
    for (const raw of ['[]', '5', 'null', '"text"', '{"slots":"no"}', '{}']) {
      const local = enumerableStorage();
      const system = new SaveSystem(local);
      local.setItem(KEY, raw);
      expect(system.describeProblem(), raw).not.toBeNull();
      expect(system.quickSave(data()), raw).toBe(true);
      expect(local.getItem(backupKeys(local)[0]), raw).toBe(raw);
    }
  });

  it('does not report a problem when there are no saves', () => {
    expect(saves.describeProblem()).toBeNull();
    expect(saves.quickSave(data())).toBe(true);
    expect(backupKeys(storage)).toHaveLength(0);
  });

  it('refuses to save when the damaged data cannot be copied', () => {
    storage.setItem(KEY, 'not json');
    storage.failWrites = true;
    expect(saves.quickSave(data())).toBe(false);
    storage.failWrites = false;
    expect(storage.getItem(KEY)).toBe('not json');
  });

  it('refuses to save when the storage cannot be read', () => {
    storage.failReads = true;
    expect(saves.quickSave(data())).toBe(false);
    expect(saves.describeProblem()).not.toBeNull();
  });

  it('does not copy the same damaged text twice', () => {
    storage.setItem(KEY, 'broken');
    // `beginWrite` alone does not replace the registry, so the same text is seen twice.
    saves.beginWrite();
    saves.beginWrite();
    expect(backupKeys(storage)).toHaveLength(1);
  });

  it('keeps only the newest copies', () => {
    for (let index = 1; index <= 5; index += 1) {
      storage.setItem(`${BACKUP}${index}`, `old ${index}`);
    }
    storage.setItem(KEY, 'broken now');
    expect(saves.quickSave(data())).toBe(true);
    const keys = backupKeys(storage);
    expect(keys).toHaveLength(3);
    expect(keys.map((key) => storage.getItem(key))).toContain('broken now');
    expect(keys).not.toContain(`${BACKUP}1`);
  });

  it('keeps the good slots and copies the text when a slot entry is not an object', () => {
    const good = { id: 'g', name: 'Good', savedAt: 1, lastPlayedAt: null, data: data() };
    const text = JSON.stringify({ format: 1, activeSlotId: 'g', slots: [good, null, 7] });
    storage.setItem(KEY, text);
    expect(saves.quickSave(data())).toBe(true);
    expect(storage.getItem(backupKeys(storage)[0])).toBe(text);
    expect(saves.listSlots(validateSaveData).map((slot) => slot.id)).toContain('g');
  });

  it('keeps a slot whose data is damaged, marked as corrupt', () => {
    const bad = { id: 'b', name: 'Bad', savedAt: 1, lastPlayedAt: null, data: 'not an object' };
    storage.setItem(KEY, JSON.stringify({ format: 1, activeSlotId: null, slots: [bad] }));
    expect(saves.quickSave(data())).toBe(true);
    const slots = saves.listSlots(validateSaveData);
    expect(slots.find((slot) => slot.id === 'b')?.status).toBe('corrupt');
    expect(backupKeys(storage)).toHaveLength(0);
  });

  it('does not replace a damaged registry with the legacy save', () => {
    storage.setItem(KEY, 'broken');
    storage.setItem('damnation-save', JSON.stringify(data()));
    saves.listSlots(validateSaveData);
    expect(storage.getItem(KEY)).toBe('broken');
    expect(storage.getItem('damnation-save')).not.toBeNull();
  });

  it('leaves the legacy save in place after the damaged registry is replaced', () => {
    storage.setItem(KEY, 'broken');
    storage.setItem('damnation-save', JSON.stringify(data()));
    expect(saves.quickSave(data())).toBe(true);
    // The registry now holds one slot, so the legacy key is not migrated and stays as it is.
    expect(saves.listSlots(validateSaveData)).toHaveLength(1);
    expect(storage.getItem('damnation-save')).not.toBeNull();
  });
});
