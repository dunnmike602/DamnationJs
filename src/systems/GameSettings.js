import { normalizeUnitSystem, setUnitSystem } from './UnitSystem.js';

/**
 * Campaign / save-slot gameplay settings (Gameplay options screen).
 * Installation prefs (Audio, Controls, Video, mute, nav HUD) stay out of saves.
 *
 * @typedef {object} GameSettingsData
 * @property {'imperial' | 'metric'} unitSystem
 */

/** @type {GameSettingsData} */
export const DEFAULT_GAME_SETTINGS = Object.freeze({
  unitSystem: 'imperial',
});

/**
 * @param {Partial<GameSettingsData> | null | undefined} raw
 * @returns {GameSettingsData}
 */
export function normalizeGameSettings(raw) {
  return {
    unitSystem: normalizeUnitSystem(raw?.unitSystem ?? DEFAULT_GAME_SETTINGS.unitSystem),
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
