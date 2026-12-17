import { districtById } from '../world/districts.js';

const LEGACY_KEY = 'damnation-save';
const STORAGE_KEY = 'damnation-saves';
const FORMAT = 1;
/** Fixed display name of the single QuickSave slot. */
export const QUICK_SAVE_NAME = 'QuickSave';
/** Older numbered QuickSave_#### labels. Still recognised so they can be reused. */
const QUICK_SAVE_RE = /^QuickSave(?:_(\d+))?$/;
/** Copies of stored saves that could not be read. The time of the copy follows this text. */
const BACKUP_PREFIX = 'damnation-saves-corrupt-';
const MAX_BACKUPS = 3;
/** Most playable slots kept in the registry. Oldest quick saves are removed first. */
export const MAX_SAVE_SLOTS = 50;

/**
 * Index of the QuickSave slot to update, or -1 when none exists.
 * Prefers the exact name "QuickSave", then the newest numbered QuickSave_####.
 * @param {Array<{ name?: string, savedAt?: number | null }>} slots
 */
export function findQuickSaveIndex(slots) {
  let exact = -1;
  let best = -1;
  let bestTime = -1;
  for (let index = 0; index < slots.length; index += 1) {
    const name = slots[index]?.name;
    if (typeof name !== 'string') continue;
    if (name === QUICK_SAVE_NAME) {
      exact = index;
      continue;
    }
    if (!QUICK_SAVE_RE.test(name)) continue;
    const time = typeof slots[index].savedAt === 'number' ? slots[index].savedAt : 0;
    if (time >= bestTime) {
      bestTime = time;
      best = index;
    }
  }
  return exact >= 0 ? exact : best;
}

/**
 * @deprecated Numbered QuickSave labels are no longer created. Kept for tests of old names.
 * @param {Array<{ name?: string }>} slots
 */
