import {
  LOCATION_SPAWN_POINT,
  PAD,
  REGION,
  SOUTH_DESERT_SQUARE,
  TRUCK_SPAWN,
} from './fortSable.js';
import { RANGE_AREA } from './fortSableRange.js';

/** South square. The ground keeps its desert texture and shows no area name. */
export const SABLE_TRAINING_AREA = Object.freeze({
  id: 'sable-training-area',
  name: '',
  centerX: SOUTH_DESERT_SQUARE.centerX,
  centerZ: SOUTH_DESERT_SQUARE.centerZ,
  sizeX: SOUTH_DESERT_SQUARE.sizeX,
  sizeZ: SOUTH_DESERT_SQUARE.sizeZ,
  minX: SOUTH_DESERT_SQUARE.minX,
  maxX: SOUTH_DESERT_SQUARE.maxX,
  minZ: SOUTH_DESERT_SQUARE.minZ,
  maxZ: SOUTH_DESERT_SQUARE.maxZ,
});

/**
 * Named regions (world / campaign districts).
 *
 * 1. Presence bounds — HUD clock title while inside a named area (e.g. Fort Sable).
 * 2. hud.enterMotion — how that title appears on enter.
 * 3. mapLabel — static centre text on Local map + HUD minimap only
 *    (XZ = LOCATION_SPAWN_POINT).
 *
 * Sub-areas (hangar, firing range, HQ, …) are NOT districts. They are
 * discoverable places: HUD flash on approach, Local map tooltips only — never
 * static map labels.
 */
export const DISTRICTS = [
  {
    id: REGION.id,
    name: REGION.name,
    centerX: REGION.centerX,
    centerZ: REGION.centerZ,
    sizeX: REGION.sizeX,
    sizeZ: REGION.sizeZ,
    minX: REGION.minX,
    maxX: REGION.maxX,
    minZ: REGION.minZ,
    maxZ: REGION.maxZ,
    hud: {
      /** Enter Fort Sable: title under clock + rising notice. Leave: clear title. */
      enterMotion: 'scroll-up',
    },
    mapLabel: {
      text: REGION.name,
      x: LOCATION_SPAWN_POINT.x,
      z: LOCATION_SPAWN_POINT.z,
    },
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
        minX: TRUCK_SPAWN.x - 12,
        maxX: TRUCK_SPAWN.x + 12,
        minZ: TRUCK_SPAWN.z - 12,
        maxZ: TRUCK_SPAWN.z + 12,
      },
      {
        id: RANGE_AREA.id,
        minX: RANGE_AREA.minX,
        maxX: RANGE_AREA.maxX,
        minZ: RANGE_AREA.minZ,
        maxZ: RANGE_AREA.maxZ,
      },
    ],
  },
  {
    id: SABLE_TRAINING_AREA.id,
    name: SABLE_TRAINING_AREA.name,
    centerX: SABLE_TRAINING_AREA.centerX,
    centerZ: SABLE_TRAINING_AREA.centerZ,
    sizeX: SABLE_TRAINING_AREA.sizeX,
    sizeZ: SABLE_TRAINING_AREA.sizeZ,
    minX: SABLE_TRAINING_AREA.minX,
    maxX: SABLE_TRAINING_AREA.maxX,
    minZ: SABLE_TRAINING_AREA.minZ,
    maxZ: SABLE_TRAINING_AREA.maxZ,
    hud: {
      enterMotion: 'scroll-up',
    },
    locations: [],
  },
];

export const CONNECTIONS = [
  {
    id: 'sable-south',
    from: REGION.id,
    to: SABLE_TRAINING_AREA.id,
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
    x >= district.minX && x < district.maxX
    && z >= district.minZ && z < district.maxZ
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

/**
 * Static map titles only (district mapLabel). Sub-areas never appear here.
 * @param {typeof DISTRICTS} [districts]
 */
export function districtMapLabels(districts = DISTRICTS) {
  const labels = [];
  for (const district of districts) {
    const label = district.mapLabel;
    if (!label || !label.text) continue;
    if (!Number.isFinite(label.x) || !Number.isFinite(label.z)) continue;
    labels.push({
      id: district.id,
      text: String(label.text),
      x: label.x,
      z: label.z,
    });
  }
  return labels;
}
