import * as THREE from 'three';

/**
 * 3D preview of a vehicle for the Workshop.
 * The renderer exists only while the preview is active.
 */
export class VehiclePreview {
  /** @param {HTMLElement} host */
  constructor(host) {
    this.host = host;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.pivot = null;
    this.model = null;
    this.source = null;
    this.sourceKey = '';
    this.yaw = Math.PI * 0.25;
    this.pitch = 0.28;
    this.distance = 1;
    this.baseDistance = 10;
    this.target = new THREE.Vector3();
    this.frame = 0;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.active = false;

    this.onPointerDown = (event) => {
      if (event.button !== 0) return;
      this.dragging = true;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      try {
        this.host.setPointerCapture?.(event.pointerId);
      } catch {
        // A pointer that the controller cursor creates cannot be captured.
      }
    };
    this.onPointerMove = (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.rotate(dx * 0.008, dy * 0.006);
    };
    this.onPointerUp = (event) => {
      this.dragging = false;
      try {
        if (this.host.hasPointerCapture?.(event.pointerId)) this.host.releasePointerCapture(event.pointerId);
      } catch {
        // The pointer is no longer active.
      }
    };
    this.onWheel = (event) => {
      event.preventDefault();
      this.zoom(event.deltaY > 0 ? 1.1 : 1 / 1.1);
    };
    host.addEventListener('pointerdown', this.onPointerDown);
    host.addEventListener('pointermove', this.onPointerMove);
    host.addEventListener('pointerup', this.onPointerUp);
    host.addEventListener('pointercancel', this.onPointerUp);
    host.addEventListener('wheel', this.onWheel, { passive: false });
  }

  rotate(yawDelta, pitchDelta) {
    this.yaw -= yawDelta;
    this.pitch = Math.min(1.35, Math.max(-0.2, this.pitch + pitchDelta));
    this.placeCamera();
  }

  zoom(factor) {
    this.distance = Math.min(2.8, Math.max(0.35, this.distance * factor));
    this.placeCamera();
  }

  /** Controller right stick: horizontal rotation, vertical zoom. */
  applyStick(x, y, dt) {
    if (Math.abs(x) > 0.15) this.rotate(x * dt * 2.4, 0);
    if (Math.abs(y) > 0.15) this.zoom(1 + y * dt * 1.8);
  }

  placeCamera() {
    if (!this.camera) return;
    const distance = this.baseDistance * this.distance;
    const horizontal = Math.cos(this.pitch) * distance;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * horizontal,
      this.target.y + Math.sin(this.pitch) * distance,
      this.target.z + Math.cos(this.yaw) * horizontal,
    );
    this.camera.lookAt(this.target);
  }

  start(source) {
    this.source = source;
    if (!this.active) {
      this.active = true;
      if (!this.createRenderer()) return;
      const loop = () => {
        if (!this.active) return;
        this.render();
        this.frame = requestAnimationFrame(loop);
      };
      this.frame = requestAnimationFrame(loop);
    }
    this.syncModel(true);
  }

  createRenderer() {
    if (this.renderer) return true;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      this.renderer = null;
      return false;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.domElement.setAttribute('data-workshop-preview-canvas', '');
    this.host.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xf2eadc, 0x302a22, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.3);
    key.position.set(5, 8, 6);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xc8d8ff, 1.2);
    rim.position.set(-6, 4, -5);
    this.scene.add(rim);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    return true;
  }

  /** Copy the live vehicle model so installed equipment appears in the preview. */
  syncModel(force = false) {
    if (!this.active || !this.pivot || !this.source) return;
    const key = modelStateKey(this.source);
    if (!force && key === this.sourceKey && this.model) return;
    this.sourceKey = key;
    if (this.model) {
      this.pivot.remove(this.model);
      this.model = null;
    }
    const clone = cloneSceneWithoutUserData(this.source);
    clone.position.set(0, 0, 0);
    clone.quaternion.identity();
    clone.visible = true;
    clone.traverse((child) => {
      if (child.isLight) child.visible = false;
      if (String(child.name || '').endsWith('_BEAM') || String(child.name || '').startsWith('SPOT_BEAM')) {
        child.visible = false;
      }
    });
    this.model = clone;
    this.pivot.add(clone);
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    box.getCenter(this.target);
    // Put the lowest point on the preview floor.
    this.baseDistance = Math.max(size.x, size.y, size.z) * 1.75;
    this.camera.near = this.baseDistance * 0.01;
    this.camera.far = this.baseDistance * 20;
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  render() {
    if (!this.renderer || !this.scene || !this.camera) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const canvas = this.renderer.domElement;
    if (canvas.width !== Math.floor(width * this.renderer.getPixelRatio())
      || canvas.height !== Math.floor(height * this.renderer.getPixelRatio())) {
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    this.syncModel();
    this.renderer.render(this.scene, this.camera);
  }

  /** Stop rendering and release the renderer. */
  stop() {
    this.active = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.dragging = false;
    if (this.model && this.pivot) this.pivot.remove(this.model);
    this.model = null;
    this.source = null;
    this.sourceKey = '';
    if (this.renderer) {
      this.renderer.domElement.remove();
      this.renderer.dispose();
      this.renderer.forceContextLoss?.();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
    this.pivot = null;
  }

  dispose() {
    this.stop();
    this.host.removeEventListener('pointerdown', this.onPointerDown);
    this.host.removeEventListener('pointermove', this.onPointerMove);
    this.host.removeEventListener('pointerup', this.onPointerUp);
    this.host.removeEventListener('pointercancel', this.onPointerUp);
    this.host.removeEventListener('wheel', this.onWheel);
  }
}

/**
 * Copy a scene for the preview.
 * Three.js copies `userData` with JSON. Door data on the truck refers back to scene objects,
 * so that copy fails. The preview does not use `userData`.
 * The source keeps its original `userData`.
 */
export function cloneSceneWithoutUserData(source) {
  const saved = [];
  source.traverse((object) => {
    saved.push([object, object.userData]);
    object.userData = {};
  });
  try {
    return source.clone(true);
  } finally {
    for (const [object, userData] of saved) object.userData = userData;
  }
}

function modelStateKey(source) {
  const parts = [];
  source.traverse((child) => {
    parts.push(
      child.name,
      child.visible ? 1 : 0,
      child.position.x.toFixed(4),
      child.position.y.toFixed(4),
      child.position.z.toFixed(4),
    );
  });
  return parts.join('|');
}

/** Number of preview renderers that are active. Tests use this value. */
export function previewCanvasCount() {
  return document.querySelectorAll('[data-workshop-preview-canvas]').length;
}
