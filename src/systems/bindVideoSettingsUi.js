import {
  applyVideoSettings,
  loadVideoSettings,
  onVideoSettingsChange,
} from './VideoSettings.js';

/** @typedef {import('./VideoSettings.js').VideoSettingsData} VideoSettingsData */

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
}

function syncAllUi(settings = loadVideoSettings()) {
  for (const root of uiRoots) paintRoot(root, settings);
}

/**
 * Wire Video options controls (installation prefs; apply immediately).
 * @param {ParentNode | null | undefined} root
 */
export function bindVideoSettingsUi(root) {
  if (!root) return () => {};
  uiRoots.add(root);
  paintRoot(root, loadVideoSettings());

  const onFullscreen = async (event) => {
    const btn = event.currentTarget;
    const raw = btn?.getAttribute?.('data-video-fullscreen');
    if (raw !== 'true' && raw !== 'false') return;
    const next = await applyVideoSettings({ fullscreen: raw === 'true' });
    syncAllUi(next);
  };

  const onPerfStats = async (event) => {
    const btn = event.currentTarget;
    const raw = btn?.getAttribute?.('data-video-perf-stats');
    if (raw !== 'true' && raw !== 'false') return;
    const next = await applyVideoSettings({ showPerfStats: raw === 'true' });
    syncAllUi(next);
  };

  const fullscreenButtons = [...root.querySelectorAll('[data-video-fullscreen]')];
  for (const btn of fullscreenButtons) btn.addEventListener('click', onFullscreen);

  const perfButtons = [...root.querySelectorAll('[data-video-perf-stats]')];
  for (const btn of perfButtons) btn.addEventListener('click', onPerfStats);

  const unsub = onVideoSettingsChange((settings) => syncAllUi(settings));

  return () => {
    uiRoots.delete(root);
    for (const btn of fullscreenButtons) btn.removeEventListener('click', onFullscreen);
    for (const btn of perfButtons) btn.removeEventListener('click', onPerfStats);
    unsub();
  };
}

export function refreshVideoSettingsUi() {
  syncAllUi();
}
