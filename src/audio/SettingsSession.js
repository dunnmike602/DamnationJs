import { audioMixer } from './AudioMixer.js';
import { normalizeAudioSettings } from './AudioSettings.js';

/** @typedef {import('./AudioSettings.js').AudioSettingsData} AudioSettingsData */

/** @type {AudioSettingsData | null} */
let committed = null;
/** @type {AudioSettingsData | null} */
let draft = null;
/** @type {Set<ParentNode>} */
const uiRoots = new Set();

const BUS_KEYS = /** @type {const} */ (['master', 'music', 'effects', 'voice']);

/**
 * @param {AudioSettingsData} settings
 * @param {ParentNode} root
 */
function paintRoot(root, settings) {
  for (const input of root.querySelectorAll('input[data-audio-bus]')) {
    const bus = input.dataset.audioBus;
    if (!bus || !(bus in settings)) continue;
    const value = Math.round(settings[bus] * 100);
    input.value = String(value);
    const readout = input.parentElement?.querySelector?.('[data-audio-value]');
    if (readout) readout.textContent = String(value);
  }
  const mute = root.querySelector('[data-audio-mute]');
  if (mute) {
    mute.setAttribute('aria-pressed', String(settings.muted));
    mute.querySelector('[data-audio-state]').textContent = settings.muted ? 'On' : 'Off';
  }
}

function syncAllUi() {
  const settings = draft || audioMixer.settings;
  for (const root of uiRoots) paintRoot(root, settings);
}

/** Start a settings visit from the live mixer values. */
export function beginSettingsSession() {
  committed = { ...audioMixer.settings };
  draft = { ...committed };
  syncAllUi();
}

export function endSettingsSession() {
  committed = null;
  draft = null;
}

export function hasSettingsSession() {
  return !!draft && !!committed;
}

export function isSettingsDirty() {
  if (!draft || !committed) return false;
  return draft.muted !== committed.muted || BUS_KEYS.some((key) => draft[key] !== committed[key]);
}

/**
 * @param {string} bus
 * @param {number} value 0–1
 */
export function setDraftBus(bus, value) {
  if (!draft || !committed) beginSettingsSession();
  const patch = { [bus]: value };
  draft = normalizeAudioSettings({ ...draft, ...patch });
  syncAllUi();
}

/** Write draft to the mixer and disk. */
export function commitSettings() {
  if (!draft) return audioMixer.settings;
  // An unchanged mute control must not overwrite a later mute shortcut.
  audioMixer.setSettings({
    master: draft.master,
    music: draft.music,
    effects: draft.effects,
    voice: draft.voice,
    ...(draft.muted !== committed?.muted ? { muted: draft.muted } : {}),
  });
  committed = { ...audioMixer.settings };
  draft = { ...committed };
  syncAllUi();
  return audioMixer.settings;
}

/** Restore draft from the last committed values. Does not change the mixer. */
export function abandonSettings() {
  draft = committed ? { ...committed } : { ...audioMixer.settings };
  syncAllUi();
}

/**
 * Wire audio controls to the draft only (no live mixer changes).
 * @param {ParentNode | null | undefined} root
 */
export function bindAudioSettingsUi(root) {
  if (!root) return () => {};
  uiRoots.add(root);
  paintRoot(root, draft || audioMixer.settings);

  const onInput = (event) => {
    const input = event.currentTarget;
    const bus = input?.dataset?.audioBus;
    if (!bus) return;
    const value = Number(input.value);
    if (!Number.isFinite(value)) return;
    setDraftBus(bus, value / 100);
  };

  const inputs = [...root.querySelectorAll('input[data-audio-bus]')];
  for (const input of inputs) input.addEventListener('input', onInput);
  const mute = root.querySelector('[data-audio-mute]');
  const toggleMute = () => {
    if (!draft || !committed) beginSettingsSession();
    draft = { ...draft, muted: !draft.muted };
    syncAllUi();
  };
  mute?.addEventListener('click', toggleMute);

  return () => {
    uiRoots.delete(root);
    for (const input of inputs) input.removeEventListener('input', onInput);
    mute?.removeEventListener('click', toggleMute);
  };
}
