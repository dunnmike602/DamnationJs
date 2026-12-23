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
  /**
   * Extra fraction of the HUD view captured around the player. The HUD map is heading-up
   * and slides the last capture while the player moves, so the capture has to be wider
   * than the circle or the leading edge opens a gap until the next capture.
   */
  hudCapturePad: 0.3,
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
    hudCapturePad: MAP_RENDER_CONFIG.hudCapturePad,
    localUpdateInterval: MAP_RENDER_CONFIG.localUpdateInterval,
  }),
  low: Object.freeze({
    resolution: 384,
    hudResolution: 128,
    hudUpdateInterval: 0.2,
    hudMoveFraction: 0.04,
    hudMaxAge: 2,
    hudCapturePad: 0.35,
    localUpdateInterval: 0.15,
  }),
});

/**
 * HUD capture half-extent, including the margin that keeps the circle covered
 * while the drawn capture lags behind the player.
 * @param {number} halfExtent  Display half-extent in metres.
 * @param {number} [padFraction]
 */
export function hudCaptureHalfExtent(halfExtent, padFraction = MAP_RENDER_CONFIG.hudCapturePad) {
  const half = Number.isFinite(halfExtent) && halfExtent > 0 ? halfExtent : 1;
  const pad = Number.isFinite(padFraction) && padFraction > 0 ? padFraction : 0;
  return half * (1 + pad);
}

/** Render scale (0-1) at or below which the map uses the low tier. */
export const MAP_LOW_QUALITY_SCALE = 0.6;

/**
 * @param {number} renderScale  Effective render scale, 0-1.
 * @returns {'normal' | 'low'}
 */
export function mapQualityFor(renderScale) {
  return Number.isFinite(renderScale) && renderScale <= MAP_LOW_QUALITY_SCALE ? 'low' : 'normal';
}
