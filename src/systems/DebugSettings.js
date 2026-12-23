const STORAGE_KEY = 'damnation-debug';
const VIDEO_STORAGE_KEY = 'damnation-video';

/**
 * Installation debug preferences (localStorage). Not part of game saves.
 *
 * @typedef {object} DebugSettingsData
 * @property {boolean} showPerfStats
 * @property {boolean} showColliders
 * @property {boolean} showNavGrid
 * @property {boolean} showRegionBorders
 */

/** @type {DebugSettingsData} */
export const DEFAULT_DEBUG_SETTINGS = Object.freeze({
  showPerfStats: true,
  showColliders: false,
  showNavGrid: false,
  showRegionBorders: false,
});

/**
 * @param {Partial<DebugSettingsData> | null | undefined} raw
 * @returns {DebugSettingsData}
 */
export function normalizeDebugSettings(raw) {
  return {
    // Default on when the key is missing (older installs / migrate from Video).
    showPerfStats: raw?.showPerfStats !== false,
    showColliders: raw?.showColliders === true,
    showNavGrid: raw?.showNavGrid === true,
    showRegionBorders: raw?.showRegionBorders === true,
  };
}

function migrateFromVideo() {
  try {
    const raw = localStorage.getItem(VIDEO_STORAGE_KEY);
    if (!raw) return null;
    const video = JSON.parse(raw);
    if (typeof video?.showPerfStats !== 'boolean') return null;
    return { showPerfStats: video.showPerfStats };
  } catch {
    return null;
  }
}

export function loadDebugSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeDebugSettings(JSON.parse(raw));
    const migrated = migrateFromVideo();
    const next = normalizeDebugSettings(migrated);
    saveDebugSettings(next);
    return next;
  } catch {
    return normalizeDebugSettings(null);
  }
}

/** @param {DebugSettingsData} settings */
export function saveDebugSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeDebugSettings(settings)));
  } catch {
    /* ignore quota / private mode */
  }
}

/** @type {Set<(settings: DebugSettingsData) => void>} */
const listeners = new Set();

/**
 * @param {(settings: DebugSettingsData) => void} listener
 */
export function onDebugSettingsChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(settings) {
  for (const listener of listeners) listener(settings);
}

/**
 * Apply settings live without requiring a disk write (draft preview).
 * @param {DebugSettingsData} settings
 * @returns {DebugSettingsData}
 */
export function previewDebugSettings(settings) {
  const next = normalizeDebugSettings(settings);
  emit(next);
  return next;
}

/**
 * Persist and apply debug settings.
 * @param {Partial<DebugSettingsData>} patch
 * @returns {DebugSettingsData}
 */
export function applyDebugSettings(patch) {
  const next = normalizeDebugSettings({ ...loadDebugSettings(), ...patch });
  saveDebugSettings(next);
  emit(next);
  return next;
}
