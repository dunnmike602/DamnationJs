import { PAD, REGION, SPAWN } from './fortSable.js';
import { PARADE_AT } from './fortSableLayout.js';

/**
 * Named regions. Each entry defines three presentation rules with no ambiguity:
 *
 * 1. Presence bounds (min/max XZ) — HUD title shows only while the player is inside.
 *    Outside all regions = unnamed land; the HUD title is cleared.
 * 2. hud.enterMotion — how the title appears when crossing into the region.
 *    'scroll-up' = title under the clock, plus a rising HUD notice (same as place labels).
 * 3. mapLabel — Local minimap title text and world XZ (drawn on the map surface).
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
      x: PARADE_AT.x,
      z: PARADE_AT.z,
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

/** Local minimap region titles (world XZ + text). */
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
