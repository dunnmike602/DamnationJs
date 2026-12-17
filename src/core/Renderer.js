import * as THREE from 'three';

const EXPOSURE_EXTERIOR = 0.96;
const EXPOSURE_COCKPIT = 1.25;
/** Cabin drawing-buffer height cap (CSS px × pixel ratio). */
const CABIN_MAX_BUFFER_HEIGHT = 1440;

function clampScale(value) {
  const scale = Number(value);
  if (!Number.isFinite(scale)) return 1;
  return Math.min(1, Math.max(0.25, scale));
}

export class Renderer {
  /**
   * @param {HTMLElement} container
   * @param {{ antialias?: boolean, renderScale?: number, shadows?: boolean }} [options]
   *   `antialias` is fixed at creation. `renderScale` is a fraction of native resolution (0.5–1).
   */
  constructor(container, options = {}) {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: options.antialias !== false,
        powerPreference: 'high-performance',
      });
    } catch (error) {
      throw new Error('WebGL is not available in this browser.', { cause: error });
    }

    if (!renderer.getContext()) {
      throw new Error('WebGL is not available in this browser.');
    }

    this.renderer = renderer;
    this.container = container;
    this.displayMode = 'exterior';
    this.nativePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderScale = clampScale(options.renderScale);
    this.basePixelRatio = this.nativePixelRatio * this.renderScale;
    this.view = {
      width: window.innerWidth,
      height: window.innerHeight,
      offsetX: 0,
      offsetY: 0,
      containerWidth: window.innerWidth,
      containerHeight: window.innerHeight,
    };
    renderer.setPixelRatio(this.basePixelRatio);
    renderer.setClearColor(0x000000, 1);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setScissorTest(false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE_EXTERIOR;
    renderer.shadowMap.enabled = options.shadows !== false;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.style.display = 'block';
    container.style.position = container.style.position || 'relative';
    container.style.background = '#000';
    container.appendChild(renderer.domElement);
  }

  /**
   * Resolution scale as a fraction of native pixels. Re-applies the current view.
   * @param {number} scale 0.5–1
   */
  setRenderScale(scale) {
    const next = clampScale(scale);
    if (next === this.renderScale) return;
    this.renderScale = next;
    this.basePixelRatio = this.nativePixelRatio * next;
    this.setView(this.view);
  }

  /** @param {boolean} enabled */
  setShadowsEnabled(enabled) {
    this.renderer.shadowMap.enabled = !!enabled;
  }

  /**
   * @param {{
   *   width: number,
   *   height: number,
   *   offsetX?: number,
   *   offsetY?: number,
   *   containerWidth: number,
   *   containerHeight: number,
   * }} view
   */
  setView(view) {
    this.view = {
      offsetX: 0,
      offsetY: 0,
      ...view,
    };
    const { containerWidth, containerHeight, width, height, offsetX, offsetY } = this.view;
    const canvas = this.renderer.domElement;
    const letterboxed =
      this.displayMode === 'cockpit'
      && (
        offsetX > 0.5 || offsetY > 0.5
        || width < containerWidth - 0.5
        || height < containerHeight - 0.5
      );

    if (letterboxed) {
      // Size the canvas to the cabin panel only (max 1440 tall), centre it on black.
      // Avoid a full-desktop framebuffer with a small scissor — that looked over-zoomed.
      const pr = Math.min(this.basePixelRatio, CABIN_MAX_BUFFER_HEIGHT / Math.max(height, 1));
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(width, height, false);
      this.renderer.setViewport(0, 0, width, height);
      this.renderer.setScissorTest(false);
      canvas.style.position = 'absolute';
      canvas.style.left = `${offsetX}px`;
      canvas.style.top = `${offsetY}px`;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      return;
    }

    this.renderer.setPixelRatio(this.basePixelRatio);
    this.renderer.setSize(containerWidth, containerHeight, true);
    this.renderer.setViewport(0, 0, containerWidth, containerHeight);
    this.renderer.setScissorTest(false);
    canvas.style.position = '';
    canvas.style.left = '';
    canvas.style.top = '';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
  }

  setSize(width, height) {
    this.setView({
      width,
      height,
      offsetX: 0,
      offsetY: 0,
      containerWidth: width,
      containerHeight: height,
    });
  }

  /** Slight exposure lift in cockpit so midtones match outdoor readability. */
  setDisplayMode(mode) {
    this.displayMode = mode === 'cockpit' ? 'cockpit' : 'exterior';
    this.renderer.toneMappingExposure =
      this.displayMode === 'cockpit' ? EXPOSURE_COCKPIT : EXPOSURE_EXTERIOR;
  }

  render(scene, camera) {
    const letterboxed =
      this.displayMode === 'cockpit'
      && (
        this.view.offsetX > 0.5 || this.view.offsetY > 0.5
        || this.view.width < this.view.containerWidth - 0.5
        || this.view.height < this.view.containerHeight - 0.5
      );

    const prevBackground = scene.background;
    if (this.displayMode === 'cockpit') {
      scene.background = null;
      this.renderer.setClearColor(0x000000, 1);
    }

    if (letterboxed) {
      this.renderer.autoClear = true;
      this.renderer.render(scene, camera);
      scene.background = prevBackground;
      return;
    }

    this.renderer.render(scene, camera);
    scene.background = prevBackground;
  }

  /** Free the WebGL context and remove the canvas from the page. */
  dispose() {
    const canvas = this.renderer?.domElement;
    try {
      this.renderer?.dispose?.();
    } catch {
      /* The context may already be lost. */
    }
    canvas?.remove?.();
    this.renderer = null;
  }
}
