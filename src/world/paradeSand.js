import * as THREE from 'three';
import { DENSE_SAND_METRES, loadDenseSandTextures } from '../environment/denseSandMaterial.js';
import { terrainHeight } from '../environment/terrainHeight.js';
import { PLACEMENTS } from './fortSableLayout.js';

export { DENSE_SAND_METRES };

const GRID_STEP = 0.55;
const SURFACE_LIFT = 0.018;

function paradeRecord() {
  const parade = PLACEMENTS.find((record) => record.id === 'parade');
  if (!parade) throw new Error('The parade ground placement is missing.');
  return parade;
}

function buildParadeGeometry(parade) {
  const width = parade.size.x;
  const depth = parade.size.z;
  const minX = parade.position.x - width / 2;
  const minZ = parade.position.z - depth / 2;
  const cols = Math.max(2, Math.round(width / GRID_STEP) + 1);
  const rows = Math.max(2, Math.round(depth / GRID_STEP) + 1);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let row = 0; row < rows; row++) {
    const z = minZ + (row / (rows - 1)) * depth;
    for (let col = 0; col < cols; col++) {
      const x = minX + (col / (cols - 1)) * width;
      positions.push(x, terrainHeight(x, z) + SURFACE_LIFT, z);
      uvs.push(x / DENSE_SAND_METRES, z / DENSE_SAND_METRES);
    }
  }

  for (let row = 0; row < rows - 1; row++) {
    for (let col = 0; col < cols - 1; col++) {
      const i = row * cols + col;
      indices.push(i, i + cols, i + 1, i + 1, i + cols, i + cols + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeTangents();
  return geometry;
}

/** Cover the parade ground with the Dense Sand test material. Terrain, roads, and collision stay unchanged. */
export async function loadParadeSand() {
  const textures = await loadDenseSandTextures();
  const material = new THREE.MeshStandardMaterial({
    map: textures.map,
    normalMap: textures.normalMap,
    roughnessMap: textures.roughnessMap,
    aoMap: textures.aoMap,
    aoMapIntensity: 0.7,
    displacementMap: textures.displacementMap,
    displacementScale: 0.028,
    displacementBias: -0.014,
    roughness: 1,
    metalness: 0,
    normalScale: new THREE.Vector2(1, 1),
  });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -2;

  const mesh = new THREE.Mesh(buildParadeGeometry(paradeRecord()), material);
  mesh.name = 'parade-dense-sand';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}
