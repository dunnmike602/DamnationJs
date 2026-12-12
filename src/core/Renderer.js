import * as THREE from 'three';

const EXPOSURE_EXTERIOR = 0.96;
const EXPOSURE_COCKPIT = 1.25;

export class Renderer {
  constructor(container) {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (error) {
      throw new Error('WebGL is not available in this browser.', { cause: error });
    }

    if (!renderer.getContext()) {
      throw new Error('WebGL is not available in this browser.');
    }

    this.renderer = renderer;
    this.displayMode = 'exterior';
    this.view = {
      width: window.innerWidth,
      height: window.innerHeight,
      offsetX: 0,
      offsetY: 0,
      containerWidth: window.innerWidth,
      containerHeight: window.innerHeight,
    };
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 1);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setScissorTest(false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE_EXTERIOR;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);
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
    this.renderer.setSize(containerWidth, containerHeight, true);
    this.renderer.setViewport(offsetX, offsetY, width, height);
    // Letterbox / pillarbox: scissor keeps the scene inside the centered viewport
    // while the full canvas clears to black around it.
    const letterboxed =
      offsetX > 0.5 || offsetY > 0.5
      || width < containerWidth - 0.5
      || height < containerHeight - 0.5;
    this.renderer.setScissorTest(letterboxed);
    if (letterboxed) {
      this.renderer.setScissor(offsetX, offsetY, width, height);
    }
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
    const { containerWidth, containerHeight, width, height, offsetX, offsetY } = this.view;
    const letterboxed =
      offsetX > 0.5 || offsetY > 0.5
      || width < containerWidth - 0.5
      || height < containerHeight - 0.5;
    // Cockpit: black clear instead of sand fog so the letterbox edge isn't beige.
    // Sky dome still draws through the windscreen openings.
    const prevBackground = scene.background;
    if (this.displayMode === 'cockpit') {
      scene.background = null;
      this.renderer.setClearColor(0x000000, 1);
    }

    if (letterboxed) {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, containerWidth, containerHeight);
      this.renderer.clear(true, true, true);
      this.renderer.setViewport(offsetX, offsetY, width, height);
      this.renderer.setScissor(offsetX, offsetY, width, height);
      this.renderer.setScissorTest(true);
      this.renderer.autoClear = false;
      this.renderer.render(scene, camera);
      this.renderer.autoClear = true;
      scene.background = prevBackground;
      return;
    }

    this.renderer.render(scene, camera);
    scene.background = prevBackground;
  }
}
