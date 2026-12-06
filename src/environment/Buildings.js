import * as THREE from 'three';
import { makeRng } from './rng.js';
import { addStaticBoxes } from './staticBoxes.js';
import { terrainHeight } from './terrainHeight.js';

const CONCRETE = new THREE.MeshStandardMaterial({ color: 0x9a9186, roughness: 0.92, metalness: 0.02 });
const STAIN = new THREE.MeshStandardMaterial({ color: 0x6e655c, roughness: 0.95 });

export class Buildings {
  constructor(physics) {
    this.group = new THREE.Group();
    this.group.name = 'buildings';
    this.physics = physics;
    this.addOverpass();
    this.scatter(makeRng(904));
  }

  addOverpass() {
    const z = 78;
    const ground = terrainHeight(0, z);
    const root = new THREE.Group();
    root.position.set(0, ground, z);
    this.group.add(root);

    const deckY = 5.35;
    addStaticBoxes(this.physics, root, CONCRETE, [
      { size: [18, 0.55, 7.5], pos: [0, deckY, 0] },
      { size: [0.8, 5.1, 0.8], pos: [-6.6, 2.55, -2.2] },
      { size: [0.8, 5.1, 0.8], pos: [6.6, 2.55, -2.2] },
      { size: [0.8, 3.2, 0.8], pos: [-6.6, 1.6, 2.2], material: STAIN },
      { size: [0.8, 5.1, 0.8], pos: [6.6, 2.55, 2.2] },
      { size: [2.4, 0.45, 1.6], pos: [-4.2, 0.3, 3.4], material: STAIN },
      { size: [1.2, 0.7, 1.1], pos: [-5.4, 0.7, 4.1], rot: [0.4, 0.2, 0.6], material: STAIN },
    ]);
  }

  scatter(rng) {
    const spots = [];
    let guard = 0;
    while (spots.length < 6 && guard < 200) {
      guard += 1;
      const x = (rng() - 0.5) * 340;
      const z = (rng() - 0.5) * 340;
      const clearOfRoad = Math.abs(x) > 22 && Math.abs(x) < 150;
      const clearOfStart = Math.hypot(x, z) > 28;
      const clearOfBridge = Math.hypot(x, z - 78) > 24;
      const crowded = spots.some((spot) => Math.hypot(spot.x - x, spot.z - z) < 28);
      if (!clearOfRoad || !clearOfStart || !clearOfBridge || crowded) continue;
      spots.push({ x, z });
      this.addRuin(x, z, rng);
    }
  }

  addRuin(x, z, rng) {
    const width = 5 + rng() * 6;
    const depth = 4 + rng() * 5;
    const wall = 2.4 + rng() * 2.6;
    const root = new THREE.Group();
    root.position.set(x, terrainHeight(x, z), z);
    root.rotation.y = rng() * Math.PI * 2;
    this.group.add(root);

    addStaticBoxes(this.physics, root, CONCRETE, [
      { size: [width, 0.22, depth], pos: [0, 0.11, 0] },
      { size: [0.28, wall, depth], pos: [-width / 2, wall / 2, 0] },
      { size: [0.28, wall * 0.42, depth * 0.65], pos: [width / 2, wall * 0.21, depth * 0.1], material: STAIN },
      { size: [width, wall * 0.75, 0.28], pos: [0, wall * 0.38, -depth / 2] },
      { size: [1.4, 0.25, 1.8], pos: [width * 0.15, 0.4, depth * 0.2], rot: [0.7, 0.2, 0.15], material: STAIN },
    ]);
  }
}
