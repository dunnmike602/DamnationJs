/**
 * Regional world map (landscape image) and settlement pins.
 * Positions use normalized image coords (u,v): 0–1 from top-left.
 */

import { LOCATION_SPAWN_POINT, SOUTH_DESERT_SQUARE } from '../../world/fortSable.js';
import { WORLD_DEPTH, WORLD_MAX_Z, WORLD_MIN_X, WORLD_WIDTH } from '../../world/regionCatalog.js';
import { METRES_PER_MILE } from '../UnitSystem.js';

const base = import.meta.env.BASE_URL || '/';

/** Bump when replacing worldmap pin art so the browser does not keep a cached JPEG/PNG. */
const ICON_CACHE = 'v3';

export const WORLD_MAP_URL = `${base}images/worldmap/worldmap.jpg`;
export const MAP_ICON_MILBASE = `${base}images/worldmap/milbase.png?${ICON_CACHE}`;
export const MAP_ICON_TRUCK = `${base}images/worldmap/truck.png?${ICON_CACHE}`;
export const MAP_ICON_PLAYER = `${base}images/worldmap/player.png?${ICON_CACHE}`;
/** Native landscape size of worldmap.jpg. */
export const WORLD_MAP_WIDTH = 1344;
export const WORLD_MAP_HEIGHT = 757;
export const WORLD_MAP_ASPECT = WORLD_MAP_WIDTH / WORLD_MAP_HEIGHT;

/** Real-world span of the regional map image from west to east, in metres. */
export const WORLD_MAP_WIDTH_METRES = WORLD_WIDTH;
/** Real-world span of the regional map image from north to south, in metres. */
export const WORLD_MAP_HEIGHT_METRES = WORLD_DEPTH;

/** Size of the Fort Sable location square, in metres. */
export const FORT_SABLE_LOCATION_SIZE_METRES = 500;

/**
 * Centre of the 500 m Fort Sable location in world coordinates.
 * The terrain square extends from -250 m to 250 m on both axes.
 */
export const FORT_SABLE_LOCATION_CENTRE = Object.freeze({ x: 0, z: 0 });

/**
 * Convert a world position to a pixel of the global map image.
 * The 4 km by 2.5 km region catalog fills the image.
 * World +X moves right on the image. World +Z moves up on the image.
 * @param {number} x World X in metres.
 * @param {number} z World Z in metres.
 * @returns {{ x: number, y: number }}
 */
export function worldToGlobalMapPixel(x, z) {
  return {
    x: ((x - WORLD_MIN_X) / WORLD_MAP_WIDTH_METRES) * WORLD_MAP_WIDTH,
    y: ((WORLD_MAX_Z - z) / WORLD_MAP_HEIGHT_METRES) * WORLD_MAP_HEIGHT,
  };
}

/**
 * Position of the Fort Sable pin, in pixels of the global map image.
 * The origin is the top-left corner of the image.
 * This point is the centre of the 500 m Fort Sable location.
 */
export const FORT_SABLE_MAP_PIXEL = Object.freeze(
  worldToGlobalMapPixel(FORT_SABLE_LOCATION_CENTRE.x, FORT_SABLE_LOCATION_CENTRE.z),
);

/** Convert a world position to normalized global map image coordinates. */
export function worldToGlobalMapUv(x, z) {
  const pixel = worldToGlobalMapPixel(x, z);
  return {
    u: pixel.x / WORLD_MAP_WIDTH,
    v: pixel.y / WORLD_MAP_HEIGHT,
  };
}

const SCALE_STEPS_MILES = [1, 2, 5, 10, 20, 25, 50];
const SCALE_STEPS_KM = [0.5, 1, 2, 5, 10, 20, 25, 50, 100];

/**
 * Round scale-bar length for the regional map, in whole units of the selected system.
 * @param {number} targetMetres Desired bar length in metres.
 * @param {boolean} metric True for kilometres, false for miles.
 * @returns {number} Bar length in metres.
 */
export function worldMapScaleBarMetres(targetMetres, metric) {
  const unit = metric ? 1000 : METRES_PER_MILE;
  const steps = metric ? SCALE_STEPS_KM : SCALE_STEPS_MILES;
  if (!Number.isFinite(targetMetres) || targetMetres <= 0) return steps[0] * unit;
  let best = steps[0] * unit;
  let bestDelta = Math.abs(targetMetres - best);
  for (const step of steps) {
    const metres = step * unit;
    const delta = Math.abs(targetMetres - metres);
    if (delta < bestDelta) {
      best = metres;
      bestDelta = delta;
    }
  }
  return best;
}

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

/** Centre of the Sable Training Area square, 500 m south of Fort Sable. */
export const SABLE_TRAINING_MAP_PIXEL = Object.freeze(
  worldToGlobalMapPixel(SOUTH_DESERT_SQUARE.centerX, SOUTH_DESERT_SQUARE.centerZ),
);

/** @type {readonly WorldSettlement[]} */
export const WORLD_SETTLEMENTS = Object.freeze([
  {
    id: 'fort-sable',
    label: 'Fort Sable',
    description: 'Fort Sable desert base and hangar complex.',
    category: 'military',
    // Centre of the 500 m Fort Sable location on the 4 km by 2.5 km map.
    pixelX: FORT_SABLE_MAP_PIXEL.x,
    pixelY: FORT_SABLE_MAP_PIXEL.y,
    u: FORT_SABLE_MAP_PIXEL.x / WORLD_MAP_WIDTH,
    v: FORT_SABLE_MAP_PIXEL.y / WORLD_MAP_HEIGHT,
    icon: MAP_ICON_MILBASE,
    districtId: 'fort-sable',
    // Settlement marker FT → LOCATION_SPAWN_POINT (map-label / parade centre).
    travelPlayer: { ...LOCATION_SPAWN_POINT },
    travelTruck: { ...LOCATION_SPAWN_POINT },
  },
  {
    id: 'sable-training-area',
    label: '',
    description: 'Desert ground south of Fort Sable.',
    category: 'military',
    pixelX: SABLE_TRAINING_MAP_PIXEL.x,
    pixelY: SABLE_TRAINING_MAP_PIXEL.y,
    u: SABLE_TRAINING_MAP_PIXEL.x / WORLD_MAP_WIDTH,
    v: SABLE_TRAINING_MAP_PIXEL.y / WORLD_MAP_HEIGHT,
    icon: MAP_ICON_MILBASE,
    districtId: 'sable-training-area',
    travelPlayer: {
      x: SOUTH_DESERT_SQUARE.centerX,
      z: SOUTH_DESERT_SQUARE.centerZ,
      yaw: 0,
    },
    travelTruck: {
      x: SOUTH_DESERT_SQUARE.centerX,
      z: SOUTH_DESERT_SQUARE.centerZ,
      yaw: 0,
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
