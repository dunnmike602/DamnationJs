import { regionLocalHalf } from '../../../world/fortSable.js';

/**
 * Shared overhead map render settings (Local Map + HUD).
 * Local Map keeps a sharper capture; HUD uses a smaller target for speed.
 */
export const MAP_RENDER_CONFIG = Object.freeze({
  /** Local Map / default render-target edge length (px). */
  resolution: 512,
  /** HUD minimap capture edge length (px). */
  hudResolution: 256,
  /** Half-extent of the orthographic view in world metres at zoom 1 (fence-inclusive region). */
  halfExtent: regionLocalHalf(),
  /** Camera height above terrain (world Y). */
  cameraHeight: 420,
  /** Near / far for the map ortho camera. */
  near: 1,
  far: 900,
  /** Minimum seconds between HUD map refreshes. */
  hudUpdateInterval: 0.25,
  /** Minimum seconds between Local Map captures when the view is idle. */
  localUpdateInterval: 0.08,
  /** Clear colour behind the map world. */
  clearColor: 0x8a7f6e,
});
