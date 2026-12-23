/**
 * Shared imperial / metric preference for speed and distance.
 * Unit system is a game-save setting (see GameSettings). It is not an installation preference.
 */

const STORAGE_KEY = 'damnation-units-v1';

/** @typedef {'imperial' | 'metric'} UnitSystemId */

export const MPS_PER_MPH = 0.44704;
export const MPS_PER_KMH = 0.2777777777777778;
export const METRES_PER_MILE = 1609.344;
export const METRES_PER_FOOT = 0.3048;
export const LITRES_PER_US_GALLON = 3.785411784;

/** @type {UnitSystemId} */
let current = 'imperial';

/**
 * @param {unknown} value
 * @returns {UnitSystemId}
 */
export function normalizeUnitSystem(value) {
  return value === 'metric' ? 'metric' : 'imperial';
}

export function loadUnitSystem() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return current;
    const parsed = JSON.parse(raw);
    current = normalizeUnitSystem(parsed?.system ?? parsed);
  } catch {
    /* keep default */
  }
  return current;
}

/**
 * @param {UnitSystemId} system
 * @param {{ persist?: boolean }} [opts]  persist:false for save-slot gameplay settings.
 */
export function setUnitSystem(system, opts = {}) {
  current = normalizeUnitSystem(system);
  // Unit system is a game setting; do not write installation storage by default.
  if (opts.persist === true) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ system: current }));
    } catch {
      /* ignore */
    }
  }
  return current;
}

export function getUnitSystem() {
  return current;
}

export function isMetric() {
  return current === 'metric';
}

/** @param {number} mps */
export function mpsToMph(mps) {
  return mps / MPS_PER_MPH;
}

/** @param {number} mps */
export function mpsToKmh(mps) {
  return mps / MPS_PER_KMH;
}

/** Speed in the active system from metres per second. */
export function mpsToDisplaySpeed(mps) {
  return isMetric() ? mpsToKmh(mps) : mpsToMph(mps);
}

export function speedUnitLabel() {
  return isMetric() ? 'km/h' : 'mph';
}

/**
 * @param {number} metres
 * @returns {{ value: number, unit: string, text: string }}
 */
export function formatDistance(metres) {
  const m = Math.abs(Number(metres)) || 0;
  if (isMetric()) {
    if (m >= 1000) {
      const km = m / 1000;
      const value = km >= 10 ? Math.round(km) : Math.round(km * 10) / 10;
      return { value, unit: 'km', text: `${value} km` };
    }
    const value = Math.round(m);
    return { value, unit: 'm', text: `${value} m` };
  }
  if (m >= METRES_PER_MILE) {
    const miles = m / METRES_PER_MILE;
    const value = miles >= 10 ? Math.round(miles) : Math.round(miles * 10) / 10;
    return { value, unit: 'mi', text: `${value} mi` };
  }
  const feet = m / METRES_PER_FOOT;
  const value = Math.round(feet);
  return { value, unit: 'ft', text: `${value} ft` };
}

/**
 * Short range labels (targeting, close distances).
 * @param {number} metres
 */
export function formatRange(metres) {
  const m = Math.abs(Number(metres)) || 0;
  if (isMetric()) {
    return `${Math.round(m)} m`;
  }
  return `${Math.round(m / METRES_PER_FOOT)} ft`;
}

/**
 * Fuel volume from litres.
 * @param {number} litres
 * @returns {{ value: number, unit: string, text: string }}
 */
export function formatFuel(litres) {
  const L = Math.max(0, Number(litres) || 0);
  if (isMetric()) {
    const value = L >= 100 ? Math.round(L) : Math.round(L * 10) / 10;
    return { value, unit: 'L', text: `${value} L` };
  }
  const gal = L / LITRES_PER_US_GALLON;
  const value = gal >= 10 ? Math.round(gal) : Math.round(gal * 10) / 10;
  return { value, unit: 'gal', text: `${value} gal` };
}

export function fuelUnitLabel() {
  return isMetric() ? 'L' : 'gal';
}

/**
 * Odometer display from lifetime miles (stored value).
 * @param {number} miles
 * @returns {{ digits: string, unit: string, label: string }}
 */
export function formatOdometer(miles) {
  const safe = Math.max(0, Number(miles) || 0);
  if (isMetric()) {
    const km = safe * (METRES_PER_MILE / 1000);
    const digits = String(Math.floor(km) % 1000000).padStart(6, '0');
    return { digits, unit: 'km', label: 'Odometer kilometres' };
  }
  const digits = String(Math.floor(safe) % 1000000).padStart(6, '0');
  return { digits, unit: 'mi', label: 'Odometer miles' };
}
