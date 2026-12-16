import {
  loadVideoSettings,
  normalizeVideoSettings,
  previewVideoSettings,
  saveVideoSettings,
  syncFullscreen,
} from './VideoSettings.js';

/** @typedef {import('./VideoSettings.js').VideoSettingsData} VideoSettingsData */

/**
 * One entry per Options → Video control. `attr` is the data attribute on each button;
 * `parse` converts the attribute text to a settings value (undefined = ignore).
 * @type {ReadonlyArray<{ key: keyof VideoSettingsData, attr: string, parse: (raw: string) => unknown }>}
 */
const CONTROLS = Object.freeze([
  { key: 'fullscreen', attr: 'data-video-fullscreen', parse: parseBool },
  { key: 'hudWorldMap', attr: 'data-video-hud-world-map', parse: parseBool },
  { key: 'renderScale', attr: 'data-video-render-scale', parse: parseNumber },
  { key: 'autoQuality', attr: 'data-video-auto-quality', parse: parseBool },
  { key: 'shadows', attr: 'data-video-shadows', parse: (raw) => raw },
  { key: 'frameLimit', attr: 'data-video-frame-limit', parse: parseNumber },
  { key: 'antialiasing', attr: 'data-video-antialiasing', parse: parseBool },
]);

/** CSS selector that matches every Video option button. */
export const VIDEO_CONTROL_SELECTOR = CONTROLS.map((control) => `[${control.attr}]`).join(', ');

function parseBool(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return undefined;
}

function parseNumber(raw) {
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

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
  for (const control of CONTROLS) {
    for (const btn of root.querySelectorAll(`[${control.attr}]`)) {
      const want = control.parse(btn.getAttribute(control.attr));
      const on = want === settings[control.key];
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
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
  return CONTROLS.some((control) => draft[control.key] !== committed[control.key]);
}

/**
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
 * @returns {Promise<VideoSettingsData>}
 */
export async function abandonVideoSettings() {
  draft = committed ? { ...committed } : loadVideoSettings();
  await previewVideoSettings(draft);
  syncAllUi();
  return getDraftVideoSettings();
}

/**
 * @param {ParentNode | null | undefined} root
 */
export function bindVideoSettingsUi(root) {
  if (!root) return () => {};
  uiRoots.add(root);
  paintRoot(root, draft || committed || loadVideoSettings());

  /** @type {Array<{ btn: Element, handler: (event: Event) => void }>} */
  const bound = [];
  for (const control of CONTROLS) {
    const handler = (event) => {
      const value = control.parse(event.currentTarget?.getAttribute?.(control.attr));
      if (value === undefined) return;
      void setDraftVideoSettings({ [control.key]: value });
    };
    for (const btn of root.querySelectorAll(`[${control.attr}]`)) {
      btn.addEventListener('click', handler);
      bound.push({ btn, handler });
    }
  }

  return () => {
    uiRoots.delete(root);
    for (const { btn, handler } of bound) btn.removeEventListener('click', handler);
  };
}

export function refreshVideoSettingsUi() {
  syncAllUi();
}
