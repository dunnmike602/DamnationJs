import { HELLHOUND_FUEL_CAPACITY_L, HELLHOUND_START_FUEL_L } from './Fuel.js';
import { normalizeUnitSystem, setUnitSystem } from './UnitSystem.js';

/**
 * Campaign / save-slot gameplay settings (Gameplay options screen).
 * Installation prefs (Audio, Controls, Video, mute, nav HUD) stay out of saves.
 *
 * @typedef {object} GameSettingsData
 * @property {'imperial' | 'metric'} unitSystem
 * @property {number} startFuelLitres  Starting tank fill for a new game (0–capacity).
 */

/** @type {GameSettingsData} */
export const DEFAULT_GAME_SETTINGS = Object.freeze({
  unitSystem: 'imperial',
  startFuelLitres: HELLHOUND_START_FUEL_L,
});

/**
 * @param {unknown} value
 * @returns {number}
 */
export function normalizeStartFuelLitres(value) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : DEFAULT_GAME_SETTINGS.startFuelLitres;
  return Math.min(HELLHOUND_FUEL_CAPACITY_L, Math.max(0, Math.round(n)));
}

/**
 * @param {Partial<GameSettingsData> | null | undefined} raw
 * @returns {GameSettingsData}
 */
export function normalizeGameSettings(raw) {
  return {
    unitSystem: normalizeUnitSystem(raw?.unitSystem ?? DEFAULT_GAME_SETTINGS.unitSystem),
    startFuelLitres: normalizeStartFuelLitres(
      raw?.startFuelLitres ?? DEFAULT_GAME_SETTINGS.startFuelLitres,
    ),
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
