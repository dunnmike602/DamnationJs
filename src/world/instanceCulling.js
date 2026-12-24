import { DynamicDrawUsage, InstancedMesh, Matrix4, Vector3 } from 'three';

/** Distance in metres the camera must move before the instances are sorted again. */
const MOVE_STEP = 4;

/**
 * Draws only the instances that are near enough to see, and a simpler shape for the farther ones.
 * One InstancedMesh is a single draw call, so without this every rock of the square is drawn
 * at full detail from everywhere.
 */
export class InstanceCuller {
  constructor() {
    this.entries = [];
    this.last = null;
    this.suspended = false;
  }

  /**
   * @param {InstancedMesh} mesh  Its matrices must be final. Add it to its parent first.
   * @param {object} options
   * @param {number} options.ratio  An instance is hidden beyond its radius times this number.
   * @param {import('three').BufferGeometry} [options.farGeometry]  Simpler shape.
   * @param {number} [options.farRatio]  The simpler shape is used beyond the radius times this number.
   */
  add(mesh, { ratio, farGeometry = null, farRatio = Infinity }) {
    let far = null;
    if (farGeometry) {
      far = new InstancedMesh(farGeometry, mesh.material, mesh.count);
      far.name = `${mesh.name}-far`;
      far.castShadow = mesh.castShadow;
      far.receiveShadow = mesh.receiveShadow;
      far.boundingSphere = mesh.boundingSphere.clone();
      far.instanceMatrix.setUsage(DynamicDrawUsage);
      far.count = 0;
      far.visible = false;
      far.userData.designIgnore = true;
      mesh.parent.add(far);
    }
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const entry = { mesh, far, farRatio, ratio, total: mesh.count, matrices: null, spheres: null };
    this.read(entry);
    this.entries.push(entry);
    this.last = null;
  }

  /** Take the matrices of the mesh as the full list. */
  read(entry) {
    const { mesh, total } = entry;
    entry.matrices = mesh.instanceMatrix.array.slice(0, total * 16);
    entry.spheres = new Float32Array(total * 4);
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const { center, radius } = mesh.geometry.boundingSphere;
    const matrix = new Matrix4();
    const point = new Vector3();
    for (let i = 0; i < total; i += 1) {
      matrix.fromArray(entry.matrices, i * 16);
      point.copy(center).applyMatrix4(matrix);
      entry.spheres.set([point.x, point.y, point.z, radius * matrix.getMaxScaleOnAxis()], i * 4);
    }
  }

  /**
   * Design Mode edits instances by their number, so it needs the full list in its first order.
   * @param {boolean} on
   */
  setSuspended(on) {
    if (this.suspended === on) return;
    this.suspended = on;
    this.last = null;
    for (const entry of this.entries) {
      const { mesh, far, total } = entry;
      if (!on) {
        this.read(entry);
        continue;
      }
      mesh.instanceMatrix.array.set(entry.matrices);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.count = total;
      mesh.visible = true;
      if (far) far.visible = false;
    }
  }

  /** @param {{ x: number, y: number, z: number }} camera */
  update(camera) {
    if (this.suspended) return;
    const { last } = this;
    if (last && Math.hypot(camera.x - last.x, camera.y - last.y, camera.z - last.z) < MOVE_STEP) return;
    this.last = { x: camera.x, y: camera.y, z: camera.z };
    for (const { mesh, far, farRatio, ratio, total, matrices, spheres } of this.entries) {
      const nearArray = mesh.instanceMatrix.array;
      const farArray = far?.instanceMatrix.array;
      let nearCount = 0;
      let farCount = 0;
      for (let i = 0; i < total; i += 1) {
        const at = i * 4;
        const distance = Math.hypot(
          spheres[at] - camera.x, spheres[at + 1] - camera.y, spheres[at + 2] - camera.z,
        );
        if (distance > spheres[at + 3] * ratio) continue;
        const useFar = far && distance > spheres[at + 3] * farRatio;
        const target = useFar ? farArray : nearArray;
        const slot = (useFar ? farCount++ : nearCount++) * 16;
        for (let k = 0; k < 16; k += 1) target[slot + k] = matrices[i * 16 + k];
      }
      mesh.count = nearCount;
      mesh.visible = nearCount > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (!far) continue;
      far.count = farCount;
      far.visible = farCount > 0;
      far.instanceMatrix.needsUpdate = true;
    }
  }
}
