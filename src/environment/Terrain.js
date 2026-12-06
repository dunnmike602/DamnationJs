import * as THREE from 'three';
import { WORLD_SIZE, terrainHeight } from './terrainHeight.js';

const SEGMENTS = 200;

export class Terrain {
  constructor(physics) {
    const { RAPIER, world } = physics;
    const verts = SEGMENTS + 1;
    const positions = new Float32Array(verts * verts * 3);
    const colors = new Float32Array(verts * verts * 3);
    const heights = new Float32Array(verts * verts);
    const color = new THREE.Color();
    const indices = [];

    for (let col = 0; col <= SEGMENTS; col += 1) {
      for (let row = 0; row <= SEGMENTS; row += 1) {
        const x = (col / SEGMENTS - 0.5) * WORLD_SIZE;
        const z = (row / SEGMENTS - 0.5) * WORLD_SIZE;
        const y = terrainHeight(x, z);
        const index = col * verts + row;
        heights[index] = y;
        positions[index * 3] = x;
        positions[index * 3 + 1] = y;
        positions[index * 3 + 2] = z;

        const grit = Math.sin(x * 0.31 + z * 0.17) * 0.03;
        const shade = 0.4 + y * 0.025 + grit;
        color.setHSL(0.08, 0.38, Math.min(Math.max(shade, 0.28), 0.58));
        colors[index * 3] = color.r;
        colors[index * 3 + 1] = color.g;
        colors[index * 3 + 2] = color.b;
      }
    }

    for (let col = 0; col < SEGMENTS; col += 1) {
      for (let row = 0; row < SEGMENTS; row += 1) {
        const a = col * verts + row;
        const b = a + verts;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }),
    );
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';

    world.createCollider(
      RAPIER.ColliderDesc.heightfield(
        SEGMENTS,
        SEGMENTS,
        heights,
        { x: WORLD_SIZE, y: 1, z: WORLD_SIZE },
        RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES,
      ).setFriction(1.05).setRestitution(0),
    );

    const half = WORLD_SIZE / 2;
    const wallHeight = 8;
    const thickness = 2;
    const walls = [
      { x: half, z: 0, hx: thickness, hz: half },
      { x: -half, z: 0, hx: thickness, hz: half },
      { x: 0, z: half, hx: half, hz: thickness },
      { x: 0, z: -half, hx: half, hz: thickness },
    ];
    for (const wall of walls) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(wall.hx, wallHeight / 2, wall.hz)
          .setTranslation(wall.x, wallHeight / 2, wall.z)
          .setFriction(0.6),
      );
    }
  }
}
