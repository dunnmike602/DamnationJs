import { HELLHOUND_FUEL_CAPACITY_L, HELLHOUND_START_FUEL_L } from './Fuel.js';
import { normalizeUnitSystem, setUnitSystem } from './UnitSystem.js';

/**
 * Campaign / save-slot gameplay settings (Gameplay options screen).
 * Installation prefs (Audio, Controls, Video, mute, nav HUD) stay out of saves.
 *
 * @typedef {object} GameSettingsData
 * @property {'imperial' | 'metric'} unitSystem
 * @property {number} startFuelLitres  Starting tank fill for a new game (0–capacity).
 * @property {'full' | 'small'} dashSize  Vehicle dashboard size: full, or 60 percent.
 */

/** @type {GameSettingsData} */
export const DEFAULT_GAME_SETTINGS = Object.freeze({
  unitSystem: 'imperial',
  startFuelLitres: HELLHOUND_START_FUEL_L,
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
