import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { conformSurface } from './conformSurface.js';
import { exportGlb } from './glb.js';
import { randomFromSeed } from './terrain.js';
import { smoothstep } from './roadProfile.js';

export const ROAD_GROUPS = { secondary: 'roads/secondary_roads.glb', tracks: 'roads/tracks.glb' };
const MATERIALS = {
  secondary: ['#826c54', '#bb9b71'],
  dirt: ['#9d805b', '#c2a277'],
  rough: ['#79654f', '#b3956e'],
  patrol: ['#967956', '#c4aa7f'],
};

function distance(a, b, x, z) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
}

export function roadClearance(terrain, network, x, z) {
  const road = terrain.road;
  let gap = Infinity;
  if (road) {
    const along = road.alongAt(x, z);
    gap = Math.hypot(Math.max(0, -along, along - road.length),
      Math.max(0, Math.abs(road.acrossAt(x, z)) - road.half));
  }
  for (const { rows, spec, bounds } of network) {
    const margin = Math.max(0, gap);
    if (x < bounds.minX - margin || x > bounds.maxX + margin ||
        z < bounds.minZ - margin || z > bounds.maxZ + margin) continue;
    for (let i = 1; i < rows.length; i++) {
      gap = Math.min(gap, distance(rows[i - 1], rows[i], x, z) - spec.width / 2);
    }
  }
  return gap;
}

export function createRoadNetwork(preset, terrain) {
  const { bounds } = terrain;
  const boundsAt = (x, z) => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
  const paths = preset.roads ?? [];
  if (!Array.isArray(paths) || paths.length > 40) throw new Error('roads must contain at most 40 paths.');
  const ids = new Set(['main-road']);
  const network = paths.map((spec, order) => {
    const { id, type, points, width, material = MATERIALS[type], join } = spec;
    if (!/^[a-z][a-z0-9-]*$/.test(id ?? '') || ids.has(id) || !Object.hasOwn(MATERIALS, type) ||
        !Number.isFinite(width) || width < 0.7 || width > 25 ||
        !Array.isArray(points) || points.length < 2 || points.length > 100 ||
        points.some((p) => !p || ![p.x, p.z].every(Number.isFinite) || !boundsAt(p.x, p.z)) ||
        !Array.isArray(material) || material.length !== 2 ||
        material.some((value) => !/^#[0-9a-f]{6}$/i.test(value)) ||
        (spec.allowCompound !== undefined && typeof spec.allowCompound !== 'boolean') ||
        (spec.surfaceOnly !== undefined && (spec.surfaceOnly !== true || type !== 'secondary' ||
          !spec.allowCompound || !preset.materials.compoundFinish?.softEdges)) ||
        (join !== undefined && (typeof join !== 'string' || join === id)) ||
        points.some((p, i) => i > 0 && Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) < 0.01)) {
      throw new Error(`Invalid road path: ${id ?? '(unnamed)'}.`);
    }
    ids.add(id);
    const vertices = points.map(({ x, z }) => new THREE.Vector3(x, 0, z));
    const curve = points.length === 2 ? new THREE.LineCurve3(...vertices) :
      new THREE.CatmullRomCurve3(vertices, false, 'centripetal');
    curve.arcLengthDivisions = Math.max(200, 30 * points.length);
    const length = curve.getLength();
    const count = Math.ceil(length / 0.48);
    if (length < 0.5 || count > 12_000) throw new Error(`Invalid road length: ${id}.`);
    const rows = Array.from({ length: count + 1 }, (_, i) => {
      const { x, z } = curve.getPointAt(i / count);
      const tangent = curve.getTangentAt(i / count);
      const nx = tangent.z, nz = -tangent.x;
      if (!Number.isFinite(nx + nz) || Math.hypot(nx, nz) < 0.99) throw new Error(`Road ${id} has a sharp reversal.`);
      const edgeX = Math.abs(nx) * width / 2, edgeZ = Math.abs(nz) * width / 2;
      if (!boundsAt(x - edgeX, z - edgeZ) || !boundsAt(x + edgeX, z + edgeZ) ||
          (spec.surfaceOnly && (Math.abs(x) + edgeX > preset.base.size / 2 ||
            Math.abs(z) + edgeZ > preset.base.size / 2)) ||
          (!spec.allowCompound && terrain.baseDistance(x, z) < width / 2)) {
        throw new Error(`Road ${id} leaves the terrain or enters the protected compound.`);
      }
      return { x, z, nx, nz, along: length * i / count };
    });
    const xs = rows.map((p) => p.x), zs = rows.map((p) => p.z);
    const half = width / 2;
    const extent = { minX: Math.min(...xs) - half, maxX: Math.max(...xs) + half,
      minZ: Math.min(...zs) - half, maxZ: Math.max(...zs) + half };
    return { spec: { ...spec, material }, rows, length, order, bounds: extent };
  });
  for (const { spec } of network) {
    if (!spec.join) continue;
    const p = spec.points[0];
    const target = network.find(({ spec: other }) => other.id === spec.join);
    const connected = spec.join === 'main-road'
      ? terrain.road && Math.abs(terrain.road.acrossAt(p.x, p.z)) < 0.01 &&
        terrain.road.alongAt(p.x, p.z) >= 0 && terrain.road.alongAt(p.x, p.z) <= terrain.road.length
      : target && (target.spec.points.some(({ x, z }) => Math.hypot(x - p.x, z - p.z) < 0.01) ||
        // A painted approach can meet an existing centreline without changing its surveyed points.
        (spec.surfaceOnly && target.rows.some((row, i, rows) =>
          i > 0 && distance(rows[i - 1], row, p.x, p.z) < 0.01)));
    if (!connected) throw new Error(`Road ${spec.id} does not meet its configured junction (${spec.join}).`);
  }
  return network;
}

