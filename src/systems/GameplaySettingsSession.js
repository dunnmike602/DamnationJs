import {
  DEFAULT_GAME_SETTINGS,
  normalizeGameSettings,
} from './GameSettings.js';

/** @typedef {import('./GameSettings.js').GameSettingsData} GameSettingsData */

/** @type {GameSettingsData | null} */
let committed = null;
/** @type {GameSettingsData | null} */
let draft = null;
/** @type {Set<ParentNode>} */
const uiRoots = new Set();
/** @type {((settings: GameSettingsData) => void) | null} */
let applyHandler = null;

/**
 * Called on commit so Game can write WorldState and refresh HUD.
 * @param {(settings: GameSettingsData) => void} handler
 */
export function setGameplaySettingsApplyHandler(handler) {
  applyHandler = typeof handler === 'function' ? handler : null;
}

/**
 * @param {ParentNode} root
 * @param {GameSettingsData} settings
 */
function paintRoot(root, settings) {
  for (const btn of root.querySelectorAll('[data-unit-system]')) {
    const id = btn.getAttribute('data-unit-system');
    btn.classList.toggle('is-active', id === settings.unitSystem);
    btn.setAttribute('aria-pressed', id === settings.unitSystem ? 'true' : 'false');
  }
  const fuelInput = root.querySelector('[data-start-fuel]');
  if (fuelInput && 'value' in fuelInput) {
    fuelInput.value = String(settings.startFuelLitres);
  }
  const fuelValue = root.querySelector('[data-start-fuel-value]');
  if (fuelValue) {
    fuelValue.textContent = formatStartFuelLabel(settings);
  }
}

/**
 * @param {GameSettingsData} settings
 */
function formatStartFuelLabel(settings) {
  const L = settings.startFuelLitres;
  if (settings.unitSystem === 'metric') {
    return `${L} L`;
  }
  const gal = L / 3.785411784;
  const value = gal >= 10 ? Math.round(gal) : Math.round(gal * 10) / 10;
  return `${value} gal`;
}

function syncAllUi() {
  const settings = draft || committed || DEFAULT_GAME_SETTINGS;
  for (const root of uiRoots) paintRoot(root, settings);
}

/**
 * @param {Partial<GameSettingsData> | null | undefined} [current]
 */
export function beginGameplaySettingsSession(current) {
  committed = normalizeGameSettings(current ?? DEFAULT_GAME_SETTINGS);
  draft = { ...committed };
  syncAllUi();
  return getDraftGameplaySettings();
}

export function endGameplaySettingsSession() {
  committed = null;
  draft = null;
}

export function hasGameplaySettingsSession() {
  return !!draft && !!committed;
}

export function getDraftGameplaySettings() {
  return draft ? { ...draft } : normalizeGameSettings(committed);
}

export function isGameplaySettingsDirty() {
  if (!draft || !committed) return false;
  return draft.unitSystem !== committed.unitSystem
    || draft.startFuelLitres !== committed.startFuelLitres;
}

/**
 * @param {Partial<GameSettingsData>} patch
 */
export function setDraftGameplaySettings(patch) {
  if (!draft || !committed) beginGameplaySettingsSession(draft || committed);
  draft = normalizeGameSettings({ ...draft, ...patch });
  syncAllUi();
  return getDraftGameplaySettings();
}

export function commitGameplaySettings() {
  if (!draft) return normalizeGameSettings(committed);
  const next = normalizeGameSettings(draft);
  committed = next;
  draft = { ...committed };
  applyHandler?.(next);
  syncAllUi();
  return next;
}

export function abandonGameplaySettings() {
  draft = committed ? { ...committed } : { ...DEFAULT_GAME_SETTINGS };
  syncAllUi();
  return getDraftGameplaySettings();
}

/**
 * @param {ParentNode | null | undefined} root
 */
export function bindGameplaySettingsUi(root) {
  if (!root) return () => {};
  uiRoots.add(root);
  paintRoot(root, draft || committed || DEFAULT_GAME_SETTINGS);

  const onUnit = (event) => {
    const btn = event.currentTarget;
    const system = btn?.getAttribute?.('data-unit-system');
    if (system !== 'imperial' && system !== 'metric') return;
    setDraftGameplaySettings({ unitSystem: system });
  };
  const unitButtons = [...root.querySelectorAll('[data-unit-system]')];
  for (const btn of unitButtons) btn.addEventListener('click', onUnit);

  const fuelInput = root.querySelector('[data-start-fuel]');
  const onFuel = (event) => {
    const value = Number(event.currentTarget?.value);
    if (!Number.isFinite(value)) return;
    setDraftGameplaySettings({ startFuelLitres: value });
  };
  fuelInput?.addEventListener('input', onFuel);

  return () => {
    uiRoots.delete(root);
    for (const btn of unitButtons) btn.removeEventListener('click', onUnit);
    fuelInput?.removeEventListener('input', onFuel);
  };
}
