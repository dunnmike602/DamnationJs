import * as THREE from 'three';
import { makeRng } from '../environment/rng.js';
import { addStaticBoxes } from '../environment/staticBoxes.js';
import { districtById } from './districts.js';
import { chunkBounds } from './chunks.js';

const CONCRETE = new THREE.MeshStandardMaterial({ color: 0x9a9186, roughness: 0.92, metalness: 0.02 });
const STAIN = new THREE.MeshStandardMaterial({ color: 0x6e655c, roughness: 0.95 });
const ROAD = new THREE.MeshStandardMaterial({ color: 0x3c3934, roughness: 0.96, metalness: 0.02 });
const CRATE = new THREE.MeshStandardMaterial({ color: 0x6a4a32, roughness: 0.88, metalness: 0.04 });
const DEBRIS = new THREE.MeshStandardMaterial({ color: 0x5c534c, roughness: 0.94, metalness: 0.02 });
const DEBRIS_GEO = new THREE.BoxGeometry(1, 1, 1);

export const CRATE_ID = 'the-alley/cache/crate';
const CRATE_POINT = { x: 560, y: 0.55, z: -40 };

export const FOOTPRINTS = [
  { minX: 236, maxX: 724, minZ: -9, maxZ: 9 },
  { minX: 256, maxX: 270, minZ: 12, maxZ: 20 },
  { minX: 256, maxX: 270, minZ: -20, maxZ: -12 },
  { minX: 340, maxX: 386, minZ: 12, maxZ: 36 },
  { minX: 410, maxX: 452, minZ: -36, maxZ: -12 },
  { minX: 544, maxX: 576, minZ: -50, maxZ: -22 },
  { minX: 620, maxX: 662, minZ: 16, maxZ: 40 },
];

export function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function covered(x, z, footprints = FOOTPRINTS) {
  return footprints.some((box) => x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ);
}

export function scatterInChunk(key) {
  const bounds = chunkBounds(key);
  const alley = districtById('the-alley');
  const rng = makeRng(hashString(`the-alley:${key}`));
  const pieces = [];
  for (let i = 0; i < 4; i += 1) {
    const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
    const z = bounds.minZ + rng() * (bounds.maxZ - bounds.minZ);
    const yaw = rng() * Math.PI;
    const scale = 0.35 + rng() * 0.55;
    const inside = alley && x >= alley.minX + 6 && x < alley.maxX - 6 && z >= alley.minZ + 6 && z < alley.maxZ - 6;
    if (!inside || covered(x, z)) continue;
    pieces.push({ x, z, yaw, scale });
  }
  return pieces;
}

function addBuilding(parent, physics, x, z, parts) {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  const body = addStaticBoxes(physics, root, CONCRETE, parts);
  parent.add(root);
  return body;
}

function chunkBuildings(key) {
  const buildings = [
    {
      key: chunkKey(262, 16),
      x: 262,
      z: 16,
      parts: [{ size: [1.6, 4.6, 1.6], pos: [0, 2.3, 0] }],
    },
    {
      key: chunkKey(262, -16),
      x: 262,
      z: -16,
      parts: [{ size: [1.6, 4.6, 1.6], pos: [0, 2.3, 0] }],
    },
    {
      key: chunkKey(360, 24),
      x: 360,
      z: 24,
      parts: [
        { size: [24, 0.3, 14], pos: [0, 0.15, 0] },
        { size: [0.45, 6.2, 14], pos: [-11.8, 3.2, 0] },
        { size: [0.45, 6.2, 14], pos: [11.8, 3.2, 0], material: STAIN },
        { size: [24, 6.2, 0.45], pos: [0, 3.2, -6.8] },
        { size: [24, 0.35, 14], pos: [0, 6.3, 0] },
      ],
    },
    {
      key: chunkKey(430, -24),
      x: 430,
      z: -24,
      parts: [
        { size: [18, 0.3, 12], pos: [0, 0.15, 0] },
        { size: [0.4, 4.2, 12], pos: [-8.8, 2.2, 0] },
        { size: [18, 4.2, 0.4], pos: [0, 2.2, -5.8] },
        { size: [18, 0.3, 12], pos: [0, 4.4, 0], material: STAIN },
      ],
    },
    {
      key: chunkKey(560, -38),
      x: 560,
      z: -38,
      parts: [
        { size: [18, 0.25, 16], pos: [0, 0.12, 0] },
        { size: [0.45, 5, 16], pos: [-8.8, 2.6, 0] },
        { size: [0.45, 5, 16], pos: [8.8, 2.6, 0] },
        { size: [18, 5, 0.45], pos: [0, 2.6, -7.8] },
        { size: [18, 0.35, 16], pos: [0, 5.15, 0] },
      ],
    },
    {
      key: chunkKey(640, 28),
      x: 640,
      z: 28,
      parts: [
        { size: [16, 0.25, 10], pos: [0, 0.12, 0] },
        { size: [0.4, 3.4, 10], pos: [-7.8, 1.8, 0], material: STAIN },
        { size: [10, 2.2, 0.4], pos: [-2, 1.2, -4.8], material: STAIN },
      ],
    },
  ];
  return buildings.filter((building) => building.key === key);
}

function chunkKey(x, z) {
  return `${Math.floor(x / 64)}:${Math.floor(z / 64)}`;
}

function addDebris(parent, piece) {
  const mesh = new THREE.Mesh(DEBRIS_GEO, DEBRIS);
  mesh.position.set(piece.x, piece.scale * 0.35, piece.z);
  mesh.rotation.y = piece.yaw;
  mesh.scale.set(piece.scale, piece.scale * 0.7, piece.scale * 0.8);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.sharedGeometry = true;
  parent.add(mesh);
}

function addCrate(parent, state) {
  if (state.objectState(CRATE_ID) === 'taken') return null;
  const mesh = new THREE.Mesh(DEBRIS_GEO, CRATE);
  mesh.position.set(CRATE_POINT.x, CRATE_POINT.y, CRATE_POINT.z);
  mesh.scale.set(1.15, 1.1, 1.15);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.sharedGeometry = true;
  mesh.name = CRATE_ID;
  parent.add(mesh);
  return mesh;
}

export function buildAlleyChunk(key, state, physics) {
  const group = new THREE.Group();
  group.name = `chunk-${key}`;
  const bodies = [];
  const named = [];
  for (const building of chunkBuildings(key)) {
    bodies.push(addBuilding(group, physics, building.x, building.z, building.parts));
  }
  if (chunkKey(CRATE_POINT.x, CRATE_POINT.z) === key) {
    const crate = addCrate(group, state);
    if (crate) named.push({ id: CRATE_ID, mesh: crate });
  }
  for (const piece of scatterInChunk(key)) addDebris(group, piece);
  return { group, bodies, named };
}

export function buildAlleyRoad() {
  const alley = districtById('the-alley');
  const length = alley.maxX - alley.minX;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(length, 14), ROAD);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((alley.minX + alley.maxX) / 2, 0.03, 0);
  mesh.receiveShadow = true;
  mesh.name = 'alley-road';
  return mesh;
}

export function crateDistance(position) {
  return Math.hypot(position.x - CRATE_POINT.x, position.z - CRATE_POINT.z);
}
