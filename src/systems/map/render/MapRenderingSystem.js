import { MAP_RENDER_CONFIG } from './MapConfiguration.js';
import { MapRenderer } from './MapRenderer.js';
import { MapViewport } from './MapViewport.js';
import { MapCoordinates } from './MapCoordinates.js';
import { MapFogOfWar } from './MapFogOfWar.js';
import { MapMarkers } from './MapMarkers.js';

/**
 * Authoritative overhead map pipeline for Local Map and HUD.
 * One capture canvas feeds both views.
 */
export class MapRenderingSystem {
  /**
   * @param {import('three').WebGLRenderer} webglRenderer
   * @param {Partial<typeof MAP_RENDER_CONFIG>} [config]
   */
  constructor(webglRenderer, config = {}) {
    this.config = { ...MAP_RENDER_CONFIG, ...config };
    this.renderer = new MapRenderer(webglRenderer, this.config);
    this.localViewport = new MapViewport('local', this.config);
    this.hudViewport = new MapViewport('hud', this.config);
    /** @type {import('three').Scene | null} */
    this.scene = null;
    /** @type {import('../MapSystem.js').MapSystem | null} */
    this.mapSystem = null;
    this.localOpen = false;
  }

  /**
   * @param {import('three').Scene} scene
   * @param {import('../MapSystem.js').MapSystem} mapSystem
   * @param {import('three').Object3D[]} [hideObjects]
   */
  bind(scene, mapSystem, hideObjects = []) {
    this.scene = scene;
    this.mapSystem = mapSystem;
    this.renderer.setHiddenObjects(hideObjects);
  }

  /**
   * @param {boolean} open
   */
  setLocalMapOpen(open) {
    const next = !!open;
    if (next && !this.localOpen) this.renderer.invalidate();
    this.localOpen = next;
  }

  /**
   * @param {{
   *   focusX: number,
   *   focusZ: number,
   *   heading?: number,
   *   zoom?: number,
   *   panX?: number,
   *   panZ?: number,
   *   viewHalf?: number,
   * }} state
   */
  syncLocalViewport(state) {
    const base = Number.isFinite(state.viewHalf)
      ? /** @type {number} */ (state.viewHalf)
      : this.config.halfExtent;
    this.localViewport.config = {
      ...this.localViewport.config,
      halfExtent: base,
    };
    this.localViewport.apply({
      centerX: state.focusX,
      centerZ: state.focusZ,
      heading: state.heading ?? 0,
      zoom: state.zoom ?? 1,
      panX: state.panX ?? 0,
      panZ: state.panZ ?? 0,
      orientation: 'northUp',
    });
  }

  /**
   * @param {{
   *   focusX: number,
   *   focusZ: number,
   *   heading?: number,
   *   zoom?: number,
   * }} state
   */
  syncHudViewport(state) {
    this.hudViewport.apply({
      centerX: state.focusX,
      centerZ: state.focusZ,
      heading: state.heading ?? 0,
      zoom: state.zoom ?? 1,
      panX: 0,
      panZ: 0,
      orientation: 'northUp',
    });
  }

  /**
   * @param {number} dt
   * @param {{ local?: boolean, hud?: boolean }} [need]
   */
  tick(dt, need = {}) {
    if (!this.scene) return;
    if (need.local || this.localOpen) {
      this.renderer.update(this.scene, {
        centerX: this.localViewport.viewCenterX,
        centerZ: this.localViewport.viewCenterZ,
        halfExtent: this.localViewport.halfExtent,
        heading: 0,
        orientation: 'northUp',
      }, dt, {
        minInterval: this.config.localUpdateInterval,
        resolution: this.config.resolution,
      });
      return;
    }
    if (need.hud !== false) {
      this.renderer.update(this.scene, {
        centerX: this.hudViewport.viewCenterX,
        centerZ: this.hudViewport.viewCenterZ,
        halfExtent: this.hudViewport.halfExtent,
        heading: 0,
        orientation: 'northUp',
      }, dt, {
        minInterval: this.config.hudUpdateInterval,
        resolution: this.config.hudResolution ?? 256,
      });
    }
  }

  /** Shared capture used by Local Map and HUD. */
  getMapCanvas() {
    return this.renderer.getStagingCanvas();
  }

  /** @deprecated Use getMapCanvas() */
  getLocalCanvas() {
    return this.getMapCanvas();
  }

  /** @deprecated Use getMapCanvas() */
  getHudCanvas() {
    return this.getMapCanvas();
  }

  get explorationGrid() {
    return this.mapSystem?.grid ?? null;
  }

  dispose() {
    this.renderer.dispose();
    this.scene = null;
    this.mapSystem = null;
  }
}

export {
  MAP_RENDER_CONFIG,
  MapCoordinates,
  MapFogOfWar,
  MapMarkers,
  MapViewport,
};
