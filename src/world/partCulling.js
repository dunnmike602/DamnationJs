import * as THREE from 'three';

/**
 * Detail tiers. A mesh is hidden when it is farther than `radius * ratio` from the camera.
 * The ratio is the angular size limit: a mesh of radius r at distance r * ratio covers a
 * radius of about 935 / ratio pixels at 1080 p with a 60 degree field of view.
 * normal: 400 gives about 2.3 px. low: 150 gives about 6 px.
 */
export const PART_CULL_RATIO = Object.freeze({
  normal: 400,
  low: 150,
});

/** Distance in metres the camera must move before the parts are tested again. */
const MOVE_STEP = 0.75;
/** A mesh shows again when it is this fraction inside its hide distance. This stops flicker. */
const SHOW_MARGIN = 0.9;

/**
 * Hides small parts of detailed models when they are too far away to see.
 * The Fort Sable models are made of many small textured meshes. Each mesh is one draw call
 * even when it covers about two pixels.
 *
 * Only meshes that are registered are managed. The culler hides a mesh by setting
 * `visible` to false, and it shows only the meshes that it hid.
 */
export class PartCuller {
  constructor() {
    /** @type {THREE.Mesh[]} */
    this.meshes = [];
    /** @type {Float32Array} x, y, z, radius for each mesh. */
    this.spheres = new Float32Array(0);
    /** @type {Uint8Array} 1 when this culler hid the mesh. */
    this.hidden = new Uint8Array(0);
    this.ratio = PART_CULL_RATIO.normal;
    this.enabled = true;
    this.lastX = Number.NaN;
    this.lastY = Number.NaN;
    this.lastZ = Number.NaN;
    this.dirty = true;
  }

  /**
   * Register the static meshes below `root`.
   * @param {THREE.Object3D} root
   * @param {(mesh: THREE.Mesh) => boolean} [accept]  Return false to keep a mesh out.
   * @returns {number} Number of registered meshes.
   */
  add(root, accept = () => true) {
    if (!root) return 0;
    root.updateWorldMatrix(true, true);
    const found = [];
    const center = new THREE.Vector3();
    root.traverse((child) => {
      const mesh = /** @type {THREE.Mesh} */ (child);
      if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh) return;
      if (!mesh.geometry || !accept(mesh)) return;
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const sphere = mesh.geometry.boundingSphere;
      if (!sphere) return;
      center.copy(sphere.center).applyMatrix4(mesh.matrixWorld);
      found.push({
        mesh,
        x: center.x,
        y: center.y,
        z: center.z,
        radius: Math.max(sphere.radius * mesh.matrixWorld.getMaxScaleOnAxis(), 0.001),
      });
    });
    if (!found.length) return 0;

    const total = this.meshes.length + found.length;
    const spheres = new Float32Array(total * 4);
    spheres.set(this.spheres);
    const hidden = new Uint8Array(total);
    hidden.set(this.hidden);
    let at = this.meshes.length;
    for (const entry of found) {
      this.meshes.push(entry.mesh);
      spheres[at * 4] = entry.x;
      spheres[at * 4 + 1] = entry.y;
      spheres[at * 4 + 2] = entry.z;
      spheres[at * 4 + 3] = entry.radius;
      at += 1;
    }
    this.spheres = spheres;
    this.hidden = hidden;
    this.dirty = true;
    return found.length;
  }

  /**
   * @param {'normal' | 'low'} tier
   */
  setTier(tier) {
    const ratio = PART_CULL_RATIO[tier === 'low' ? 'low' : 'normal'];
    if (ratio === this.ratio) return;
    this.ratio = ratio;
    this.dirty = true;
  }

  /** @param {boolean} on */
  setEnabled(on) {
    const next = !!on;
    if (next === this.enabled) return;
    this.enabled = next;
    if (!next) this.showAll();
    this.dirty = true;
  }

  /** Show every mesh that this culler hid. */
  showAll() {
    for (let i = 0; i < this.meshes.length; i += 1) {
      if (this.hidden[i]) {
        this.meshes[i].visible = true;
        this.hidden[i] = 0;
      }
    }
  }

  /**
   * @param {{ x: number, y: number, z: number }} camera  Camera position.
   * @returns {boolean} true when the parts were tested.
   */
  update(camera) {
    if (!this.enabled || !this.meshes.length) return false;
    const moved = Math.hypot(camera.x - this.lastX, camera.y - this.lastY, camera.z - this.lastZ);
    if (!this.dirty && moved < MOVE_STEP) return false;
    this.dirty = false;
    this.lastX = camera.x;
    this.lastY = camera.y;
    this.lastZ = camera.z;

    const { spheres, hidden, meshes, ratio } = this;
    for (let i = 0; i < meshes.length; i += 1) {
      const at = i * 4;
      const dx = spheres[at] - camera.x;
      const dy = spheres[at + 1] - camera.y;
      const dz = spheres[at + 2] - camera.z;
      const far = spheres[at + 3] * ratio;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      if (hidden[i]) {
        const near = far * SHOW_MARGIN;
        if (distanceSq < near * near) {
          meshes[i].visible = true;
          hidden[i] = 0;
        }
      } else if (distanceSq > far * far && meshes[i].visible) {
        meshes[i].visible = false;
        hidden[i] = 1;
      }
    }
    return true;
  }

  /** Number of meshes that this culler hides now. */
  get hiddenCount() {
    let count = 0;
    for (let i = 0; i < this.hidden.length; i += 1) count += this.hidden[i];
    return count;
  }
}
