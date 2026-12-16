const STORAGE_KEY = 'damnation-video';

/**
 * Installation video preferences (localStorage). Not part of game saves.
 *
 * @typedef {object} VideoSettingsData
 * @property {boolean} fullscreen
 * @property {boolean} hudWorldMap  Live overhead capture in the HUD compass (Local Map unchanged).
 * @property {number} renderScale  Percent of native resolution: 50, 75, or 100.
 * @property {boolean} autoQuality  Lower the render scale (never above `renderScale`) when the frame rate is low.
 * @property {'off' | 'low' | 'high'} shadows  Shadow quality.
 * @property {number} frameLimit  Frame rate limit: 0 (unlimited), 30, or 60.
 * @property {boolean} antialiasing  Takes effect when the renderer is created (next launch).
 */

export const RENDER_SCALES = Object.freeze([50, 75, 100]);
export const SHADOW_LEVELS = Object.freeze(['off', 'low', 'high']);
export const FRAME_LIMITS = Object.freeze([0, 30, 60]);

/** @type {VideoSettingsData} */
export const DEFAULT_VIDEO_SETTINGS = Object.freeze({
  fullscreen: false,
  hudWorldMap: true,
  renderScale: 100,
  autoQuality: true,
  shadows: 'high',
  frameLimit: 0,
  antialiasing: true,
});

/**
 * @param {Partial<VideoSettingsData> | null | undefined} raw
 * @returns {VideoSettingsData}
 */
export function normalizeVideoSettings(raw) {
  const renderScale = Number(raw?.renderScale);
  const frameLimit = Number(raw?.frameLimit);
  return {
    fullscreen: raw?.fullscreen === true,
    hudWorldMap: raw?.hudWorldMap !== false,
    renderScale: RENDER_SCALES.includes(renderScale) ? renderScale : DEFAULT_VIDEO_SETTINGS.renderScale,
    autoQuality: raw?.autoQuality !== false,
    shadows: SHADOW_LEVELS.includes(raw?.shadows) ? raw.shadows : DEFAULT_VIDEO_SETTINGS.shadows,
    frameLimit: FRAME_LIMITS.includes(frameLimit) ? frameLimit : DEFAULT_VIDEO_SETTINGS.frameLimit,
    antialiasing: raw?.antialiasing !== false,
  };
}

export function loadVideoSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeVideoSettings(null);
    return normalizeVideoSettings(JSON.parse(raw));
  } catch {
    return normalizeVideoSettings(null);
  }
}

/** @param {VideoSettingsData} settings */
export function saveVideoSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeVideoSettings(settings)));
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * @returns {boolean}
 */
export function isDocumentFullscreen() {
  if (typeof document === 'undefined') return false;
  return !!document.fullscreenElement;
}

/**
 * Request or leave fullscreen to match the preference.
 * Browsers may reject enter without a user gesture.
 * @param {boolean} wantFullscreen
 * @returns {Promise<boolean>} true when the document state matches the request
 */
export async function syncFullscreen(wantFullscreen) {
  const want = wantFullscreen === true;
  if (typeof document === 'undefined') return !want;
  const active = isDocumentFullscreen();
  try {
    if (want && !active) {
      const root = document.documentElement;
      if (typeof root.requestFullscreen === 'function') {
        await root.requestFullscreen();
      }
    } else if (!want && active) {
      if (typeof document.exitFullscreen === 'function') {
        await document.exitFullscreen();
      }
    }
  } catch {
    /* gesture required or blocked */
  }
  return isDocumentFullscreen() === want;
}

/**
 * Apply settings to the live game without writing localStorage.
 * Used while an Options session holds a draft.
 * @param {VideoSettingsData} settings
 * @returns {Promise<VideoSettingsData>}
 */
export async function previewVideoSettings(settings) {
  const next = normalizeVideoSettings(settings);
  await syncFullscreen(next.fullscreen);
  emit(next);
  return next;
}

/**
 * Persist and apply video settings.
 * @param {Partial<VideoSettingsData>} patch
 * @returns {Promise<VideoSettingsData>}
 */
export async function applyVideoSettings(patch) {
  const next = normalizeVideoSettings({ ...loadVideoSettings(), ...patch });
  saveVideoSettings(next);
  await syncFullscreen(next.fullscreen);
  emit(next);
  return next;
}

/** @type {Set<(settings: VideoSettingsData) => void>} */
const listeners = new Set();

/**
 * @param {(settings: VideoSettingsData) => void} listener
 */
export function onVideoSettingsChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(settings) {
  for (const listener of listeners) listener(settings);
}

/**
 * Wire Esc / system fullscreen exits back into the saved preference.
 */
export function installFullscreenListener() {
  const onChange = () => {
    const active = isDocumentFullscreen();
    const current = loadVideoSettings();
    if (current.fullscreen === active) {
      emit(current);
      return;
    }
    const next = normalizeVideoSettings({ ...current, fullscreen: active });
    saveVideoSettings(next);
    emit(next);
  };
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}
