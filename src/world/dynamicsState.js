import { HANGARS } from './fortSableLayout.js';

/**
 * Save-game data for the moving parts of the world that WorldState does not hold itself:
 * hangar doors, range targets and score, moved world objects, weapon ammo, and the
 * live motion of the truck. Every normalizer accepts untrusted data (a save file)
 * and returns a clean value, or null when the data is not usable.
 *
 * @typedef {object} DynamicsData
 * @property {Record<string, NonNullable<ReturnType<typeof normalizeHangarDoors>>> | null} hangarDoors
 * @property {number[][] | null} dummies  Rows of [down, angle, swinging, axisX, axisZ].
 * @property {{ shots: number, hits: number, elapsed: number, running: boolean, delay: number } | null} range
 * @property {Array<[string, number, number, number, number, number, number, number, number]> | null} movables
 *   Rows of [id, px, py, pz, qx, qy, qz, qw, flags]. Flags: 1 = knocked, 2 = fallen.
 * @property {{ truck: Loadout | null, player: Loadout | null } | null} loadouts
 * @property {TruckDynamics | null} truck
 * @property {{ running: boolean } | null} player
 *
 * @typedef {{ selected: number, ammo: number[] }} Loadout
 * @typedef {object} TruckDynamics
 * @property {number[] | null} lin
 * @property {number[] | null} ang
 * @property {number | null} cruise
 * @property {{ yaw: number, pitch: number } | null} gun
 * @property {{ on: boolean, spin: boolean, spinSign: number, yaw: number, pitch: number } | null} light
 * @property {{ viewId: number, zoom: number, preference: boolean } | null} cabin
 */

/** Largest number of moved world objects that one save holds. */
export const MAX_SAVED_MOVABLES = 20000;
const MAX_DUMMIES = 256;
const MAX_WEAPONS = 32;

const MOVABLE_ID = /^-?\d+:-?\d+:-?\d+$/;

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function vector(value, length) {
  if (!Array.isArray(value) || value.length !== length) return null;
  return value.every(finite) ? value.slice() : null;
}

/** @param {unknown} value */
export function normalizeHangarDoors(value) {
  if (!value || typeof value !== 'object') return null;
  const door = /** @type {Record<string, unknown>} */ (value);
  if (!finite(door.t)) return null;
  const t = Math.min(1, Math.max(0, door.t));
  const to = finite(door.to) ? (door.to >= 0.5 ? 1 : 0) : null;
  const from = finite(door.from) ? Math.min(1, Math.max(0, door.from)) : null;
  return {
    t,
    state: door.state === 'open' ? 'open' : 'closed',
    from: to == null ? null : (from ?? t),
    to,
    age: finite(door.age) ? Math.max(0, door.age) : 0,
  };
}

/** Migrate single-hangar saves and keep only known bay IDs in newer saves. */
function normalizeHangarDoorSet(value) {
  const legacy = normalizeHangarDoors(value);
  if (legacy) return { hangar: legacy };
  if (!value || typeof value !== 'object') return null;
  const bays = {};
  for (const { id } of HANGARS) {
    const pose = normalizeHangarDoors(value[id]);
    if (pose) bays[id] = pose;
  }
  return Object.keys(bays).length ? bays : null;
}

/** @param {unknown} value */
export function normalizeDummies(value) {
  if (!Array.isArray(value)) return null;
  const rows = [];
  for (const row of value.slice(0, MAX_DUMMIES)) {
    const clean = vector(row, 5);
    if (!clean) return null;
    rows.push([clean[0] ? 1 : 0, Math.max(0, clean[1]), clean[2] ? 1 : 0, clean[3], clean[4]]);
  }
  return rows;
}

