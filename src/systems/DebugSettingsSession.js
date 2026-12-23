import {
  loadDebugSettings,
  normalizeDebugSettings,
  previewDebugSettings,
  saveDebugSettings,
} from './DebugSettings.js';
import { setNavGridDebugVisible } from '../ai/navGridDebug.js';
import { setColliderOutlinesVisible } from '../world/colliderOutline.js';
import { setRegionBordersVisible } from '../world/regionBorders.js';

/** @typedef {import('./DebugSettings.js').DebugSettingsData} DebugSettingsData */

/** @type {DebugSettingsData | null} */
let committed = null;
/** @type {DebugSettingsData | null} */
let draft = null;
/** @type {Set<ParentNode>} */
const uiRoots = new Set();

/**
 * @param {ParentNode} root
 * @param {DebugSettingsData} settings
 */
function paintRoot(root, settings) {
  for (const btn of root.querySelectorAll('[data-debug-perf-stats]')) {
    const want = btn.getAttribute('data-debug-perf-stats') === 'true';
    const on = want === settings.showPerfStats;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const btn of root.querySelectorAll('[data-debug-show-colliders]')) {
    const want = btn.getAttribute('data-debug-show-colliders') === 'true';
    const on = want === settings.showColliders;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const btn of root.querySelectorAll('[data-debug-show-nav-grid]')) {
    const want = btn.getAttribute('data-debug-show-nav-grid') === 'true';
    const on = want === settings.showNavGrid;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const btn of root.querySelectorAll('[data-debug-show-region-borders]')) {
    const want = btn.getAttribute('data-debug-show-region-borders') === 'true';
    const on = want === settings.showRegionBorders;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function syncAllUi() {
  const settings = draft || committed || loadDebugSettings();
  for (const root of uiRoots) paintRoot(root, settings);
}

function applyLive(settings) {
  setColliderOutlinesVisible(settings.showColliders);
  setNavGridDebugVisible(settings.showNavGrid);
  setRegionBordersVisible(settings.showRegionBorders);
  previewDebugSettings(settings);
}

export function beginDebugSettingsSession() {
  committed = loadDebugSettings();
  draft = { ...committed };
  syncAllUi();
  return getDraftDebugSettings();
}

export function endDebugSettingsSession() {
  committed = null;
  draft = null;
}

export function hasDebugSettingsSession() {
  return !!draft && !!committed;
}

export function getDraftDebugSettings() {
  return draft ? { ...draft } : loadDebugSettings();
}

export function isDebugSettingsDirty() {
  if (!draft || !committed) return false;
  return draft.showPerfStats !== committed.showPerfStats
    || draft.showColliders !== committed.showColliders
    || draft.showNavGrid !== committed.showNavGrid
    || draft.showRegionBorders !== committed.showRegionBorders;
}

/**
 * @param {Partial<DebugSettingsData>} patch
 * @returns {DebugSettingsData}
 */
export function setDraftDebugSettings(patch) {
  if (!draft || !committed) beginDebugSettingsSession();
  draft = normalizeDebugSettings({ ...draft, ...patch });
  syncAllUi();
  applyLive(draft);
  return getDraftDebugSettings();
}

export function commitDebugSettings() {
  if (!draft) return loadDebugSettings();
  const next = normalizeDebugSettings(draft);
  saveDebugSettings(next);
  committed = next;
  draft = { ...committed };
  applyLive(next);
  syncAllUi();
  return next;
}

export function abandonDebugSettings() {
  draft = committed ? { ...committed } : loadDebugSettings();
  applyLive(draft);
  syncAllUi();
  return getDraftDebugSettings();
}

/**
 * @param {ParentNode | null | undefined} root
 */
export function bindDebugSettingsUi(root) {
  if (!root) return () => {};
  uiRoots.add(root);
  paintRoot(root, draft || committed || loadDebugSettings());

  const onPerf = (event) => {
    const raw = event.currentTarget?.getAttribute?.('data-debug-perf-stats');
    if (raw !== 'true' && raw !== 'false') return;
    setDraftDebugSettings({ showPerfStats: raw === 'true' });
  };
  const onColliders = (event) => {
    const raw = event.currentTarget?.getAttribute?.('data-debug-show-colliders');
    if (raw !== 'true' && raw !== 'false') return;
    setDraftDebugSettings({ showColliders: raw === 'true' });
  };
  const onNavGrid = (event) => {
    const raw = event.currentTarget?.getAttribute?.('data-debug-show-nav-grid');
    if (raw !== 'true' && raw !== 'false') return;
    setDraftDebugSettings({ showNavGrid: raw === 'true' });
  };
  const onRegionBorders = (event) => {
    const raw = event.currentTarget?.getAttribute?.('data-debug-show-region-borders');
    if (raw !== 'true' && raw !== 'false') return;
    setDraftDebugSettings({ showRegionBorders: raw === 'true' });
  };

  const perfButtons = [...root.querySelectorAll('[data-debug-perf-stats]')];
  for (const btn of perfButtons) btn.addEventListener('click', onPerf);
  const colliderButtons = [...root.querySelectorAll('[data-debug-show-colliders]')];
  for (const btn of colliderButtons) btn.addEventListener('click', onColliders);
  const navGridButtons = [...root.querySelectorAll('[data-debug-show-nav-grid]')];
  for (const btn of navGridButtons) btn.addEventListener('click', onNavGrid);
  const regionBorderButtons = [...root.querySelectorAll('[data-debug-show-region-borders]')];
  for (const btn of regionBorderButtons) btn.addEventListener('click', onRegionBorders);

  return () => {
    uiRoots.delete(root);
    for (const btn of perfButtons) btn.removeEventListener('click', onPerf);
    for (const btn of colliderButtons) btn.removeEventListener('click', onColliders);
    for (const btn of navGridButtons) btn.removeEventListener('click', onNavGrid);
    for (const btn of regionBorderButtons) btn.removeEventListener('click', onRegionBorders);
  };
}

export function refreshDebugSettingsUi() {
  syncAllUi();
}
