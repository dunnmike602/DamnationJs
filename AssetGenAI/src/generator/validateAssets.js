import { Box3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PNG } from 'pngjs';
import { samplePreviewHeight } from '../format.js';
import { TERRAIN_FILES } from './terrainAssets.js';
import { roadClearance, ROAD_GROUPS } from './roadNetwork.js';

const near = (a, b, delta = 0.0001) => Math.abs(a - b) <= delta;
const fail = (message) => { throw new Error(message); };

async function inspectModel(file, entries, inspect) {
  const contents = entries.get(file);
  if (!contents) fail(`Required model is missing: ${file}.`);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(contents).buffer, '');
  const names = [], box = new Box3().setFromObject(scene);
  let triangles = 0;
  try {
    scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const { position, normal, color } = mesh.geometry.attributes;
      if (!position || !normal || !color || position.count !== normal.count || position.count !== color.count ||
          ![position.array, normal.array, color.array].every((array) => array.every(Number.isFinite))) {
        fail(`Invalid geometry or vertex material in ${file}.`);
      }
      const idx = mesh.geometry.index;
      const count = idx?.count ?? position.count;
      if (!count || count % 3 || idx?.array.some((i) => i >= position.count)) fail(`Invalid indices in ${file}.`);
      triangles += count / 3;
      names.push(mesh.name);
    });
    if (box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite) || !triangles) {
      fail(`Invalid model bounds for ${file}.`);
    }
    inspect(scene, box, names, triangles);
    return { min: box.min.toArray(), max: box.max.toArray(), triangles, meshNames: names };
  } finally {
    scene.traverse((child) => {
      child.geometry?.dispose();
      child.material?.dispose();
    });
  }
}

function validatePng(entries, file, size, colorType, depth) {
  const bytes = entries.get(file);
  if (!bytes) fail(`Required image is missing: ${file}.`);
  const image = PNG.sync.read(bytes, { checkCRC: true, skipRescale: true });
  if (image.width !== size || image.height !== size || image.colorType !== colorType || image.depth !== depth) {
    fail(`Invalid dimensions or format: ${file}.`);
  }
  return image;
}

