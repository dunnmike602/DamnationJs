import * as THREE from 'three';
import { makeRng } from './rng.js';
import { addStaticBoxes } from './staticBoxes.js';
import { terrainHeight } from './terrainHeight.js';

const ROCK = new THREE.MeshStandardMaterial({ color: 0x7c7368, roughness: 0.96, metalness: 0.04 });
const RUST = new THREE.MeshStandardMaterial({ color: 0x7a4632, roughness: 0.88, metalness: 0.08 });
const CHAR = new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 0.8, metalness: 0.18 });

export class Props {
  constructor(physics) {
    this.group = new THREE.Group();
    this.group.name = 'props';
    this.physics = physics;
    this.occupied = [];
    this.addWreck(0.6, 24, 0.15, 0.08, 0.05);
    this.addWreck(-3.2, 52, 2.4, 0.2, -0.35);
    this.scatterRocks(makeRng(1204));
    this.scatterWrecks(makeRng(441));
  }

  claim(x, z, radius) {
    const hit = this.occupied.some((spot) => Math.hypot(spot.x - x, spot.z - z) < spot.radius + radius);
    if (hit) return false;
    this.occupied.push({ x, z, radius });
    return true;
  }

  blocked(x, z) {
    if (Math.hypot(x, z) < 14) return true;
    if (Math.abs(z - 78) < 16 && Math.abs(x) < 12) return true;
    return false;
  }

  scatterRocks(rng) {
    const geometry = new THREE.DodecahedronGeometry(1, 0);
    let placed = 0;
    let guard = 0;
    while (placed < 32 && guard < 500) {
      guard += 1;
      const x = (rng() - 0.5) * 360;
      const z = (rng() - 0.5) * 360;
      if (Math.abs(x) < 9.5 || this.blocked(x, z)) continue;
      const sx = 0.45 + rng() * 1.5;
      const sy = 0.35 + rng() * 1.15;
      const sz = 0.45 + rng() * 1.35;
      if (!this.claim(x, z, Math.max(sx, sy, sz) + 1)) continue;
      this.addRock(geometry, x, z, sx, sy, sz, rng);
      placed += 1;
    }
  }

  addRock(geometry, x, z, sx, sy, sz, rng) {
    const { RAPIER, world } = this.physics;
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 6, rng() * 6, rng() * 6));
    const mesh = new THREE.Mesh(geometry, ROCK);
    mesh.scale.set(sx, sy, sz);
    mesh.quaternion.copy(rotation);
    mesh.position.set(x, terrainHeight(x, z) + sy * 0.72, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const position = geometry.attributes.position;
    const vertex = new THREE.Vector3();
    const verts = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) {
      vertex.fromBufferAttribute(position, i);
      vertex.x *= sx;
      vertex.y *= sy;
      vertex.z *= sz;
      vertex.applyQuaternion(rotation);
      verts[i * 3] = vertex.x;
      verts[i * 3 + 1] = vertex.y;
      verts[i * 3 + 2] = vertex.z;
    }

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(mesh.position.x, mesh.position.y, mesh.position.z),
    );
    const hull = RAPIER.ColliderDesc.convexHull(verts);
    const desc = hull || RAPIER.ColliderDesc.ball(Math.max(sx, sy, sz));
    desc.setFriction(0.9).setRestitution(0.04);
    world.createCollider(desc, body);
  }

  scatterWrecks(rng) {
    let placed = 0;
    let guard = 0;
    while (placed < 7 && guard < 300) {
      guard += 1;
      const x = (rng() - 0.5) * 18;
      const z = (rng() - 0.5) * 360;
      if (Math.abs(x) < 1.2 || Math.abs(z) < 18 || this.blocked(x, z)) continue;
      if (!this.claim(x, z, 4)) continue;
      this.addWreck(x, z, rng() * Math.PI * 2, (rng() - 0.5) * 0.25, (rng() - 0.5) * 0.4, rng() > 0.45);
      placed += 1;
    }
  }

  addWreck(x, z, yaw, pitch, roll, withCab = true) {
    const root = new THREE.Group();
    root.position.set(x, terrainHeight(x, z), z);
    root.rotation.set(pitch, yaw, roll);
    this.group.add(root);
    this.claim(x, z, 4);

    const parts = [
      { size: [1.7, 0.55, 3.8], pos: [0, 0.4, 0], material: RUST },
      { size: [1.55, 0.28, 1.5], pos: [0, 0.72, -0.7], material: CHAR },
    ];
    if (withCab) {
      parts.push({ size: [1.5, 0.7, 1.35], pos: [0, 0.95, 0.85], material: RUST });
      parts.push({ size: [1.25, 0.4, 0.06], pos: [0, 1.05, 1.5], material: CHAR });
    }
    addStaticBoxes(this.physics, root, RUST, parts, 'metal');
  }
}
