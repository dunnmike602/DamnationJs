import {
  COMPOUND,
  DRIVE_ROAD_X,
  FENCE_DEPTH,
  HANGAR_FRONT,
  LAYOUT_SCALE,
  PARADE_AT,
  PLACEMENTS,
} from './fortSableLayout.js';

/**
 * Fort Sable region = area inside the boundary fence, including the fence itself.
 * COMPOUND is the fence centre-line box after layout scale; half fence thickness
 * is added outward so the region includes the full fence footprint.
 */
const FENCE_OUTER = (FENCE_DEPTH * LAYOUT_SCALE) * 0.5;
const REGION_MIN_X = COMPOUND.minX - FENCE_OUTER;
const REGION_MAX_X = COMPOUND.maxX + FENCE_OUTER;
const REGION_MIN_Z = COMPOUND.minZ - FENCE_OUTER;
const REGION_MAX_Z = COMPOUND.maxZ + FENCE_OUTER;
const REGION_SIZE_X = REGION_MAX_X - REGION_MIN_X;
const REGION_SIZE_Z = REGION_MAX_Z - REGION_MIN_Z;
const REGION_CENTER_X = (REGION_MIN_X + REGION_MAX_X) * 0.5;
const REGION_CENTER_Z = (REGION_MIN_Z + REGION_MAX_Z) * 0.5;

export const REGION = {
  id: 'fort-sable',
  name: 'Fort Sable',
  centerX: REGION_CENTER_X,
  centerZ: REGION_CENTER_Z,
  /** East–west extent in metres (fence-inclusive). */
  sizeX: REGION_SIZE_X,
  /** North–south extent in metres (fence-inclusive). */
  sizeZ: REGION_SIZE_Z,
  minX: REGION_MIN_X,
  maxX: REGION_MAX_X,
  minZ: REGION_MIN_Z,
  maxZ: REGION_MAX_Z,
};

/** Desert blend beyond the region edge (metres). */
export const SKIRT = 100;

const PAD_HALF = Math.min(REGION.sizeX, REGION.sizeZ) * 0.5;

export const PAD = {
  centerX: REGION.centerX,
  centerZ: REGION.centerZ,
  elevation: 4,
  half: PAD_HALF,
  minX: REGION.minX,
  maxX: REGION.maxX,
  minZ: REGION.minZ,
  maxZ: REGION.maxZ,
};

export const ROAD = {
  x: DRIVE_ROAD_X,
  halfWidth: 2.65,
  clearance: 6,
  fromZ: REGION.minZ - SKIRT,
  toZ: PAD.minZ + 16,
  southHeight: 2,
  northHeight: PAD.elevation,
};

/**
 * Truck start: inside the vehicle hangar bay, nose toward the parade (+X).
 * Local truck forward is +Z; yaw +π/2 faces world +X.
 */
export const TRUCK_SPAWN = {
  x: HANGAR_FRONT.x - 7.5,
  z: HANGAR_FRONT.z,
  yaw: Math.PI / 2,
};

/**
 * On-foot start: apron east of the hangar doors, near the hangar switch (south side).
 */
export const PLAYER_SPAWN = {
  x: HANGAR_FRONT.x + 5.5,
  z: HANGAR_FRONT.z - 3.2,
  yaw: -Math.PI / 2,
};

/**
 * Settlement / location fast-travel point and district map-label centre.
 * Same XZ as the “Fort Sable” text on Local / HUD maps (parade ground).
 */
export const LOCATION_SPAWN_POINT = Object.freeze({
  x: PARADE_AT.x,
  z: PARADE_AT.z,
  yaw: 0,
});

/** @deprecated Prefer TRUCK_SPAWN; kept as the campaign truck / save default. */
export const SPAWN = TRUCK_SPAWN;

/**
 * Half-extent for a local map that frames the full region at zoom 1.
 * @param {{ sizeX?: number, sizeZ?: number }} [region]
 */
export function regionLocalHalf(region = REGION) {
  const sx = Number.isFinite(region?.sizeX) ? region.sizeX : REGION.sizeX;
  const sz = Number.isFinite(region?.sizeZ) ? region.sizeZ : REGION.sizeZ;
  return Math.max(sx, sz) * 0.5;
}

export function terrainBounds() {
  return {
    minX: REGION.minX - SKIRT,
    maxX: REGION.maxX + SKIRT,
    minZ: REGION.minZ - SKIRT,
    maxZ: REGION.maxZ + SKIRT,
  };
}

export function onPad(x, z) {
  return Math.abs(x - PAD.centerX) <= PAD.half && Math.abs(z - PAD.centerZ) <= PAD.half;
}

export function onRoad(x, z) {
  return Math.abs(x - ROAD.x) <= ROAD.halfWidth + ROAD.clearance
    && z >= ROAD.fromZ
    && z <= ROAD.toZ;
}

/** True when a world XZ point sits on drive or base-road tarmac (visual ribbons). */
export function onTarmacSurface(x, z) {
  if (onRoad(x, z)) return true;
  for (const record of PLACEMENTS) {
    if (record.type !== 'road') continue;
    const hx = (record.size?.x ?? 0) * 0.5;
    const hz = (record.size?.z ?? 0) * 0.5;
    if (hx < 1e-3 || hz < 1e-3) continue;
    const dx = x - record.position.x;
    const dz = z - record.position.z;
    const yaw = record.rotationY || 0;
    const c = Math.cos(-yaw);
    const s = Math.sin(-yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) <= hx + 0.35 && Math.abs(lz) <= hz + 0.35) return true;
  }
  return false;
}
