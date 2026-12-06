import * as THREE from 'three';
import { ROAD_HALF_WIDTH, WORLD_SIZE, terrainHeight } from './terrainHeight.js';
import { addStaticBoxes } from './staticBoxes.js';

function roadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;

  context.fillStyle = '#3c3934';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3500; i += 1) {
    const shade = 48 + Math.random() * 36;
    context.fillStyle = `rgba(${shade}, ${shade - 4}, ${shade - 8}, 0.28)`;
    context.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  context.globalAlpha = 0.5;
  context.fillStyle = '#cbb892';
  context.fillRect(12, 0, 5, 256);
  context.fillRect(239, 0, 5, 256);
  context.globalAlpha = 0.72;
  context.fillStyle = '#ddd4c6';
  context.fillRect(122, 18, 12, 118);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class Roads {
  constructor(physics) {
    this.group = new THREE.Group();
    this.group.name = 'roads';
    this.buildSurface();
    this.buildPosts(physics);
    this.buildBarriers(physics);
  }

  buildSurface() {
    const texture = roadTexture();
    const half = ROAD_HALF_WIDTH;
    const length = WORLD_SIZE - 36;
    const step = 4;
    const count = Math.floor(length / step);
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= count; i += 1) {
      const z = -length / 2 + i * step;
      const left = terrainHeight(-half, z) + 0.025;
      const right = terrainHeight(half, z) + 0.025;
      positions.push(-half, left, z, half, right, z);
      const v = (i * step) / 8;
      uvs.push(0, v, 1, v);
    }

    for (let i = 0; i < count; i += 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const normals = geometry.attributes.normal;
    let facing = 0;
    for (let i = 0; i < normals.count; i += Math.ceil(normals.count / 8)) facing += normals.getY(i);
    if (facing < 0) {
      for (let i = 0; i < indices.length; i += 3) {
        const swap = indices[i];
        indices[i] = indices[i + 2];
        indices[i + 2] = swap;
      }
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
    }

    const material = new THREE.MeshStandardMaterial({
      map: texture || null,
      color: texture ? 0xffffff : 0x3c3934,
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.name = 'highway';
    this.group.add(mesh);
  }

  buildPosts(physics) {
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8d867c, roughness: 0.9 });
    for (let z = -180; z <= 180; z += 28) {
      for (const side of [-1, 1]) {
        const noise = Math.abs(Math.sin(z * 0.17 + side * 2.3));
        if (noise < 0.28) continue;
        const x = side * (ROAD_HALF_WIDTH + 1.1);
        const root = new THREE.Group();
        root.position.set(x, terrainHeight(x, z), z);
        if (noise > 0.86) root.rotation.z = side * 1.15;
        this.group.add(root);
        const fallen = noise > 0.86;
        addStaticBoxes(physics, root, concrete, [
          {
            size: fallen ? [0.18, 0.18, 1.5] : [0.18, 1.15, 0.18],
            pos: fallen ? [0, 0.16, 0] : [0, 0.58, 0],
          },
        ]);
      }
    }
  }

  buildBarriers(physics) {
    const concrete = new THREE.MeshStandardMaterial({ color: 0xa39b90, roughness: 0.88 });
    const barriers = [
      { x: -4.2, z: 46, yaw: 0.35 },
      { x: 3.4, z: 128, yaw: -0.25 },
      { x: 4.6, z: -36, yaw: 0.15 },
      { x: -1.4, z: 168, yaw: 0.9 },
    ];

    for (const barrier of barriers) {
      const root = new THREE.Group();
      root.position.set(barrier.x, terrainHeight(barrier.x, barrier.z), barrier.z);
      root.rotation.y = barrier.yaw;
      this.group.add(root);
      addStaticBoxes(physics, root, concrete, [
        { size: [0.55, 0.72, 2.1], pos: [0, 0.36, 0], friction: 0.7 },
      ]);
    }
  }
}
