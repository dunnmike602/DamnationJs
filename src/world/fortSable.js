import {
  BASE_OFFSET,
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

/** Fort Sable terrain square, 500 m on each side, centred on the world origin. */
export const FORT_SABLE_SQUARE = Object.freeze({
  id: 'fort-sable',
  minX: -TERRAIN_HALF_X,
  maxX: TERRAIN_HALF_X,
  minZ: -TERRAIN_HALF_Z,
  maxZ: TERRAIN_HALF_Z,
  centerX: 0,
  centerZ: 0,
  sizeX: sableTerrain.width,
  sizeZ: sableTerrain.depth,
});

/**
 * Empty desert square due south of Fort Sable.
 * Same 500 m size, sharing the Fort Sable south edge at z = -250.
 */
export const SOUTH_DESERT_SQUARE = Object.freeze({
  id: 'south-desert',
  minX: -TERRAIN_HALF_X,
  maxX: TERRAIN_HALF_X,
  minZ: -TERRAIN_HALF_Z - sableTerrain.depth,
  maxZ: -TERRAIN_HALF_Z,
  centerX: 0,
  centerZ: -TERRAIN_HALF_Z - sableTerrain.depth * 0.5,
  sizeX: sableTerrain.width,
  sizeZ: sableTerrain.depth,
});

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
  start: sableTerrain.mainRoad.start,
  end: sableTerrain.mainRoad.end,
};

function distanceToRoad(x, z, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length2 = dx * dx + dz * dz;
  const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - start.x) * dx + (z - start.z) * dz) / length2)) : 0;
  return Math.hypot(x - (start.x + dx * t), z - (start.z + dz * t));
}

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
  x: PARADE_AT.x * LAYOUT_SCALE + BASE_OFFSET.x,
  z: PARADE_AT.z * LAYOUT_SCALE + BASE_OFFSET.z,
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

/** Authored Fort Sable terrain square. Scatter, roads, and colour maps stay on this square. */
export function fortSableTerrainBounds() {
  return {
    minX: FORT_SABLE_SQUARE.minX,
    maxX: FORT_SABLE_SQUARE.maxX,
    minZ: FORT_SABLE_SQUARE.minZ,
    maxZ: FORT_SABLE_SQUARE.maxZ,
  };
}

/** Playable ground: Fort Sable plus the south desert square. */
export function terrainBounds() {
  return {
    minX: Math.min(FORT_SABLE_SQUARE.minX, SOUTH_DESERT_SQUARE.minX),
    maxX: Math.max(FORT_SABLE_SQUARE.maxX, SOUTH_DESERT_SQUARE.maxX),
    minZ: Math.min(FORT_SABLE_SQUARE.minZ, SOUTH_DESERT_SQUARE.minZ),
    maxZ: Math.max(FORT_SABLE_SQUARE.maxZ, SOUTH_DESERT_SQUARE.maxZ),
  };
}

/**
 * @param {number} x
 * @param {number} z
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} square
 */
export function inSquare(x, z, square) {
  return x >= square.minX && x <= square.maxX && z >= square.minZ && z <= square.maxZ;
}

export function onPad(x, z) {
  return Math.abs(x - PAD.centerX) <= PAD.half && Math.abs(z - PAD.centerZ) <= PAD.half;
}

export function onRoad(x, z) {
  if (distanceToRoad(x, z, ROAD.start, ROAD.end) <= ROAD.halfWidth + ROAD.clearance) return true;
  return sableTerrain.roads.some((road) => {
    for (let i = 1; i < road.points.length; i += 1) {
      if (distanceToRoad(x, z, road.points[i - 1], road.points[i]) <= road.width / 2 + 2) return true;
    }
    return false;
  });
}
