import { normalizeUnitSystem, setUnitSystem } from './UnitSystem.js';

/**
 * Campaign / save-slot gameplay settings (Gameplay options screen).
 * Installation prefs (Audio, Controls, Video, mute, nav HUD) stay out of saves.
 *
 * @typedef {object} GameSettingsData
 * @property {'imperial' | 'metric'} unitSystem
 * @property {'full' | 'small'} dashSize  Vehicle dashboard size: full, or 60 percent.
 */

/** @type {GameSettingsData} */
export const DEFAULT_GAME_SETTINGS = Object.freeze({
  unitSystem: 'imperial',
  dashSize: 'full',
});

/**
 * @param {unknown} value
 * @returns {'full' | 'small'}
 */
export function normalizeDashSize(value) {
  return value === 'small' ? 'small' : 'full';
}

/**
 * @param {Partial<GameSettingsData> | null | undefined} raw
 * @returns {GameSettingsData}
 */
export function normalizeGameSettings(raw) {
  return {
    unitSystem: normalizeUnitSystem(raw?.unitSystem ?? DEFAULT_GAME_SETTINGS.unitSystem),
    dashSize: normalizeDashSize(raw?.dashSize),
  };
}

/**
 * Apply gameplay settings to live systems for this session.
 * @param {GameSettingsData} settings
 */
export function applyGameSettings(settings) {
  const next = normalizeGameSettings(settings);
  setUnitSystem(next.unitSystem, { persist: false });
  return next;
}