export async function validateAssets(preset, terrain, grid, samples, network, rocks, entries, replacedRibbons = new Set()) {
  const { minElevation, maxElevation, resolution } = preset.terrain;
  const binary = entries.get(TERRAIN_FILES.binary);
  if (!binary?.equals(entries.get('preview/heightfield.f32')) || binary.length !== resolution ** 2 * 4) {
    fail('The final Float32 heightmap differs from the validated heightfield.');
  }
  const png = validatePng(entries, TERRAIN_FILES.png, resolution, 0, 16);
  const metresPerStep = (maxElevation - minElevation) / 65535;
  let heightmapError = 0;
  for (let i = 0; i < resolution ** 2; i++) {
    const height = binary.readFloatLE(i * 4);
    const decoded = minElevation + png.data[i * 4] * metresPerStep;
    heightmapError = Math.max(heightmapError, Math.abs(height - decoded));
  }
  if (!Number.isFinite(heightmapError) || heightmapError > metresPerStep * 0.501) fail('Incorrect 16-bit height values.');
  validatePng(entries, TERRAIN_FILES.albedo, preset.materials.resolution, 2, 8);
  if (terrain.road || network.length) validatePng(entries, 'masks/road_mask.png', preset.materials.resolution, 0, 8);

  const { minX, minZ, maxX, maxZ } = terrain.bounds;
  const half = preset.base.size / 2, edge = half + preset.base.transitionWidth;
  const measure = {};
  const footprint = (box, left, south, right, north) => {
    if (!near(box.min.x, left) || !near(box.min.z, south) || !near(box.max.x, right) || !near(box.max.z, north)) {
      fail('A terrain section does not match its world footprint.');
    }
  };
  measure[TERRAIN_FILES.model] = await inspectModel(TERRAIN_FILES.model, entries, (scene, box, names, triangles) => {
    footprint(box, minX, minZ, maxX, maxZ);
    if (triangles !== (grid.x.length - 1) * (grid.z.length - 1) * 2 ||
        names.slice().sort().join() !== 'base-surface,base-transition,desert-ground' ||
        box.min.y < minElevation || box.max.y > maxElevation) fail('The terrain GLB does not match its grid.');
    scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (!near(pos.getY(i), samplePreviewHeight(grid, samples, pos.getX(i), pos.getZ(i)), 0.001)) {
          fail('The terrain GLB does not match the terrain height at a vertex.');
        }
      }
    });
  });
  measure[TERRAIN_FILES.baseModel] = await inspectModel(TERRAIN_FILES.baseModel, entries, (_scene, box) => {
    footprint(box, (preset.base.centerX ?? 0) - half, (preset.base.centerZ ?? 0) - half, (preset.base.centerX ?? 0) + half, (preset.base.centerZ ?? 0) + half);
    if (!near(box.min.y, preset.base.elevation) || !near(box.max.y, preset.base.elevation)) {
      fail('The compound export is not flat at the configured elevation.');
    }
  });
  measure[TERRAIN_FILES.transition] = await inspectModel(TERRAIN_FILES.transition, entries, (_scene, box) => {
    footprint(box, (preset.base.centerX ?? 0) - edge, (preset.base.centerZ ?? 0) - edge, (preset.base.centerX ?? 0) + edge, (preset.base.centerZ ?? 0) + edge);
  });
  for (const [type, file] of Object.entries(ROAD_GROUPS)) {
    const expected = network.filter(({ spec }) => (spec.type === 'secondary') === (type === 'secondary'));
    if (!expected.length) continue;
    const prototypeLayers = {
      'east-tarmac': ['east-tarmac', 'east-tarmac-shoulder', 'east-tarmac-verge'],
      'desert-track': ['desert-track', 'desert-track-wheel'],
    };
    const expectedNames = expected.flatMap(({ spec }) => prototypeLayers[spec.id] ?? [spec.id]);
    measure[file] = await inspectModel(file, entries, (scene, box, names) => {
      if (box.min.x < minX - 0.001 || box.min.z < minZ - 0.001 ||
          box.max.x > maxX + 0.001 || box.max.z > maxZ + 0.001 ||
          names.slice().sort().join() !== expectedNames.slice().sort().join()) {
        fail(`Road footprint or names do not match ${file}.`);
      }
      for (const { spec } of expected) {
        const mesh = scene.getObjectByName(spec.id);
        const hidden = mesh.material.opacity < mesh.material.alphaTest;
        if (hidden !== replacedRibbons.has(spec.id)) fail(`Ground finish and road visibility differ for ${spec.id}.`);
        for (const name of prototypeLayers[spec.id] ?? [spec.id]) {
          const layer = scene.getObjectByName(name);
          if (prototypeLayers[spec.id] && !layer.geometry.attributes.uv) fail(`Road ${name} is missing UV coordinates.`);
          const p = layer.geometry.attributes.position;
          const check = (x, y, z) => {
            const gap = y - samplePreviewHeight(grid, samples, x, z);
            if (gap < 0.009 || gap > 0.65 || (!spec.allowCompound && terrain.baseDistance(x, z) < -0.001)) {
              fail(`Road ${name} clips, floats or crosses the compound at ${x.toFixed(2)}, ${z.toFixed(2)} (clearance ${gap.toFixed(3)} m).`);
            }
          };
          for (let i = 0; i < p.count; i++) check(p.getX(i), p.getY(i), p.getZ(i));
          const idx = layer.geometry.index.array;
          for (let i = 0; i < idx.length; i += 3) {
            const a = idx[i], b = idx[i + 1], c = idx[i + 2];
            check((p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getY(a) + p.getY(b) + p.getY(c)) / 3,
              (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3);
          }
        }
      }
    });
  }
  if (rocks.available) {
    const actual = JSON.parse(entries.get('rocks/rock_placement.json'));
    let remaining = Object.values(preset.rocks.counts).reduce((sum, n) => sum + n, 0);
    const counts = { ...preset.rocks.counts };
    for (const { id, file } of actual.models) {
      measure[file] = await inspectModel(file, entries, (scene, box) => {
        const p = scene.getObjectByName(id)?.geometry.attributes.position;
        if (!p || !near(box.min.y, 0) || box.max.y <= 0.1 || box.max.y > 3) fail(`Invalid rock pivot or size: ${file}.`);
        for (let i = 0; i < p.count; i++) {
          if (Math.hypot(p.getX(i), p.getZ(i)) > 1.0001) fail(`Rock radius exceeds placement clearance: ${file}.`);
        }
      });
    }
    for (const p of actual.placements) {
      const { x, y, z, scale, yaw, model, type } = p;
      const ground = samplePreviewHeight(grid, samples, x, z);
      if (![x, y, z, scale, yaw].every(Number.isFinite) || scale <= 0 || !actual.models.some((m) => m.id === model) ||
          x - scale < minX || x + scale > maxX || z - scale < minZ || z + scale > maxZ ||
          terrain.baseDistance(x, z) < scale ||
          (preset.gates ?? []).some((gate) => Math.hypot((x - gate.x) / (gate.radiusX + scale + 2), (z - gate.z) / (gate.radiusZ + scale + 2)) < 1) ||
          roadClearance(terrain, network, x, z) < scale + preset.rocks.roadBuffer ||
          y > ground || ground - y > scale * 0.42 || !(counts[type] > 0)) fail('Invalid rock placement.');
      counts[type]--;
      remaining--;
    }
    if (remaining || actual.models.length !== preset.rocks.variants) fail('Rock files do not match the requested counts.');
  }
  return { heightmapError, heightmapBitDepth: 16, models: measure, rocks: rocks.placements.length,
    roads: network.map(({ spec, length }) => ({ id: spec.id, length, width: spec.width, join: spec.join ?? null })) };
}
