import { DRIVE_ROAD_X } from './fortSableLayout.js';

export const REGION = {
  id: 'fort-sable',
  name: 'Fort Sable',
  minX: -400,
  maxX: 400,
  minZ: -400,
  maxZ: 400,
};

export const SKIRT = 160;

export const PAD = {
  centerX: 0,
  centerZ: 0,
  elevation: 4,
  half: 200,
  minX: -200,
  maxX: 200,
  minZ: -200,
  maxZ: 200,
};

export const ROAD = {
  x: DRIVE_ROAD_X,
  halfWidth: 2.65,
  clearance: 6,
  fromZ: -400 - SKIRT,
  toZ: -200 + 16,
  southHeight: 2,
  northHeight: PAD.elevation,
};

// North of the firing-range berm, facing the targets (−Z).
export const SPAWN = {
  x: 23.9,
  z: -34,
  yaw: Math.PI,
};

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
