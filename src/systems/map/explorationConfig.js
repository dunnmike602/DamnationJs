import { regionLocalHalf } from '../../world/fortSable.js';

/**
 * Tunable exploration / map extents. Keep radii out of renderers and gameplay loops.
 */
export const EXPLORATION_CONFIG = {
  /** World metres per fog cell. */
  cellSize: 8,
  /** Reveal radius while on foot. */
  walkRadius: 28,
  /** Reveal radius while driving. */
  driveRadius: 52,
  /** Minimum travel before another reveal pass. */
  moveThreshold: 3.5,
  /**
   * Fallback local map half-extent (metres) when a region has no sizeX/sizeZ.
   * Prefer regionLocalHalf(REGION) / district.size for live Local recon.
   */
  localViewRadius: regionLocalHalf(),
  /** Extra pad around REGION for the global frame (metres). */
  globalPadding: 48,
  /** Starting reveal around spawn so the hangar apron is not blank. */
  spawnRevealRadius: 40,
};
