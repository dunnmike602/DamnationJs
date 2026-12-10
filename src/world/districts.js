import { PAD, REGION, SPAWN } from './fortSable.js';

export const DISTRICTS = [
  {
    id: REGION.id,
    name: REGION.name,
    minX: REGION.minX,
    maxX: REGION.maxX,
    minZ: REGION.minZ,
    maxZ: REGION.maxZ,
    locations: [
      {
        id: 'fort-sable/pad',
        minX: PAD.minX,
        maxX: PAD.maxX,
        minZ: PAD.minZ,
        maxZ: PAD.maxZ,
      },
      {
        id: 'fort-sable/spawn',
        minX: SPAWN.x - 12,
        maxX: SPAWN.x + 12,
        minZ: SPAWN.z - 12,
        maxZ: SPAWN.z + 12,
      },
    ],
  },
];

export const CONNECTIONS = [
  {
    id: 'sable-south',
    from: REGION.id,
    to: null,
    kind: 'road',
    at: { x: 0, z: REGION.minZ },
  },
];

export function worldBounds(districts = DISTRICTS) {
  const bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
  };
  for (const district of districts) {
    bounds.minX = Math.min(bounds.minX, district.minX);
    bounds.maxX = Math.max(bounds.maxX, district.maxX);
    bounds.minZ = Math.min(bounds.minZ, district.minZ);
    bounds.maxZ = Math.max(bounds.maxZ, district.maxZ);
  }
  return bounds;
}

export function districtById(id) {
  return DISTRICTS.find((district) => district.id === id) ?? null;
}

export function districtAt(x, z) {
  return DISTRICTS.find((district) => (
    x >= district.minX && x < district.maxX && z >= district.minZ && z < district.maxZ
  )) ?? null;
}

export function locationAt(x, z) {
  for (const district of DISTRICTS) {
    for (const location of district.locations) {
      if (x >= location.minX && x < location.maxX && z >= location.minZ && z < location.maxZ) {
        return location;
      }
    }
  }
  return null;
}
