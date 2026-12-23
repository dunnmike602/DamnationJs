import { REGIONS, regionAt } from './regionCatalog.js';

/** Load a built region once the player is this close to its edge. */
export const REGION_STREAM_DISTANCE = 350;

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
 * Regions that share an edge or a corner, including the region itself.
 * @param {{ column: number, row: number }} a
 * @param {{ column: number, row: number }} b
 */
export function regionsAreNeighbours(a, b) {
  return Math.abs(a.column - b.column) <= 1 && Math.abs(a.row - b.row) <= 1;
}

/**
 * A built region stays loaded while the player is inside it, within 350 m of
 * its edge, or standing in a neighbouring catalog cell.
 * @param {{ built: boolean, column: number, row: number, minX: number, maxX: number, minZ: number, maxZ: number }} region
 * @param {number} x
 * @param {number} z
 */
export function shouldKeepRegionLoaded(region, x, z) {
  if (!region?.built) return false;
  if (distanceToRegion(x, z, region) <= REGION_STREAM_DISTANCE) return true;
  const here = regionAt(x, z);
  return !!here && regionsAreNeighbours(here, region);
}

/**
 * Streams built region terrain and collision. Unbuilt catalog cells stay unloaded.
 */
export class RegionStreamer {
  /**
   * @param {{ loadRegion: (id: string) => void, unloadRegion: (id: string) => void, isRegionLoaded: (id: string) => boolean }} terrain
   */
  constructor(terrain) {
    this.terrain = terrain;
  }

  /**
   * @param {number} x
   * @param {number} z
   */
  update(x, z) {
    for (const region of REGIONS) {
      if (!region.built) continue;
      const keep = shouldKeepRegionLoaded(region, x, z);
      const loaded = this.terrain.isRegionLoaded(region.id);
      if (keep && !loaded) this.terrain.loadRegion(region.id);
      else if (!keep && loaded) this.terrain.unloadRegion(region.id);
    }
  }

  loadedIds() {
    return REGIONS.filter((region) => region.built && this.terrain.isRegionLoaded(region.id))
      .map((region) => region.id);
  }
}
