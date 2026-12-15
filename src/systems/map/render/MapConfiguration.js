import { regionLocalHalf } from '../../../world/fortSable.js';

/**
 * Shared overhead map render settings (Local Map + HUD).
 * Both views use the same resolution, extent and lighting path.
 */
export const MAP_RENDER_CONFIG = Object.freeze({
  /** Shared render-target edge length (px) for Local and HUD. */
  resolution: 512,
  /** Half-extent of the orthographic view in world metres at zoom 1 (fence-inclusive region). */
  halfExtent: regionLocalHalf(),
  /** Camera height above terrain (world Y). */
  cameraHeight: 420,
  /** Near / far for the map ortho camera. */
  near: 1,
  far: 900,
  /** Minimum seconds between HUD map refreshes. */
  hudUpdateInterval: 0.12,
  /** Minimum seconds between Local Map captures when the view is idle. */
  localUpdateInterval: 0.08,
  /** Clear colour behind the map world. */
  clearColor: 0x8a7f6e,
});