function buildRibbon(road, grid, samples, seed, replacedBySoil) {
  const { spec, rows, order } = road;
  const half = spec.width / 2;
  const noise = createNoise2D(randomFromSeed((seed ^ (0x4eed34a7 + order * 131)) >>> 0));
  const gravel = new THREE.Color(spec.material[0]), sand = new THREE.Color(spec.material[1]), color = gravel.clone();
  const acrossCount = Math.max(8, Math.ceil(spec.width / 0.35)) * 2;
  const columns = acrossCount + 1;
  const vertices = [], faces = [];
  for (const row of rows) {
    const atEnd = smoothstep(0, 3, Math.min(row.along, road.length - row.along));
    for (let i = 0; i < columns; i++) {
      const u = 2 * i / acrossCount - 1;
      const irregular = spec.exactEdges ? 1 : 1 - 0.11 * smoothstep(0.55, 1, Math.abs(u)) * atEnd *
        (0.5 + 0.5 * noise(row.along / 2.6, Math.sign(u) * 7));
      const x = row.x + row.nx * u * half * irregular, z = row.z + row.nz * u * half * irregular;
      const edge = smoothstep(0.58, 1, Math.abs(u));
      const rut = 1 - smoothstep(0.03, 0.23, Math.abs(Math.abs(u) - 0.44));
      const grain = noise(x * 2.2, z * 2.2), drift = noise(x / 6, z / 5 + 23);
      color.copy(gravel).lerp(sand, Math.min(1, 0.1 + 0.69 * edge + 0.12 * (1 + drift)))
        .multiplyScalar(1 - 0.12 * rut + 0.13 * grain);
      vertices.push([x, z, color.r, color.g, color.b]);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const i = r * columns + c;
      faces.push(i, i + columns, i + 1, i + 1, i + columns, i + columns + 1);
    }
  }
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.97,
    // Keep surveyed geometry for export and validation. Its visible soil
    // finish is baked into the terrain maps instead of drawn twice.
    ...(replacedBySoil ? { opacity: 0, alphaTest: 0.5 } : {}),
  }));
  // Ordered clearance separates meshes where connected paths overlap.
  const { positions, colors, indices } = conformSurface(vertices, faces, grid, samples, 0.047 + order * 0.003);
  mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mesh.geometry.setIndex(indices);
  mesh.geometry.computeVertexNormals();
  mesh.name = spec.id;
  return mesh;
}

export async function exportRoadNetwork(network, grid, samples, seed, replacedRibbons = new Set()) {
  const groups = {};
  for (const road of network) {
    const key = road.spec.type === 'secondary' ? 'secondary' : 'tracks';
    const group = groups[key] ??= new THREE.Group();
    group.add(buildRibbon(road, grid, samples, seed, replacedRibbons.has(road.spec.id)));
  }
  const files = new Map();
  for (const [key, object] of Object.entries(groups)) {
    object.name = `${key}-roads`;
    files.set(ROAD_GROUPS[key], await exportGlb(object));
  }
  return files;
}
