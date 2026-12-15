import {
  loadVideoSettings,
  normalizeVideoSettings,
  previewVideoSettings,
  saveVideoSettings,
  syncFullscreen,
} from './VideoSettings.js';

/** @typedef {import('./VideoSettings.js').VideoSettingsData} VideoSettingsData */

/** @type {VideoSettingsData | null} */
let committed = null;
/** @type {VideoSettingsData | null} */
let draft = null;
/** @type {Set<ParentNode>} */
const uiRoots = new Set();

/**
 * @param {ParentNode} root
 * @param {VideoSettingsData} settings
 */
function paintRoot(root, settings) {
  for (const btn of root.querySelectorAll('[data-video-fullscreen]')) {
    const want = btn.getAttribute('data-video-fullscreen') === 'true';
    const on = want === settings.fullscreen;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const btn of root.querySelectorAll('[data-video-perf-stats]')) {
    const want = btn.getAttribute('data-video-perf-stats') === 'true';
    const on = want === settings.showPerfStats;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const btn of root.querySelectorAll('[data-video-hud-world-map]')) {
    const want = btn.getAttribute('data-video-hud-world-map') === 'true';
    const on = want === settings.hudWorldMap;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function syncAllUi() {
  const settings = draft || committed || loadVideoSettings();
  for (const root of uiRoots) paintRoot(root, settings);
}

export function beginVideoSettingsSession() {
  committed = loadVideoSettings();
  draft = { ...committed };
  syncAllUi();
  return getDraftVideoSettings();
}

export function endVideoSettingsSession() {
  committed = null;
  draft = null;
}

export function hasVideoSettingsSession() {
  return !!draft && !!committed;
}

export function getDraftVideoSettings() {
  return draft ? { ...draft } : loadVideoSettings();
}

export function isVideoSettingsDirty() {
  if (!draft || !committed) return false;
  return draft.fullscreen !== committed.fullscreen
    || draft.showPerfStats !== committed.showPerfStats
    || draft.hudWorldMap !== committed.hudWorldMap;
}

/**
 * Update the draft and preview live (not persisted until commit).
 * @param {Partial<VideoSettingsData>} patch
 * @returns {Promise<VideoSettingsData>}
 */
export async function setDraftVideoSettings(patch) {
  if (!draft || !committed) beginVideoSettingsSession();
  draft = normalizeVideoSettings({ ...draft, ...patch });
  syncAllUi();
  await previewVideoSettings(draft);
  return getDraftVideoSettings();
}

/**
 * Persist draft and keep the live preview.
 * @returns {Promise<VideoSettingsData>}
 */
export async function commitVideoSettings() {
  if (!draft) return loadVideoSettings();
  const next = normalizeVideoSettings(draft);
  saveVideoSettings(next);
  await syncFullscreen(next.fullscreen);
  committed = next;
  draft = { ...committed };
  await previewVideoSettings(next);
  syncAllUi();
  return next;
}

/**
 * Restore the previous settings and undo the live preview.
 * @returns {Promise<VideoSettingsData>}
 */
export async function abandonVideoSettings() {
  draft = committed ? { ...committed } : loadVideoSettings();
  await previewVideoSettings(draft);
  syncAllUi();
  return getDraftVideoSettings();
}

/**
 * Wire Video options controls to the draft session.
 * @param {ParentNode | null | undefined} root
 */
export function bindVideoSettingsUi(root) {
  if (!root) return () => {};
  uiRoots.add(root);
  paintRoot(root, draft || committed || loadVideoSettings());

  const onFullscreen = (event) => {
    const btn = event.currentTarget;
    const raw = btn?.getAttribute?.('data-video-fullscreen');
    if (raw !== 'true' && raw !== 'false') return;
    void setDraftVideoSettings({ fullscreen: raw === 'true' });
  };

  const onPerfStats = (event) => {
    const btn = event.currentTarget;
    const raw = btn?.getAttribute?.('data-video-perf-stats');
    if (raw !== 'true' && raw !== 'false') return;
    void setDraftVideoSettings({ showPerfStats: raw === 'true' });
  };

  const onHudWorldMap = (event) => {
    const btn = event.currentTarget;
    const raw = btn?.getAttribute?.('data-video-hud-world-map');
    if (raw !== 'true' && raw !== 'false') return;
    void setDraftVideoSettings({ hudWorldMap: raw === 'true' });
  };

  const fullscreenButtons = [...root.querySelectorAll('[data-video-fullscreen]')];
  for (const btn of fullscreenButtons) btn.addEventListener('click', onFullscreen);

  const perfButtons = [...root.querySelectorAll('[data-video-perf-stats]')];
  for (const btn of perfButtons) btn.addEventListener('click', onPerfStats);

  const hudMapButtons = [...root.querySelectorAll('[data-video-hud-world-map]')];
  for (const btn of hudMapButtons) btn.addEventListener('click', onHudWorldMap);

  return () => {
    uiRoots.delete(root);
    for (const btn of fullscreenButtons) btn.removeEventListener('click', onFullscreen);
    for (const btn of perfButtons) btn.removeEventListener('click', onPerfStats);
    for (const btn of hudMapButtons) btn.removeEventListener('click', onHudWorldMap);
  };
}

export function refreshVideoSettingsUi() {
  syncAllUi();
}
