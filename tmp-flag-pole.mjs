import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

globalThis.self = globalThis;

const loader = new GLTFLoader();
const bytes = readFileSync('public/models/FortSable/flag1.glb');
const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
const meshes = [];
gltf.scene.traverse((child) => {
  if (child.isMesh) meshes.push(child);
});
gltf.scene.updateWorldMatrix(true, true);
console.log('meshes', meshes.map((mesh) => mesh.name));

const points = [];
for (const mesh of meshes) {
  const position = mesh.geometry.getAttribute('position');
  const v = new Vector3();
  mesh.updateWorldMatrix(true, true);
  for (let i = 0; i < position.count; i += 1) {
    v.x = position.getX(i);
    v.y = position.getY(i);
    v.z = position.getZ(i);
    mesh.localToWorld(v);
    points.push([v.x, v.y, v.z]);
    v.x = 0;
    v.y = 0;
    v.z = 0;
  }
}

let minX = Infinity;
let maxX = -Infinity;
let minY = Infinity;
let maxY = -Infinity;
let minZ = Infinity;
let maxZ = -Infinity;
for (const [x, y, z] of points) {
  minX = Math.min(minX, x);
  maxX = Math.max(maxX, x);
  minY = Math.min(minY, y);
  maxY = Math.max(maxY, y);
  minZ = Math.min(minZ, z);
  maxZ = Math.max(maxZ, z);
}
console.log('bounds', { minX, maxX, minY, maxY, minZ, maxZ, count: points.length });

const bins = 24;
const x0 = minX;
const span = maxX - minX || 1;
const columns = Array.from({ length: bins }, () => ({ n: 0, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }));
for (const [x, y, z] of points) {
  const index = Math.min(bins - 1, Math.floor(((x - x0) / span) * bins));
  const column = columns[index];
  column.n += 1;
  column.minY = Math.min(column.minY, y);
  column.maxY = Math.max(column.maxY, y);
  column.minZ = Math.min(column.minZ, z);
  column.maxZ = Math.max(column.maxZ, z);
}
const shaft = points.filter(([, y]) => y < 0.25);
let sx0 = Infinity;
let sx1 = -Infinity;
let sz0 = Infinity;
let sz1 = -Infinity;
let sy0 = Infinity;
let sy1 = -Infinity;
for (const [x, y, z] of shaft) {
  sx0 = Math.min(sx0, x);
  sx1 = Math.max(sx1, x);
  sy0 = Math.min(sy0, y);
  sy1 = Math.max(sy1, y);
  sz0 = Math.min(sz0, z);
  sz1 = Math.max(sz1, z);
}
const pole = points.filter(([x]) => x < -0.31);
let px0 = Infinity;
let px1 = -Infinity;
let pz0 = Infinity;
let pz1 = -Infinity;
let py0 = Infinity;
let py1 = -Infinity;
for (const [x, y, z] of pole) {
  px0 = Math.min(px0, x);
  px1 = Math.max(px1, x);
  py0 = Math.min(py0, y);
  py1 = Math.max(py1, y);
  pz0 = Math.min(pz0, z);
  pz1 = Math.max(pz1, z);
}
console.log('pole side x < -0.31', {
  count: pole.length,
  x: [px0, px1, px1 - px0],
  y: [py0, py1],
  z: [pz0, pz1, pz1 - pz0],
  center: [(px0 + px1) / 2, (pz0 + pz1) / 2],
});

console.log('shaft below cloth', {
  count: shaft.length,
  x: [sx0, sx1, sx1 - sx0],
  y: [sy0, sy1],
  z: [sz0, sz1, sz1 - sz0],
  center: [(sx0 + sx1) / 2, (sz0 + sz1) / 2],
});

columns.forEach((column, index) => {
  const x = x0 + ((index + 0.5) / bins) * span;
  console.log(
    index,
    'x',
    x.toFixed(4),
    'n',
    column.n,
    'y',
    column.minY.toFixed(3),
    column.maxY.toFixed(3),
    'z',
    column.minZ.toFixed(4),
    column.maxZ.toFixed(4),
  );
});
