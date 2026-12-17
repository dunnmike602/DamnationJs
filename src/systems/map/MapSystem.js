import { MAP_CONFIG } from './mapConfig.js';
import { buildLocationCatalog } from './MapCatalog.js';

/**
 * Location catalog and map extents for Global / Local recon.
 * Discovery names stay on WorldState; undiscovered places are omitted from markers.
 */
export class MapSystem {
  /**
   * @param {Partial<typeof MAP_CONFIG>} [overrides]
   */
  constructor(overrides = {}) {
    this.config = { ...MAP_CONFIG, ...overrides };
    this.locations = buildLocationCatalog();
  }

  /**
   * @param {Iterable<string> | string[] | null | undefined} discoveredIds
   */
  markersFor(discoveredIds) {
    const known = new Set(discoveredIds || []);
    return this.locations
      .filter((place) => known.has(place.id))
      .map((place) => ({ ...place, discovered: true }));
  }
}
