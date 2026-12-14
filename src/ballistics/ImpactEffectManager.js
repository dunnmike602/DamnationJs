import * as THREE from 'three';

const EFFECT_COLORS = {
  concrete: 0xc4b8a8,
  tarmac: 0x4a4640,
  metal: 0xffe6a0,
  sand: 0xd2b48c,
  vegetation: 0x6a9a4a,
  impact: 0xdddddd,
};

/**
 * Lightweight particle bursts keyed by material effect id.
 * Independent of Rapier / Gun velocity math.
 */
export class ImpactEffectManager {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'impactEffects';
    /** @type {{ mesh: THREE.Points, life: number, maxLife: number, velocities: Float32Array }[]} */
    this.active = [];
    this.pool = [];
  }

  mount(scene) {
    if (!scene || this.root.parent === scene) return;
    scene.add(this.root);
  }

  /**
   * @param {string} effectId
   * @param {import('three').Vector3} point
   * @param {import('three').Vector3} normal
   */
  spawn(effectId, point, normal) {
    const id = EFFECT_COLORS[effectId] != null ? effectId : 'impact';
    const color = EFFECT_COLORS[id];
    const count = id === 'metal' ? 14 : id === 'sand' ? 18 : 12;
    let entry = this.pool.pop();
    if (!entry) {
      const positions = new Float32Array(count * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        color,
        size: 0.08,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        sizeAttenuation: true,
      });
      const mesh = new THREE.Points(geometry, material);
      mesh.frustumCulled = false;
      entry = {
        mesh,
        life: 0,
        maxLife: 0.35,
        velocities: new Float32Array(count * 3),
        count,
      };
    } else {
      entry.mesh.material.color.setHex(color);
    }

    const n = normal?.lengthSq?.() > 1e-8 ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const positions = entry.mesh.geometry.attributes.position.array;
    for (let i = 0; i < entry.count; i += 1) {
      positions[i * 3] = point.x;
      positions[i * 3 + 1] = point.y;
      positions[i * 3 + 2] = point.z;
      const spread = 0.55 + Math.random() * 1.4;
      entry.velocities[i * 3] = n.x * spread + (Math.random() - 0.5) * 1.2;
      entry.velocities[i * 3 + 1] = n.y * spread + Math.random() * 1.6;
      entry.velocities[i * 3 + 2] = n.z * spread + (Math.random() - 0.5) * 1.2;
    }
    entry.mesh.geometry.attributes.position.needsUpdate = true;
    entry.mesh.material.opacity = 0.95;
    entry.life = 0;
    entry.maxLife = id === 'sand' ? 0.45 : 0.32;
    entry.mesh.visible = true;
    if (!entry.mesh.parent) this.root.add(entry.mesh);
    this.active.push(entry);
  }

  /** @param {number} dt */
  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i -= 1) {
      const entry = this.active[i];
      entry.life += dt;
      const t = entry.life / entry.maxLife;
      const positions = entry.mesh.geometry.attributes.position.array;
      for (let p = 0; p < entry.count; p += 1) {
        positions[p * 3] += entry.velocities[p * 3] * dt;
        positions[p * 3 + 1] += entry.velocities[p * 3 + 1] * dt;
        positions[p * 3 + 2] += entry.velocities[p * 3 + 2] * dt;
        entry.velocities[p * 3 + 1] -= 9.81 * 0.35 * dt;
      }
      entry.mesh.geometry.attributes.position.needsUpdate = true;
      entry.mesh.material.opacity = Math.max(0, 1 - t);
      if (entry.life >= entry.maxLife) {
        entry.mesh.visible = false;
        this.active.splice(i, 1);
        this.pool.push(entry);
      }
    }
  }
}

export const impactEffectManager = new ImpactEffectManager();
