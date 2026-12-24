/** Full detail of a built square starts to load when the player is this close to it. */
export const REGION_LOAD_DISTANCE = 200;
/** It stays until the player is this far away, so a square does not switch on and off at its edge. */
export const REGION_RELEASE_DISTANCE = 300;
/** Coarse ground of a square is present within this distance. Fog hides anything farther. */
export const REGION_FAR_DISTANCE = 1000;

/**
 * Distance from a point to a region rectangle. Inside the region the distance is 0.
 * @param {number} x
 * @param {number} z
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} region
 */
export function distanceToRegion(x, z, region) {
  const dx = x < region.minX ? region.minX - x : x > region.maxX ? x - region.maxX : 0;
  const dz = z < region.minZ ? region.minZ - z : z > region.maxZ ? z - region.maxZ : 0;
  return Math.hypot(dx, dz);
}

/**
 * True when a square needs its full ground.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} region
 * @param {{ x: number, z: number }[]} points
 * @param {boolean} loaded  It is loaded or loading now.
 */
export function wantsRegion(region, points, loaded) {
  const reach = loaded ? REGION_RELEASE_DISTANCE : REGION_LOAD_DISTANCE;
  return points.some(({ x, z }) => distanceToRegion(x, z, region) <= reach);
}
