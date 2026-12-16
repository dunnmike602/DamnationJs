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
  /** Minimum seconds between HUD map captures (10 per second at most). */
  hudUpdateInterval: 0.1,
  /**
   * The HUD map is captured again only after the view centre moves this fraction of the
   * view half-extent. The HUD draws the older capture with an offset until then.
   */
  hudMoveFraction: 0.02,
  /** Seconds after which the HUD map is captured again even when the view has not moved. */
  hudMaxAge: 1,
  /** Minimum seconds between Local Map captures when the view is idle. */
  localUpdateInterval: 0.08,
  /** Clear colour behind the map world. */
  clearColor: 0x8a7f6e,
});

/** Map capture settings for each quality tier. */
export const MAP_QUALITY = Object.freeze({
  normal: Object.freeze({
    resolution: MAP_RENDER_CONFIG.resolution,
    hudResolution: MAP_RENDER_CONFIG.hudResolution,
    hudUpdateInterval: MAP_RENDER_CONFIG.hudUpdateInterval,
    hudMoveFraction: MAP_RENDER_CONFIG.hudMoveFraction,
    hudMaxAge: MAP_RENDER_CONFIG.hudMaxAge,
    localUpdateInterval: MAP_RENDER_CONFIG.localUpdateInterval,
  }),
  low: Object.freeze({
    resolution: 384,
    hudResolution: 128,
    hudUpdateInterval: 0.2,
    hudMoveFraction: 0.04,
    hudMaxAge: 2,
    localUpdateInterval: 0.15,
  }),
});

/** Render scale (0-1) at or below which the map uses the low tier. */
export const MAP_LOW_QUALITY_SCALE = 0.6;

/**
 * @param {number} renderScale  Effective render scale, 0-1.
 * @returns {'normal' | 'low'}
 */
export function mapQualityFor(renderScale) {
  return Number.isFinite(renderScale) && renderScale <= MAP_LOW_QUALITY_SCALE ? 'low' : 'normal';
}
