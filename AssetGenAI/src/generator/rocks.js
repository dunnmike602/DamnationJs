import * as THREE from 'three';
import { createNoise3D } from 'simplex-noise';
import { samplePreviewHeight } from '../format.js';
import { exportGlb } from './glb.js';
import { roadClearance } from './roadNetwork.js';
import { randomFromSeed } from './terrain.js';

const TYPES = {
  stones: [0.105, 0.39], rocks: [0.42, 1.05], boulders: [1.25, 2.85], outcrops: [2.4, 4.65],
};
const SHAPES = [[1, 0.83, 0.70], [0.80, 1.03, 1], [1, 0.46, 0.88], [1, 0.58, 0.65], [0.73, 0.8, 1]];

function rockModel(seed, i) {
  const [sx, sy, sz] = SHAPES[i % SHAPES.length];
  const noise = createNoise3D(randomFromSeed((seed + 17573 * (i + 1)) >>> 0));
  const geometry = new THREE.IcosahedronGeometry(1, i % 2 + 1);
  const p = geometry.attributes.position;
  const light = new THREE.Color('#a9947e'), dark = new THREE.Color('#574942'), color = light.clone();
  const colors = [];
  let radius = 0;
  for (let j = 0; j < p.count; j++) {
    const u = p.getX(j), v = p.getY(j), w = p.getZ(j);
    const shape = 1 + 0.32 * noise(u * 1.4, v * 1.4, w * 1.4) + 0.14 * noise(u * 3.2, v * 3.2, w * 3.2) +
      0.07 * noise(u * 6.4, v * 5.1, w * 6.4);
    const strata = 0.045 * Math.sin(v * 11 + noise(u * 2.2, w * 2.2, 4) * 1.6);
    const x = u * shape * sx + v * 0.17, y = Math.max(0, (v * shape + 0.63) * sy + strata), z = w * shape * sz;
    p.setXYZ(j, x, y, z);
    radius = Math.max(radius, Math.hypot(x, z));
    const layer = Math.sin(v * 19 + u * 2.1 + noise(u * 3, v * 3, w * 3) * 2.4);
    color.copy(dark).lerp(light, 0.46 + 0.2 * v + 0.16 * layer + 0.18 * noise(u * 2, v * 2, w * 2));
    colors.push(color.r, color.g, color.b);
  }
  // Keep the pivot at ground level and the largest horizontal radius at 1 m.
  geometry.scale(1 / radius, 1 / radius, 1 / radius);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  mesh.name = `rock_${String(i + 1).padStart(2, '0')}`;
  return mesh;
}

export async function generateRocks(preset, terrain, network, grid, samples) {
  const config = preset.rocks;
  if (!config) return { files: new Map(), models: [], placements: [], available: false };
  const { variants, clusterCount, roadBuffer, counts } = config;
  if (!Number.isInteger(variants) || variants < 3 || variants > 12 ||
      !Number.isInteger(clusterCount) || clusterCount < 1 || clusterCount > 50 ||
      !Number.isFinite(roadBuffer) || roadBuffer < 0 || !counts ||
      !Object.keys(TYPES).every((key) => Number.isInteger(counts[key]) && counts[key] >= 0 && counts[key] <= 1500)) {
    throw new Error('Invalid rock variant, cluster, clearance or placement count.');
  }
  const rng = randomFromSeed((preset.seed ^ 0x7d485bec) >>> 0);
  const inGateApproach = (x, z, scale) => (preset.gates ?? []).some((gate) =>
    Math.hypot((x - gate.x) / (gate.radiusX + scale + 2), (z - gate.z) / (gate.radiusZ + scale + 2)) < 1);
  const { minX, minZ, maxX, maxZ } = terrain.bounds;
  const point = () => ({ x: minX + rng() * (maxX - minX), z: minZ + rng() * (maxZ - minZ) });
  const anchors = [];
  const features = (x, z) => {
    const h = terrain.elevationAt(x, z), step = 1.4;
    const slope = Math.hypot(terrain.elevationAt(x + step, z) - terrain.elevationAt(x - step, z),
      terrain.elevationAt(x, z + step) - terrain.elevationAt(x, z - step)) / (step * 2);
    const [, rock, sediment] = terrain.surfaceAt(x, z, h, slope);
    return { weight: Math.min(1, rock * 1.2 + slope * 0.47 + sediment * 0.2), slope, h };
  };
  for (let i = 0; i < clusterCount * 80 && anchors.length < clusterCount; i++) {
    const p = point();
    if (terrain.baseDistance(p.x, p.z) > 10 && features(p.x, p.z).weight > 0.3 &&
        roadClearance(terrain, network, p.x, p.z) > 5 &&
        anchors.every((a) => Math.hypot(a.x - p.x, a.z - p.z) > 19)) anchors.push(p);
  }
  const models = [], files = new Map(), placements = [];
  for (let i = 0; i < variants; i++) {
    const mesh = rockModel(preset.seed, i);
    const file = `rocks/${mesh.name}.glb`;
    models.push({ id: mesh.name, file, radius: 1 });
    files.set(file, await exportGlb(mesh));
  }
  for (const [type, [defaultMin, defaultMax]] of Object.entries(TYPES).reverse()) {
    const maxSize = (type === 'outcrops' ? config.maxOutcropRadius :
      type === 'boulders' ? config.maxBoulderRadius : undefined) ?? defaultMax;
    if (!Number.isFinite(maxSize) || maxSize <= 0) throw new Error(`Invalid rock radius: ${type}.`);
    const minSize = maxSize < defaultMin ? 0.52 * maxSize : defaultMin;
    let remaining = counts[type];
    for (let i = 0; remaining && i < counts[type] * 180; i++) {
      const a = anchors.length && rng() < (type === 'stones' ? 0.44 : 0.75) && anchors[Math.floor(rng() * anchors.length)];
      const range = type === 'outcrops' ? 11 : 24;
      const { x, z } = a ? { x: a.x + (rng() - rng()) * range, z: a.z + (rng() - rng()) * range } : point();
      const scale = minSize + (maxSize - minSize) * rng() ** 1.65;
      if (x < minX + scale || x > maxX - scale || z < minZ + scale || z > maxZ - scale ||
          terrain.baseDistance(x, z) < scale + 1 || inGateApproach(x, z, scale) ||
          roadClearance(terrain, network, x, z) < scale + roadBuffer ||
          placements.some((p) => Math.hypot(p.x - x, p.z - z) < (p.scale + scale) * 0.90)) continue;
      const { weight, slope } = features(x, z);
      if (slope > 1.25 || rng() > (type === 'outcrops' ? weight ** 2 : 0.18 + 0.82 * weight)) continue;
      const ground = samplePreviewHeight(grid, samples, x, z);
      const y = ground - scale * (0.10 + 0.31 * Math.min(1, slope));
      const start = type === 'outcrops' && config.maxOutcropRadius ? 2 : 0;
      const model = models[start + Math.floor(rng() * (models.length - start))].id;
      placements.push({ model, type, x, y, z, scale, yaw: rng() * 2 * Math.PI });
      remaining--;
    }
    if (remaining) throw new Error(`Could not place ${remaining} of the requested ${type}. Reduce the count or clearance.`);
  }
  return { files, models, placements, available: true };
}
