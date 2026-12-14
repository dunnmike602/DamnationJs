const STORAGE_KEY = 'damnation-audio';

/** @typedef {'master' | 'music' | 'effects' | 'voice'} AudioBusId */

/**
 * @typedef {object} AudioSettingsData
 * @property {number} master
 * @property {number} music
 * @property {number} effects
 * @property {number} voice
 * @property {boolean} muted  Installation mute; does not change bus levels.
 */

/** @type {AudioSettingsData} */
export const DEFAULT_AUDIO_SETTINGS = Object.freeze({
  master: 1,
  music: 1,
  effects: 1,
  voice: 1,
  muted: false,
});

/**
 * @param {unknown} value
 * @param {number} fallback
 */
function clamp01(value, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/**
 * @param {Partial<AudioSettingsData> | null | undefined} raw
 * @returns {AudioSettingsData}
 */
export function normalizeAudioSettings(raw) {
  const base = { ...DEFAULT_AUDIO_SETTINGS, ...(raw || {}) };
  return {
    master: clamp01(base.master, DEFAULT_AUDIO_SETTINGS.master),
    music: clamp01(base.music, DEFAULT_AUDIO_SETTINGS.music),
    effects: clamp01(base.effects, DEFAULT_AUDIO_SETTINGS.effects),
    voice: clamp01(base.voice, DEFAULT_AUDIO_SETTINGS.voice),
    muted: base.muted === true,
  };
}

export function loadAudioSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeAudioSettings(null);
    return normalizeAudioSettings(JSON.parse(raw));
  } catch {
    return normalizeAudioSettings(null);
  }
}

/** @param {AudioSettingsData} settings */
export function saveAudioSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeAudioSettings(settings)));
  } catch {
    /* ignore quota / private mode */
  }
}
