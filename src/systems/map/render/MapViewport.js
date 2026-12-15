import { MAP_RENDER_CONFIG } from './MapConfiguration.js';
import { MapCoordinates } from './MapCoordinates.js';

/**
 * View configuration for a map consumer (Local or HUD).
 */
export class MapViewport {
  /**
   * @param {'local' | 'hud'} kind
   * @param {Partial<typeof MAP_RENDER_CONFIG>} [config]
   */
  constructor(kind, config = {}) {
    this.kind = kind === 'hud' ? 'hud' : 'local';
    this.config = { ...MAP_RENDER_CONFIG, ...config };
    this.centerX = 0;
    this.centerZ = 0;
    this.heading = 0;
    this.zoom = 1;
    this.panX = 0;
    this.panZ = 0;
    /** @type {'northUp' | 'playerUp'} */
    this.orientation = 'northUp';
  }

  get baseHalfExtent() {
    return this.config.halfExtent;
  }

  get halfExtent() {
    return MapCoordinates.halfExtentForZoom(this.baseHalfExtent, this.zoom);
  }

  get viewCenterX() {
    return this.centerX + this.panX;
  }

  get viewCenterZ() {
    return this.centerZ + this.panZ;
  }

  get resolution() {
    return this.config.resolution;
  }

  /**
   * @param {{
   *   centerX?: number,
   *   centerZ?: number,
   *   heading?: number,
   *   zoom?: number,
   *   panX?: number,
   *   panZ?: number,
   *   orientation?: 'northUp' | 'playerUp',
   * }} opts
   */
  apply(opts = {}) {
    if (Number.isFinite(opts.centerX)) this.centerX = /** @type {number} */ (opts.centerX);
    if (Number.isFinite(opts.centerZ)) this.centerZ = /** @type {number} */ (opts.centerZ);
    if (Number.isFinite(opts.heading)) this.heading = /** @type {number} */ (opts.heading);
    if (Number.isFinite(opts.zoom)) this.zoom = Math.max(0.2, /** @type {number} */ (opts.zoom));
    if (Number.isFinite(opts.panX)) this.panX = /** @type {number} */ (opts.panX);
    if (Number.isFinite(opts.panZ)) this.panZ = /** @type {number} */ (opts.panZ);
    if (opts.orientation === 'northUp' || opts.orientation === 'playerUp') {
      this.orientation = opts.orientation;
    }
  }
}
