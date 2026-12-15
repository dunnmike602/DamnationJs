/**
 * Regional world map (landscape image) and settlement pins.
 * Positions use normalized image coords (u,v): 0–1 from top-left.
 */

import { PLAYER_SPAWN, TRUCK_SPAWN } from '../../world/fortSable.js';

const base = import.meta.env.BASE_URL || '/';

export const WORLD_MAP_URL = `${base}images/worldmap/worldmap.jpeg`;
export const MAP_ICON_MILBASE = `${base}images/worldmap/milbase.jpeg`;
export const MAP_ICON_TRUCK = `${base}images/worldmap/truck.jpeg`;
export const MAP_ICON_PLAYER = `${base}images/worldmap/player.jpeg`;
/** Native landscape size of worldmap.jpeg. */
export const WORLD_MAP_WIDTH = 1344;
export const WORLD_MAP_HEIGHT = 756;
export const WORLD_MAP_ASPECT = WORLD_MAP_WIDTH / WORLD_MAP_HEIGHT;

/**
 * @typedef {object} WorldSettlement
 * @property {string} id
 * @property {string} label
 * @property {string} description
 * @property {string} category
 * @property {number} u  Horizontal image fraction (0 left … 1 right)
 * @property {number} v  Vertical image fraction (0 top … 1 bottom)
 * @property {string} icon
 * @property {string} districtId
 * @property {{ x: number, z: number, yaw: number }} travelPlayer
 * @property {{ x: number, z: number, yaw: number }} travelTruck
 */

/** @type {readonly WorldSettlement[]} */
export const WORLD_SETTLEMENTS = Object.freeze([
  {
    id: 'fort-sable',
    label: 'Fort Sable',
    description: 'Fort Sable desert base and hangar complex.',
    category: 'military',
    // Desert mass in the upper-left of the regional map.
    u: 0.19,
    v: 0.22,
    icon: MAP_ICON_MILBASE,
    districtId: 'fort-sable',
    travelPlayer: {
      x: PLAYER_SPAWN.x,
      z: PLAYER_SPAWN.z,
      yaw: PLAYER_SPAWN.yaw,
    },
    travelTruck: {
      x: TRUCK_SPAWN.x,
      z: TRUCK_SPAWN.z,
      yaw: TRUCK_SPAWN.yaw,
    },
  },
]);

/**
 * Settlements the player has found (by district discovery).
 * @param {Iterable<string> | string[] | null | undefined} discoveredDistricts
 */
export function worldSettlementsFor(discoveredDistricts) {
  const known = new Set(discoveredDistricts || []);
  return WORLD_SETTLEMENTS
    .filter((place) => known.has(place.districtId) || known.has(place.id))
    .map((place) => ({
      ...place,
      discovered: true,
      /** Image-space marker (not local world metres). */
      mapSpace: 'world',
    }));
}