/** @param {unknown} value */
export function normalizeRange(value) {
  if (!value || typeof value !== 'object') return null;
  const range = /** @type {Record<string, unknown>} */ (value);
  return {
    shots: finite(range.shots) ? Math.max(0, Math.floor(range.shots)) : 0,
    hits: finite(range.hits) ? Math.max(0, Math.floor(range.hits)) : 0,
    elapsed: finite(range.elapsed) ? Math.max(0, range.elapsed) : 0,
    running: range.running === true,
    delay: finite(range.delay) ? Math.max(0, range.delay) : 0,
  };
}

/** @param {unknown} value */
export function normalizeMovables(value) {
  if (!Array.isArray(value)) return null;
  const rows = [];
  for (const row of value.slice(0, MAX_SAVED_MOVABLES)) {
    if (!Array.isArray(row) || row.length !== 9) continue;
    const [id, ...rest] = row;
    if (typeof id !== 'string' || !MOVABLE_ID.test(id)) continue;
    if (!rest.every(finite)) continue;
    const [px, py, pz, qx, qy, qz, qw, flags] = rest;
    const length = Math.hypot(qx, qy, qz, qw);
    if (length < 1e-6) continue;
    rows.push([id, px, py, pz, qx / length, qy / length, qz / length, qw / length, flags & 3]);
  }
  return rows;
}

/** @param {unknown} value */
export function normalizeLoadout(value) {
  if (!value || typeof value !== 'object') return null;
  const loadout = /** @type {Record<string, unknown>} */ (value);
  if (!Array.isArray(loadout.ammo)) return null;
  const ammo = loadout.ammo.slice(0, MAX_WEAPONS).map((n) => (finite(n) ? Math.max(0, Math.floor(n)) : 0));
  const selected = finite(loadout.selected) ? Math.max(0, Math.floor(loadout.selected)) : 0;
  return { selected: Math.min(selected, Math.max(0, ammo.length - 1)), ammo };
}

/** @param {unknown} value */
export function normalizeLoadouts(value) {
  if (!value || typeof value !== 'object') return null;
  const loadouts = /** @type {Record<string, unknown>} */ (value);
  return {
    truck: normalizeLoadout(loadouts.truck),
    player: normalizeLoadout(loadouts.player),
  };
}

/** @param {unknown} value */
export function normalizeTruckDynamics(value) {
  if (!value || typeof value !== 'object') return null;
  const truck = /** @type {Record<string, any>} */ (value);
  const gun = truck.gun && finite(truck.gun.yaw) && finite(truck.gun.pitch)
    ? { yaw: truck.gun.yaw, pitch: truck.gun.pitch }
    : null;
  const light = truck.light && finite(truck.light.yaw) && finite(truck.light.pitch)
    ? {
      on: truck.light.on === true,
      spin: truck.light.spin === true,
      spinSign: truck.light.spinSign === 1 ? 1 : -1,
      yaw: truck.light.yaw,
      pitch: truck.light.pitch,
    }
    : null;
  const cabin = truck.cabin && finite(truck.cabin.viewId) && finite(truck.cabin.zoom)
    ? {
      viewId: Math.floor(truck.cabin.viewId),
      zoom: truck.cabin.zoom,
      preference: truck.cabin.preference === true,
    }
    : null;
  return {
    lin: vector(truck.lin, 3),
    ang: vector(truck.ang, 3),
    cruise: finite(truck.cruise) ? truck.cruise : null,
    gun,
    light,
    cabin,
  };
}

/**
 * @param {unknown} value
 * @returns {DynamicsData | null}
 */
export function normalizeDynamics(value) {
  if (!value || typeof value !== 'object') return null;
  const data = /** @type {Record<string, any>} */ (value);
  return {
    hangarDoors: normalizeHangarDoorSet(data.hangarDoors),
    dummies: normalizeDummies(data.dummies),
    range: normalizeRange(data.range),
    movables: normalizeMovables(data.movables),
    loadouts: normalizeLoadouts(data.loadouts),
    truck: normalizeTruckDynamics(data.truck),
    player: data.player && typeof data.player === 'object'
      ? { running: data.player.running === true }
      : null,
  };
}
