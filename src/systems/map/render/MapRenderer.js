import * as THREE from 'three';
import { MAP_RENDER_CONFIG } from './MapConfiguration.js';
import { MapCamera } from './MapCamera.js';
import { perfRecordMapCapture } from '../../PerfStats.js';

/**
 * Renders the live Three.js scene from above into one shared staging canvas.
 * Local Map and HUD both read this canvas. Gameplay renderer state is restored.
 */
export class MapRenderer {
  /**
   * @param {THREE.WebGLRenderer} webglRenderer
   * @param {Partial<typeof MAP_RENDER_CONFIG>} [config]
   */
  constructor(webglRenderer, config = {}) {
    if (!webglRenderer) throw new Error('MapRenderer requires the shared WebGLRenderer.');
    this.gl = webglRenderer;
    this.config = { ...MAP_RENDER_CONFIG, ...config };

    this.camera = new MapCamera(this.config);
    this.camera.setHalfExtent(this.config.halfExtent);
    this.camera.setOrientation('northUp');

    const size = this.config.resolution;
    this.target = this.createTarget(size);
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });

    /** @type {Uint8Array | null} */
    this._pixels = null;
    /** @type {ImageData | null} */
    this._image = null;

    this.lastCaptureMs = 0;
    this.dirty = true;
    this.lastKey = '';
    /** @type {{ centerX: number, centerZ: number, halfExtent: number, heading: number, orientation: string, resolution: number } | null} */
    this.capturedView = null;
    /** @type {THREE.Object3D[]} */
    this.hideList = [];

    /** Cached scene objects / materials for map passes (rebuilt rarely). */
    this.scenePrep = {
      /** @type {import('three').Scene | null} */
      scene: null,
      dirty: true,
      /** @type {THREE.Object3D[]} */
      hideObjects: [],
      /** @type {THREE.Light[]} */
      lights: [],
      /** @type {THREE.Material[]} */
      emissiveMaterials: [],
    };

    // Bright, even daylight for the map pass only.
    this.mapAmbient = new THREE.AmbientLight(0xffffff, 3.4);
    this.mapHemisphere = new THREE.HemisphereLight(0xffffff, 0xc4b8a4, 1.7);
    this.mapSun = new THREE.DirectionalLight(0xffffff, 2.6);
    this.mapSun.position.set(20, 260, 10);
    this.mapSun.target.position.set(0, 0, 0);
    this.mapLights = new THREE.Group();
    this.mapLights.name = 'map-lights';
    this.mapLights.add(this.mapAmbient, this.mapHemisphere, this.mapSun, this.mapSun.target);
    this._mapClear = new THREE.Color(this.config.clearColor);
  }

  /**
   * @param {THREE.Object3D[]} objects
   */
  setHiddenObjects(objects) {
    this.hideList = (objects || []).filter(Boolean);
    this.scenePrep.dirty = true;
  }

  /** Force the next capture and rebuild scene hide / emissive caches. */
  invalidate() {
    this.dirty = true;
    this.scenePrep.dirty = true;
  }

  /**
   * @param {number} size
   */
  createTarget(size) {
    const target = new THREE.WebGLRenderTarget(size, size, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    return target;
  }

  getStagingCanvas() {
    return this.canvas;
  }

  /**
   * @param {number} size
   */
  ensureTargetSize(size) {
    const edge = Math.max(64, Math.floor(size) || this.config.resolution);
    if (this.target.width === edge && this.target.height === edge) return;
    this.target.setSize(edge, edge);
    this._pixels = null;
    this._image = null;
  }

  /**
   * @param {THREE.Scene} scene
   * @param {{
   *   centerX: number,
   *   centerZ: number,
   *   halfExtent: number,
   *   heading?: number,
   *   orientation?: 'northUp' | 'playerUp',
   * }} view
   * @param {number} [dt=0]
   * @param {{
   *   force?: boolean,
   *   minInterval?: number,
   *   resolution?: number,
   *   moveFraction?: number,
   *   maxAge?: number,
   * }} [opts]
   *   `moveFraction` and `maxAge` select distance gating. The view centre must move this
   *   fraction of the half-extent, or `maxAge` seconds must pass, before a new capture.
   */
  update(scene, view, dt = 0, opts = {}) {
    const resolution = opts.resolution ?? this.config.resolution;
    const key = `${viewKey(view)}|${resolution}`;
    const interval = opts.minInterval ?? 0;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = (now - this.lastCaptureMs) / 1000;
    const gated = Number.isFinite(opts.moveFraction);
    if (!opts.force && !this.dirty) {
      if (gated) {
        if (!this.needsGatedCapture(view, resolution, opts.moveFraction ?? 0, opts.maxAge ?? 0, elapsed)) {
          return false;
        }
      } else if (key === this.lastKey) {
        // Skip when the view is unchanged (still refresh if invalidate()/force).
        return false;
      }
      // Cap capture rate (wall clock). invalidate()/force still run immediately.
      if (elapsed < interval) return false;
    }
    this.lastCaptureMs = now;
    this.lastKey = key;
    this.dirty = false;
    this.capturedView = {
      centerX: view.centerX,
      centerZ: view.centerZ,
      halfExtent: view.halfExtent,
      heading: view.heading ?? 0,
      orientation: view.orientation || 'northUp',
      resolution,
    };
    this.ensureTargetSize(resolution);
    const t0 = performance.now();
    this.renderPass(scene, view);
    perfRecordMapCapture(performance.now() - t0);
    return true;
  }

  /**
   * Distance gate: a capture is needed after a structural change, after the view centre
   * moves far enough, or when the last capture is old.
   * @param {{ centerX: number, centerZ: number, halfExtent: number, heading?: number, orientation?: string }} view
   * @param {number} resolution
   * @param {number} moveFraction
   * @param {number} maxAge  Seconds. Zero disables the age refresh.
   * @param {number} elapsed  Seconds since the last capture.
   */
  needsGatedCapture(view, resolution, moveFraction, maxAge, elapsed) {
    const last = this.capturedView;
    if (!last) return true;
    if (
      last.resolution !== resolution
      || Math.abs(last.halfExtent - view.halfExtent) > 1e-3 * last.halfExtent
      || last.orientation !== (view.orientation || 'northUp')
      || Math.abs(last.heading - (view.heading ?? 0)) > 1e-3
    ) {
      return true;
    }
    const moved = Math.hypot(view.centerX - last.centerX, view.centerZ - last.centerZ);
    if (moved >= moveFraction * view.halfExtent) return true;
    return maxAge > 0 && elapsed >= maxAge;
  }

  /**
   * View of the most recent capture, or null before the first one.
   * @returns {{ centerX: number, centerZ: number, halfExtent: number } | null}
   */
  getCapturedView() {
    return this.capturedView;
  }

  /**
   * Walk the scene once and cache lights / emissive materials / hot meshes.
   * @param {THREE.Scene} scene
   */
  rebuildScenePrep(scene) {
    /** @type {THREE.Object3D[]} */
    const hideObjects = [];
    /** @type {THREE.Light[]} */
    const lights = [];
    /** @type {THREE.Material[]} */
    const emissiveMaterials = [];
    const seenMat = new Set();

    scene.traverse((obj) => {
      // Hide tagged enemies from the capture — minimap/local map show red contact dots instead.
      if (obj.userData?.mapHide === true || obj.userData?.enemy === true) {
        hideObjects.push(obj);
        return;
      }
      if (obj.isLight) {
        lights.push(/** @type {THREE.Light} */ (obj));
        return;
      }

      const name = String(obj.name || '').toLowerCase();
      if (
        name.includes('beam')
        || name.includes('headlight')
        || name.includes('searchlight')
        || name.includes('glow')
        || name.includes('flash')
        || name.includes('tracer')
        || name.startsWith('light_')
        || name.includes('spot_')
        || name.includes('lamp')
        || name.includes('lens')
      ) {
        hideObjects.push(obj);
        return;
      }

      if (!obj.isMesh || !obj.material) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      let hideMesh = false;
      for (const material of materials) {
        if (!material) continue;
        if (material.blending === THREE.AdditiveBlending) {
          hideMesh = true;
        }
        if (material.emissive && !seenMat.has(material)) {
          seenMat.add(material);
          emissiveMaterials.push(material);
        }
        if (material.isMeshBasicMaterial && !material.map) {
          const luma = 0.2126 * material.color.r + 0.7152 * material.color.g + 0.0722 * material.color.b;
          if (material.transparent || luma > 0.35) hideMesh = true;
        }
      }
      if (hideMesh) hideObjects.push(obj);
    });

    this.scenePrep = {
      scene,
      dirty: false,
      hideObjects,
      lights,
      emissiveMaterials,
    };
  }

  /**
   * @param {THREE.Scene} scene
   * @param {{
   *   centerX: number,
   *   centerZ: number,
   *   halfExtent: number,
   *   heading?: number,
   *   orientation?: 'northUp' | 'playerUp',
   * }} view
   */
  renderPass(scene, view) {
    this.camera.setHalfExtent(view.halfExtent);
    this.camera.setCenter(view.centerX, view.centerZ);
    this.camera.setOrientation(view.orientation === 'playerUp' ? 'playerUp' : 'northUp');
    if (Number.isFinite(view.heading)) this.camera.setHeading(/** @type {number} */ (view.heading));

    const restore = this.enterMapState(scene, view);
    try {
      this.gl.clear(true, true, true);
      this.gl.render(scene, this.camera.camera);
      this.blitTarget();
    } finally {
      restore();
    }
  }

  /**
   * Compile the shaders of the map pass, so the first capture does not stall.
   * The map pass uses its own lights, a render target and no shadows or fog.
   * That gives different shader programs from the normal view.
   * The map settings apply only during the synchronous part of this call, so no frame
   * can draw with them. Compilation then continues in the background.
   * @param {THREE.Scene} scene
   * @returns {Promise<unknown>}
   */
  compileAsync(scene) {
    const restore = this.enterMapState(scene, null);
    try {
      return this.gl.compileAsync(scene, this.camera.camera);
    } finally {
      restore();
    }
  }

  /**
   * Switch the scene and the renderer to the map settings.
   * @param {THREE.Scene} scene
   * @param {{ centerX: number, centerZ: number } | null} view  Sets the map sun position when given.
   * @returns {() => void} Function that puts the previous settings back.
   */
  enterMapState(scene, view) {
    if (this.scenePrep.dirty || this.scenePrep.scene !== scene) {
      this.rebuildScenePrep(scene);
    }

    const renderer = this.gl;
    const prevTarget = renderer.getRenderTarget();
    const prevClear = new THREE.Color();
    renderer.getClearColor(prevClear);
    const prevAlpha = renderer.getClearAlpha();
    const prevAutoClear = renderer.autoClear;
    const prevShadows = renderer.shadowMap.enabled;
    const prevExposure = renderer.toneMappingExposure;
    const prevTone = renderer.toneMapping;
    const prevBg = scene.background;
    const prevFog = scene.fog;

    /** @type {THREE.Object3D[]} */
    const hidden = [];
    /** @type {THREE.Light[]} */
    const disabledLights = [];
    /** @type {Array<{ material: THREE.Material, intensity: number, color: number }>} */
    const materialRestore = [];

    for (const obj of this.hideList) {
      if (obj && obj.visible) {
        obj.visible = false;
        hidden.push(obj);
      }
    }
    for (const obj of this.scenePrep.hideObjects) {
      if (obj && obj.visible) {
        obj.visible = false;
        hidden.push(obj);
      }
    }
    for (const light of this.scenePrep.lights) {
      if (light && light.visible) {
        light.visible = false;
        disabledLights.push(light);
      }
    }
    for (const material of this.scenePrep.emissiveMaterials) {
      if (!material?.emissive) continue;
      materialRestore.push({
        material,
        intensity: material.emissiveIntensity ?? 1,
        color: material.emissive.getHex(),
      });
      material.emissiveIntensity = 0;
      material.emissive.setHex(0x000000);
    }

    if (view) {
      this.mapSun.position.set(view.centerX + 20, 260, view.centerZ + 10);
      this.mapSun.target.position.set(view.centerX, 0, view.centerZ);
      this.mapSun.target.updateMatrixWorld();
    }
    scene.add(this.mapLights);

    renderer.setRenderTarget(this.target);
    renderer.setClearColor(this.config.clearColor, 1);
    renderer.autoClear = true;
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1;
    scene.background = this._mapClear;
    scene.fog = null;

    return () => {
      scene.remove(this.mapLights);
      for (const entry of materialRestore) {
        entry.material.emissiveIntensity = entry.intensity;
        entry.material.emissive.setHex(entry.color);
      }
      for (const obj of hidden) obj.visible = true;
      for (const light of disabledLights) light.visible = true;
      scene.background = prevBg;
      scene.fog = prevFog;
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClear, prevAlpha);
      renderer.autoClear = prevAutoClear;
      renderer.shadowMap.enabled = prevShadows;
      renderer.toneMapping = prevTone;
      renderer.toneMappingExposure = prevExposure;
    };
  }

  blitTarget() {
    const w = this.target.width;
    const h = this.target.height;
    const bytes = w * h * 4;
    if (!this._pixels || this._pixels.length !== bytes) {
      this._pixels = new Uint8Array(bytes);
    }
    this.gl.readRenderTargetPixels(this.target, 0, 0, w, h, this._pixels);

    const ctx = this.ctx;
    if (!ctx) return;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (!this._image || this._image.width !== w || this._image.height !== h) {
      this._image = ctx.createImageData(w, h);
    }

    const src = this._pixels;
    const dst = this._image.data;
    const rowBytes = w * 4;
    // Flip Y for the WebGL origin, and mirror X so world +X is screen-right.
    // The map camera keeps a right-handed frustum, which draws +X on the left.
    for (let y = 0; y < h; y += 1) {
      let srcIndex = (h - 1 - y) * rowBytes + (w - 1) * 4;
      let dstIndex = y * rowBytes;
      for (let x = 0; x < w; x += 1) {
        dst[dstIndex] = src[srcIndex];
        dst[dstIndex + 1] = src[srcIndex + 1];
        dst[dstIndex + 2] = src[srcIndex + 2];
        dst[dstIndex + 3] = src[srcIndex + 3];
        srcIndex -= 4;
        dstIndex += 4;
      }
    }
    ctx.putImageData(this._image, 0, 0);
  }

  dispose() {
    this.target.dispose();
    this.mapLights.removeFromParent();
    this._pixels = null;
    this._image = null;
  }
}

/**
 * @param {{ centerX: number, centerZ: number, halfExtent: number, heading?: number, orientation?: string }} view
 */
function viewKey(view) {
  return [
    view.centerX.toFixed(1),
    view.centerZ.toFixed(1),
    view.halfExtent.toFixed(2),
    (view.heading ?? 0).toFixed(2),
    view.orientation || 'northUp',
  ].join('|');
}
