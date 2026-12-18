import {
  COMPOUND,
  FENCE_DEPTH,
  HANGAR_FRONT,
  LAYOUT_SCALE,
  PARADE_AT,
} from './fortSableLayout.js';
import sableTerrain from '../environment/assets/sable_grid.json';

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

const TERRAIN_HALF_X = sableTerrain.width / 2;
const TERRAIN_HALF_Z = sableTerrain.depth / 2;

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
  x: sableTerrain.mainRoad.start.x,
  halfWidth: sableTerrain.mainRoad.width / 2,
  clearance: 6,
  fromZ: sableTerrain.mainRoad.start.z,
  toZ: sableTerrain.mainRoad.end.z,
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
    minX: -TERRAIN_HALF_X,
    maxX: TERRAIN_HALF_X,
    minZ: -TERRAIN_HALF_Z,
    maxZ: TERRAIN_HALF_Z,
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
