import * as THREE from 'three';
import { MAP_RENDER_CONFIG } from './MapConfiguration.js';

/**
 * Top-down orthographic camera for shared map rendering.
 * World Y is up; the camera looks down −Y onto the XZ plane.
 */
export class MapCamera {
  /**
   * @param {Partial<typeof MAP_RENDER_CONFIG>} [config]
   */
  constructor(config = {}) {
    this.config = { ...MAP_RENDER_CONFIG, ...config };
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, this.config.near, this.config.far);
    this.camera.layers.disable(1);
    this.halfExtent = this.config.halfExtent ?? this.config.localHalfExtent ?? 130;
    this.centerX = 0;
    this.centerZ = 0;
    this.heading = 0;
    /** @type {'northUp' | 'playerUp'} */
    this.orientation = 'northUp';
    this.applyFrustum();
  }

  /**
   * @param {number} halfExtent  World metres from centre to ortho edge
   */
  setHalfExtent(halfExtent) {
    this.halfExtent = Math.max(8, halfExtent);
    this.applyFrustum();
  }

  /**
   * @param {number} x
   * @param {number} z
   */
  setCenter(x, z) {
    this.centerX = x;
    this.centerZ = z;
    this.applyPose();
  }

  /**
   * @param {number} heading  Radians, 0 = +Z world forward
   */
  setHeading(heading) {
    this.heading = Number.isFinite(heading) ? heading : 0;
    this.applyPose();
  }

  /**
   * @param {'northUp' | 'playerUp'} mode
   */
  setOrientation(mode) {
    this.orientation = mode === 'playerUp' ? 'playerUp' : 'northUp';
    this.applyPose();
  }

  applyFrustum() {
    const h = this.halfExtent;
    // Keep left < right so the projection stays right-handed. A mirrored frustum
    // reverses triangle winding, and FrontSide ground is then culled from the capture.
    // lookAt with up +Z puts world +X on the left; the capture blit mirrors X.
    this.camera.left = -h;
    this.camera.right = h;
    this.camera.top = h;
    this.camera.bottom = -h;
    this.camera.near = this.config.near;
    this.camera.far = this.config.far;
    this.camera.updateProjectionMatrix();
    this.applyPose();
  }

  applyPose() {
    const y = this.config.cameraHeight;
    this.camera.position.set(this.centerX, y, this.centerZ);
    // up (0,0,1) + X-mirrored frustum: +Z (north) at screen top, +X at screen right.
    if (this.orientation === 'playerUp') {
      const cos = Math.cos(this.heading);
      const sin = Math.sin(this.heading);
      this.camera.up.set(sin, 0, cos);
    } else {
      this.camera.up.set(0, 0, 1);
    }
    this.camera.lookAt(this.centerX, 0, this.centerZ);
    this.camera.updateMatrixWorld(true);
  }
}
