import * as THREE from 'three';
import { paintGround } from './groundColor.js';
import { terrainHeight } from './terrainHeight.js';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { BUILDING_GROUPS, GROUND_GROUPS, WorldTag } from '../world/CollisionProtocol.js';

const STEP = 4;

export class Terrain {
  constructor(physics, bounds) {
    const { RAPIER, world } = physics;
    const spanX = bounds.maxX - bounds.minX;
    const spanZ = bounds.maxZ - bounds.minZ;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerZ = (bounds.minZ + bounds.maxZ) / 2;
    const segX = Math.max(1, Math.round(spanX / STEP));
    const segZ = Math.max(1, Math.round(spanZ / STEP));
    const rows = segZ + 1;
    const positions = new Float32Array((segX + 1) * rows * 3);
    const colors = new Float32Array((segX + 1) * rows * 3);
    const color = new THREE.Color();
    const indices = [];
    const heights = new Float32Array((segX + 1) * rows);

    for (let col = 0; col <= segX; col += 1) {
      for (let row = 0; row <= segZ; row += 1) {
        const x = bounds.minX + (col / segX) * spanX;
        const z = bounds.minZ + (row / segZ) * spanZ;
        const y = terrainHeight(x, z);
        const index = col * rows + row;
        positions[index * 3] = x;
        positions[index * 3 + 1] = y;
        positions[index * 3 + 2] = z;
        heights[index] = y;
        paintGround(x, z, color);
        colors[index * 3] = color.r;
        colors[index * 3 + 1] = color.g;
        colors[index * 3 + 2] = color.b;
      }
    }

    for (let col = 0; col < segX; col += 1) {
      for (let row = 0; row < segZ; row += 1) {
        const a = col * rows + row;
        const b = a + rows;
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

    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.heightfield(
        segZ,
        segX,
        heights,
        { x: spanX, y: 1, z: spanZ },
        RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES,
      )
        .setTranslation(centerX, 0, centerZ)
        .setFriction(1.05)
        .setRestitution(0)
        .setCollisionGroups(GROUND_GROUPS)
        .setSolverGroups(GROUND_GROUPS),
      groundBody,
    );
    materialRegistry.registerBody(groundBody.handle, 'sand');
    this.body = groundBody;

    const wallHeight = 36;
    const thickness = 2;
    const walls = [
      { x: bounds.maxX, z: centerZ, hx: thickness, hz: spanZ / 2 },
      { x: bounds.minX, z: centerZ, hx: thickness, hz: spanZ / 2 },
      { x: centerX, z: bounds.maxZ, hx: spanX / 2, hz: thickness },
      { x: centerX, z: bounds.minZ, hx: spanX / 2, hz: thickness },
    ];
    const wallBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // Playable-area skirt walls: absorb bullet ammo (no ricochet back into the map).
    materialRegistry.registerBody(wallBody.handle, 'absorption', [WorldTag.BUILDING]);
    for (const wall of walls) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(wall.hx, wallHeight / 2, wall.hz)
          .setTranslation(wall.x, wallHeight / 2, wall.z)
          .setFriction(0.6)
          .setCollisionGroups(BUILDING_GROUPS)
          .setSolverGroups(BUILDING_GROUPS),
        wallBody,
      );
    }
  }
}
