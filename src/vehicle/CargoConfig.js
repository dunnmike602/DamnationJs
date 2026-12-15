/**
 * Per-truck cargo capacity and load-performance profiles.
 * Empty truck (0 kg) must match the unladen vehicle exactly.
 */

/**
 * @typedef {object} CargoProfile
 * @property {number} maxCapacityKg
 * @property {number} maxSpeedPenalty  Fraction of top speed lost at 100% load (0–1).
 * @property {number} maxFuelMultiplier  Fuel burn scale at 100% load (≥ 1).
 * @property {number} maxAccelPenalty  Drive-force fraction lost at 100% load (0–1).
 * @property {number} maxBrakePenalty  Service-brake fraction lost at 100% load (0–1).
 */

/** @type {Readonly<CargoProfile>} */
export const HELLHOUND_CARGO = Object.freeze({
  maxCapacityKg: 1000,
  /** ~28% slower at full load (still driveable). */
  maxSpeedPenalty: 0.28,
  /** ~40% more fuel at full load. */
  maxFuelMultiplier: 1.4,
  /** ~22% less drive force at full load. */
  maxAccelPenalty: 0.22,
  /** ~12% less service-brake bite at full load (longer stop). */
  maxBrakePenalty: 0.12,
});

/** Default for trucks without a cargo profile (no capacity limit / no penalties). */
export const DEFAULT_CARGO = Object.freeze({
  maxCapacityKg: Infinity,
  maxSpeedPenalty: 0,
  maxFuelMultiplier: 1,
  maxAccelPenalty: 0,
  maxBrakePenalty: 0,
});

/**
 * @param {Partial<CargoProfile> | null | undefined} profile
 * @returns {CargoProfile}
 */
export function normalizeCargoProfile(profile) {
  const base = profile && typeof profile === 'object' ? profile : {};
  const maxCapacityKg = Number(base.maxCapacityKg);
  return {
    maxCapacityKg: Number.isFinite(maxCapacityKg) && maxCapacityKg > 0
      ? maxCapacityKg
      : DEFAULT_CARGO.maxCapacityKg,
    maxSpeedPenalty: clamp01(base.maxSpeedPenalty ?? DEFAULT_CARGO.maxSpeedPenalty),
    maxFuelMultiplier: Math.max(1, Number(base.maxFuelMultiplier) || 1),
    maxAccelPenalty: clamp01(base.maxAccelPenalty ?? DEFAULT_CARGO.maxAccelPenalty),
    maxBrakePenalty: clamp01(base.maxBrakePenalty ?? DEFAULT_CARGO.maxBrakePenalty),
  };
}

/**
 * @param {number} loadKg
 * @param {CargoProfile} profile
 */
export function cargoLoadFraction(loadKg, profile) {
  const cap = profile?.maxCapacityKg;
  if (!Number.isFinite(cap) || !(cap > 0)) return 0;
  return Math.min(1, Math.max(0, (Number(loadKg) || 0) / cap));
}

/**
 * @param {number} loadKg
 * @param {CargoProfile} profile
 */
export function cargoSpeedFactor(loadKg, profile) {
  const t = cargoLoadFraction(loadKg, profile);
  return 1 - (profile.maxSpeedPenalty || 0) * t;
}

/**
 * @param {number} loadKg
 * @param {CargoProfile} profile
 */
export function cargoFuelMultiplier(loadKg, profile) {
  const t = cargoLoadFraction(loadKg, profile);
  const max = profile.maxFuelMultiplier || 1;
  return 1 + (max - 1) * t;
}

/**
 * @param {number} loadKg
 * @param {CargoProfile} profile
 */
export function cargoAccelFactor(loadKg, profile) {
  const t = cargoLoadFraction(loadKg, profile);
  return 1 - (profile.maxAccelPenalty || 0) * t;
}

/**
 * @param {number} loadKg
 * @param {CargoProfile} profile
 */
export function cargoBrakeFactor(loadKg, profile) {
  const t = cargoLoadFraction(loadKg, profile);
  return 1 - (profile.maxBrakePenalty || 0) * t;
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}
