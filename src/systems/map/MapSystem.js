import { TRUCK_SPAWN, terrainBounds } from '../../world/fortSable.js';
import { EXPLORATION_CONFIG } from './explorationConfig.js';
import { ExplorationGrid } from './ExplorationGrid.js';
import { buildLocationCatalog } from './MapCatalog.js';

/**
 * Location catalog, exploration grid, and map extents for Global / Local recon.
 * Discovery names stay on WorldState; terrain fog uses this grid for both map views.
 */
export class MapSystem {
  /**
   * @param {Partial<typeof EXPLORATION_CONFIG>} [overrides]
   */
  constructor(overrides = {}) {
    this.config = { ...EXPLORATION_CONFIG, ...overrides };
    this.grid = new ExplorationGrid(terrainBounds(), this.config.cellSize);
    this.locations = buildLocationCatalog();
    /** @type {'walk' | 'drive'} */
    this.mode = 'drive';
    this.observerX = TRUCK_SPAWN.x;
    this.observerZ = TRUCK_SPAWN.z;
    this.lastRevealX = TRUCK_SPAWN.x;
    this.lastRevealZ = TRUCK_SPAWN.z;
    this.grid.revealAt(TRUCK_SPAWN.x, TRUCK_SPAWN.z, this.config.spawnRevealRadius);
    this.grid.refreshVisible(TRUCK_SPAWN.x, TRUCK_SPAWN.z, this.config.driveRadius);
  }

  reset() {
    this.grid.clear();
    this.observerX = TRUCK_SPAWN.x;
    this.observerZ = TRUCK_SPAWN.z;
    this.lastRevealX = TRUCK_SPAWN.x;
    this.lastRevealZ = TRUCK_SPAWN.z;
    this.grid.revealAt(TRUCK_SPAWN.x, TRUCK_SPAWN.z, this.config.spawnRevealRadius);
    this.grid.refreshVisible(TRUCK_SPAWN.x, TRUCK_SPAWN.z, this.config.driveRadius);
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {'walk' | 'drive'} mode
   */
  update(x, z, mode = 'drive') {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.mode = mode === 'walk' ? 'walk' : 'drive';
    this.observerX = x;
    this.observerZ = z;
    const radius = this.mode === 'walk' ? this.config.walkRadius : this.config.driveRadius;
    const moved = Math.hypot(x - this.lastRevealX, z - this.lastRevealZ);
    if (moved >= this.config.moveThreshold) {
      this.grid.revealAt(x, z, radius);
      this.lastRevealX = x;
      this.lastRevealZ = z;
    }
    this.grid.refreshVisible(x, z, radius);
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

  serialize() {
    return this.grid.toJSON();
  }

  /**
   * @param {unknown} data
   */
  deserialize(data) {
    if (!data) {
      this.reset();
      return false;
    }
    const ok = this.grid.fromJSON(data);
    if (!ok) {
      this.reset();
      return false;
    }
    this.grid.refreshVisible(
      this.observerX,
      this.observerZ,
      this.mode === 'walk' ? this.config.walkRadius : this.config.driveRadius,
    );
    return true;
  }
}