export function nextQuickSaveName(slots) {
  let max = -1;
  for (const slot of slots) {
    const match = typeof slot?.name === 'string' ? slot.name.match(/^QuickSave_(\d+)$/) : null;
    if (!match) continue;
    const value = Number.parseInt(match[1], 10);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return `QuickSave_${String(max + 1).padStart(4, '0')}`;
}

/**
 * FNV-1a hash of the registry body. Used to detect damage and casual edits.
 * @param {{ format?: number, activeSlotId?: string | null, revision?: number, slots?: unknown }} registry
 */
export function registryChecksum(registry) {
  const payload = JSON.stringify({
    format: registry.format ?? FORMAT,
    activeSlotId: registry.activeSlotId ?? null,
    revision: registry.revision ?? 0,
    slots: registry.slots ?? [],
  });
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < payload.length; index += 1) {
    hash ^= payload.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Drop oldest slots until the list fits the cap. Quick saves go first.
 * @param {{ activeSlotId: string | null, slots: object[] }} registry
 * @param {number} [maxSlots]
 */
export function enforceSlotCap(registry, maxSlots = MAX_SAVE_SLOTS) {
  const limit = Math.max(1, Math.floor(maxSlots));
  while (registry.slots.length > limit) {
    let index = oldestNumberedQuickSaveIndex(registry.slots);
    if (index < 0) {
      index = oldestSlotIndex(registry.slots, registry.activeSlotId, { skipQuickSave: true });
    }
    if (index < 0) index = oldestSlotIndex(registry.slots, registry.activeSlotId, { skipQuickSave: false });
    if (index < 0) index = 0;
    const [removed] = registry.slots.splice(index, 1);
    if (registry.activeSlotId === removed?.id) {
      registry.activeSlotId = registry.slots[0]?.id ?? null;
    }
  }
  return registry;
}

/** Oldest legacy QuickSave_#### slot. The fixed "QuickSave" slot is not chosen here. */
function oldestNumberedQuickSaveIndex(slots) {
  let best = -1;
  let bestTime = Infinity;
  for (let index = 0; index < slots.length; index += 1) {
    const name = slots[index]?.name;
    if (typeof name !== 'string' || !/^QuickSave_\d+$/.test(name)) continue;
    const time = typeof slots[index].savedAt === 'number' ? slots[index].savedAt : 0;
    if (time < bestTime) {
      bestTime = time;
      best = index;
    }
  }
  return best;
}

/**
 * @param {object[]} slots
 * @param {string | null} activeId
 * @param {{ skipQuickSave?: boolean }} [opts]
 */
function oldestSlotIndex(slots, activeId, opts = {}) {
  let best = -1;
  let bestTime = Infinity;
  for (let index = 0; index < slots.length; index += 1) {
    if (slots[index]?.id === activeId) continue;
    if (opts.skipQuickSave && slots[index]?.name === QUICK_SAVE_NAME) continue;
    const time = typeof slots[index].savedAt === 'number' ? slots[index].savedAt : 0;
    if (time < bestTime) {
      bestTime = time;
      best = index;
    }
  }
  return best;
}

function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `slot-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function emptyRegistry() {
  return { format: FORMAT, activeSlotId: null, revision: 0, slots: [] };
}

/**
 * @param {unknown} raw
 * @returns {{ format: number, activeSlotId: string | null, revision: number, slots: object[] }}
 */
function normalizeRegistry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyRegistry();
  const slots = Array.isArray(raw.slots) ? raw.slots.filter((s) => s && typeof s === 'object') : [];
  const activeSlotId = typeof raw.activeSlotId === 'string' ? raw.activeSlotId : null;
  const revision = typeof raw.revision === 'number' && Number.isFinite(raw.revision)
    ? Math.max(0, Math.floor(raw.revision))
    : 0;
  return { format: FORMAT, activeSlotId, revision, slots };
}

/**
 * Default slot title from the player's district in the save data.
 * @param {object | null | undefined} data
 */
export function slotNameFromData(data) {
  const districtName = data?.districtId ? districtById(data.districtId)?.name : null;
  if (districtName) return districtName;
  return 'Saved Game';
}

/**
 * Multi-slot localStorage save registry.
 * Migrates the legacy single-key `damnation-save` on first access.
 */
export class SaveSystem {
  constructor(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    this.storage = storage;
    this._migrated = false;
    /** Raw text observed at beginWrite. Used to refuse a write when another tab changed storage. */
    this._writeBaseRaw = null;
    this._writeGuard = false;
    /** True when the last write failed because storage changed after beginWrite. */
    this.lastWriteConflict = false;
  }

  /**
   * Read the stored registry text and say if it can be used.
   * An empty result (no key) is normal. An unreadable result means that data exists
   * but cannot be used: a write now would replace it.
   * @returns {{
   *   state: 'empty' | 'ok' | 'unreadable',
   *   raw: string | null,
   *   parsed: any,
   *   reason: 'checksum' | 'parse' | 'shape' | 'blocked' | null,
   * }}
   */
  readStored() {
    if (!this.storage) return { state: 'empty', raw: null, parsed: null, reason: null };
    let raw;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
    } catch {
      // The storage is blocked. The data cannot be read and cannot be backed up.
      return { state: 'unreadable', raw: null, parsed: null, reason: 'blocked' };
    }
    if (raw === null || raw === undefined || raw === '') {
      return { state: 'empty', raw: null, parsed: null, reason: null };
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { state: 'unreadable', raw, parsed: null, reason: 'parse' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.slots)) {
      return { state: 'unreadable', raw, parsed: null, reason: 'shape' };
    }
    if (typeof parsed.checksum === 'string') {
      const expected = registryChecksum(parsed);
      if (parsed.checksum !== expected) {
        return { state: 'unreadable', raw, parsed: null, reason: 'checksum' };
      }
    }
    return { state: 'ok', raw, parsed, reason: null };
  }

  /**
   * The registry and the state of the stored data.
   * `dropped` counts slot entries that are not objects and cannot be kept.
   */
  inspectRegistry() {
    this.migrateLegacy();
    const stored = this.readStored();
    if (stored.state !== 'ok') {
      return {
        registry: emptyRegistry(),
        state: stored.state,
        raw: stored.raw,
        dropped: 0,
        reason: stored.reason,
      };
    }
    const registry = normalizeRegistry(stored.parsed);
    return {
      registry,
      state: stored.state,
      raw: stored.raw,
      dropped: stored.parsed.slots.length - registry.slots.length,
      reason: null,
    };
  }

  /** @returns {{ format: number, activeSlotId: string | null, revision: number, slots: object[] }} */
  readRegistry() {
    return this.inspectRegistry().registry;
  }

  /**
   * A message for the player when saved games exist but cannot be read, otherwise null.
   * @returns {string | null}
   */
  describeProblem() {
    const { state, reason } = this.inspectRegistry();
    if (state !== 'unreadable') return null;
    if (reason === 'checksum') {
      return 'Your saved games were changed or damaged. A copy of the data is kept. '
        + 'A new save starts a new list.';
    }
    return 'Your saved games could not be read. A copy of the damaged data is kept. '
      + 'A new save starts a new list.';
  }

  /**
   * Keys of the backup copies, oldest first.
   * @returns {string[]}
   */
  backupKeys() {
    const storage = /** @type {any} */ (this.storage);
    if (!storage || typeof storage.key !== 'function' || typeof storage.length !== 'number') return [];
    const keys = [];
    try {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (typeof key === 'string' && key.startsWith(BACKUP_PREFIX)) keys.push(key);
      }
    } catch {
      return [];
    }
    const time = (key) => Number.parseInt(key.slice(BACKUP_PREFIX.length), 10) || 0;
    return keys.sort((a, b) => time(a) - time(b));
  }

  /**
   * Keep a copy of stored text that a write is about to replace.
   * @param {string} raw
   * @returns {boolean} True when a copy exists.
   */
  backUp(raw) {
    if (!this.storage) return false;
    const keys = this.backupKeys();
    try {
      if (keys.some((key) => this.storage.getItem(key) === raw)) return true;
      this.storage.setItem(`${BACKUP_PREFIX}${Date.now()}`, raw);
    } catch {
      return false;
    }
    // Keep only the newest copies, so that backups never fill the storage.
    const old = this.backupKeys().slice(0, -MAX_BACKUPS);
    for (const key of old) {
      try {
        this.storage.removeItem(key);
      } catch {
        /* ignore */
      }
    }
    return true;
  }

  /**
   * Read the registry for a change. Stored data that the change would lose is copied first.
   * @returns {{ format: number, activeSlotId: string | null, revision: number, slots: object[] } | null}
   *   Null when the stored data is damaged and no copy could be made. The caller must not write.
   */
  beginWrite() {
    const { registry, state, raw, dropped } = this.inspectRegistry();
    if (state === 'unreadable' || dropped > 0) {
      if (raw === null || !this.backUp(raw)) return null;
    }
    this._writeBaseRaw = raw ?? null;
    this._writeGuard = true;
    this.lastWriteConflict = false;
    return registry;
  }

  /**
   * @param {{ format: number, activeSlotId: string | null, revision?: number, slots: object[] }} registry
   */
  writeRegistry(registry) {
    if (!this.storage) return false;
    try {
      if (this._writeGuard) {
        let live;
        try {
          live = this.storage.getItem(STORAGE_KEY);
        } catch {
          this._writeGuard = false;
          return false;
        }
        const liveRaw = live === null || live === undefined || live === '' ? null : live;
        if (liveRaw !== this._writeBaseRaw) {
          this.lastWriteConflict = true;
          this._writeGuard = false;
          return false;
        }
      }
      enforceSlotCap(registry);
      const next = {
        format: FORMAT,
        activeSlotId: registry.activeSlotId,
        revision: (registry.revision ?? 0) + 1,
        slots: registry.slots,
      };
      next.checksum = registryChecksum(next);
      const text = JSON.stringify(next);
      this.storage.setItem(STORAGE_KEY, text);
      this._writeBaseRaw = text;
      this._writeGuard = false;
      this.lastWriteConflict = false;
      registry.revision = next.revision;
      return true;
    } catch {
      this._writeGuard = false;
      return false;
    }
  }

  migrateLegacy() {
    if (this._migrated || !this.storage) return;
    this._migrated = true;
    const stored = this.readStored();
    if (stored.state === 'unreadable') {
      // Do not replace data that exists but cannot be read. Try again when it is repaired.
      this._migrated = false;
      return;
    }
    if (stored.state === 'ok' && stored.parsed.slots.length > 0) return;

    let legacyData = null;
    try {
      const legacyRaw = this.storage.getItem(LEGACY_KEY);
      if (legacyRaw) legacyData = JSON.parse(legacyRaw);
    } catch {
      legacyData = null;
    }
    if (!legacyData || typeof legacyData !== 'object') return;

    const slot = {
      id: newId(),
      name: slotNameFromData(legacyData),
      savedAt: null,
      lastPlayedAt: null,
      data: legacyData,
    };
    const registry = emptyRegistry();
    registry.slots = [slot];
    registry.activeSlotId = slot.id;
    this._writeBaseRaw = stored.raw ?? null;
    this._writeGuard = true;
    if (this.writeRegistry(registry)) {
      try {
        this.storage.removeItem(LEGACY_KEY);
      } catch {
        /* ignore */
      }
    }
  }

  /**
   * @param {(data: object) => boolean} [validate]
   * @returns {Array<{
   *   id: string,
   *   name: string,
   *   savedAt: number | null,
   *   lastPlayedAt: number | null,
   *   data: object | null,
   *   status: 'valid' | 'incompatible' | 'corrupt',
   * }>}
   */
  listSlots(validate) {
    const registry = this.readRegistry();
    const isValid = typeof validate === 'function' ? validate : () => true;
    /** @type {Array<object>} */
    const entries = [];

    for (const raw of registry.slots) {
      const id = typeof raw.id === 'string' ? raw.id : null;
      if (!id) continue;
      const data = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : null;
      const savedAt = typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) ? raw.savedAt : null;
      const lastPlayedAt = typeof raw.lastPlayedAt === 'number' && Number.isFinite(raw.lastPlayedAt)
        ? raw.lastPlayedAt
        : null;
      const name = typeof raw.name === 'string' && raw.name.trim()
        ? raw.name
        : slotNameFromData(data);

      let status = 'corrupt';
      if (data) {
        status = isValid(data) ? 'valid' : 'incompatible';
      }

      entries.push({
        id,
        name,
        savedAt,
        lastPlayedAt,
        data,
        status,
      });
    }

    entries.sort((a, b) => {
      const aTime = a.savedAt ?? -1;
      const bTime = b.savedAt ?? -1;
      if (bTime !== aTime) return bTime - aTime;
      const aPlay = a.lastPlayedAt ?? -1;
      const bPlay = b.lastPlayedAt ?? -1;
      return bPlay - aPlay;
    });

    return entries;
  }

  getSlot(id) {
    if (typeof id !== 'string') return null;
    return this.listSlots().find((slot) => slot.id === id) ?? null;
  }

  getActiveSlotId() {
    return this.readRegistry().activeSlotId;
  }

  setActiveSlot(id) {
    const registry = this.beginWrite();
    if (!registry) return false;
    if (id !== null && !registry.slots.some((s) => s.id === id)) return false;
    registry.activeSlotId = id;
    return this.writeRegistry(registry);
  }

  clearActiveSlot() {
    return this.setActiveSlot(null);
  }

  /**
   * Update active slot, or create a new slot when none is active.
   * @param {object} data
   * @returns {boolean}
   */
  save(data) {
    if (!data || typeof data !== 'object') return false;
    const registry = this.beginWrite();
    if (!registry) return false;
    const now = Date.now();
    const name = slotNameFromData(data);
    const activeId = registry.activeSlotId;
    const index = activeId ? registry.slots.findIndex((s) => s.id === activeId) : -1;

    if (index >= 0) {
      const prev = registry.slots[index];
      registry.slots[index] = {
        id: prev.id,
        name,
        savedAt: now,
        lastPlayedAt: typeof prev.lastPlayedAt === 'number' ? prev.lastPlayedAt : null,
        data,
      };
      return this.writeRegistry(registry);
    }

    const slot = {
      id: newId(),
      name,
      savedAt: now,
      lastPlayedAt: null,
      data,
    };
    registry.slots.push(slot);
    registry.activeSlotId = slot.id;
    return this.writeRegistry(registry);
  }

  /**
   * Update the single QuickSave slot, or create it when none exists.
   * Updates the save time and the world data (including location). The slot name stays "QuickSave".
   * @param {object} data
   * @returns {boolean}
   */
  quickSave(data) {
    if (!data || typeof data !== 'object') return false;
    const registry = this.beginWrite();
    if (!registry) return false;
    const now = Date.now();
    const index = findQuickSaveIndex(registry.slots);
    if (index >= 0) {
      const prev = registry.slots[index];
      registry.slots[index] = {
        id: prev.id,
        name: QUICK_SAVE_NAME,
        savedAt: now,
        lastPlayedAt: typeof prev.lastPlayedAt === 'number' ? prev.lastPlayedAt : null,
        data,
      };
      registry.activeSlotId = prev.id;
      return this.writeRegistry(registry);
    }
    const slot = {
      id: newId(),
      name: QUICK_SAVE_NAME,
      savedAt: now,
      lastPlayedAt: null,
      data,
    };
    registry.slots.push(slot);
    registry.activeSlotId = slot.id;
    return this.writeRegistry(registry);
  }

  /**
   * Create a new slot with an explicit display name and set it active.
   * @param {object} data
   * @param {string} name
   * @returns {boolean}
   */
  namedSave(data, name) {
    if (!data || typeof data !== 'object') return false;
    const label = typeof name === 'string' ? name.trim() : '';
    if (!label) return false;
    const registry = this.beginWrite();
    if (!registry) return false;
    const slot = {
      id: newId(),
      name: label.slice(0, 64),
      savedAt: Date.now(),
      lastPlayedAt: null,
      data,
    };
    registry.slots.push(slot);
    registry.activeSlotId = slot.id;
    return this.writeRegistry(registry);
  }

  /**
   * Load world data for CONTINUE: newest valid slot by savedAt.
   * @param {(data: object) => boolean} [validate]
   * @returns {object | null}
   */
  load(validate) {
    const valid = this.listSlots(validate).filter((s) => s.status === 'valid');
    if (!valid.length) return null;
    const newest = valid[0];
    this.markPlayed(newest.id);
    return newest.data;
  }

  /**
   * @param {string} id
   * @param {(data: object) => boolean} [validate]
   * @returns {object | null}
   */
  loadSlot(id, validate) {
    const slot = this.listSlots(validate).find((s) => s.id === id);
    if (!slot || slot.status !== 'valid' || !slot.data) return null;
    this.markPlayed(id);
    return slot.data;
  }

  /**
   * @param {string} id
   */
  markPlayed(id) {
    const registry = this.beginWrite();
    if (!registry) return false;
    const index = registry.slots.findIndex((s) => s.id === id);
    if (index < 0) return false;
    const prev = registry.slots[index];
    registry.slots[index] = {
      ...prev,
      lastPlayedAt: Date.now(),
    };
    registry.activeSlotId = id;
    return this.writeRegistry(registry);
  }

  /**
   * @param {string} id
   */
  deleteSlot(id) {
    if (typeof id !== 'string') return false;
    const registry = this.beginWrite();
    if (!registry) return false;
    const next = registry.slots.filter((s) => s.id !== id);
    if (next.length === registry.slots.length) return false;
    registry.slots = next;
    if (registry.activeSlotId === id) {
      registry.activeSlotId = next[0]?.id ?? null;
    }
    return this.writeRegistry(registry);
  }

  hasAnyValid(validate) {
    return this.listSlots(validate).some((s) => s.status === 'valid');
  }
}
