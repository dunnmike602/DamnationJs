import { regionLocalHalf } from '../../world/fortSable.js';

/**
 * Tunable map extents. Keep radii out of renderers and gameplay loops.
 */
export const MAP_CONFIG = {
  /**
   * Fallback local map half-extent (metres) when a region has no sizeX/sizeZ.
   * Prefer regionLocalHalf(REGION) / district.size for live Local recon.
   */
  localViewRadius: regionLocalHalf(),
  /** Extra pad around REGION for the global frame (metres). */
  globalPadding: 48,
};
