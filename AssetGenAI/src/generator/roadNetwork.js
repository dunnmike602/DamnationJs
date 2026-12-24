import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { samplePreviewHeight } from '../format.js';
import { conformSurface } from './conformSurface.js';
import { exportGlb } from './glb.js';
import { padDistance } from './basePad.js';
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
          (spec.surfaceOnly && (padDistance(preset.base, x, z) + Math.max(edgeX, edgeZ) > preset.base.size / 2)) ||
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

const OPEN_END_ROADS = new Set(['east-tarmac', 'maze-track', 'desert-track']);

function endTaper(along, length, open) {
  if (!open) return 1;
  const tip = length - along;
  if (tip >= 6.2) return 1;
  const progress = Math.max(0, tip / 6.2);
  return Math.max(0.08, Math.sqrt(Math.max(0, 1 - (1 - progress) ** 2)));
}

function drivenColor(spec, u, x, z, noise, color) {
  const across = Math.abs(u);
  const grain = noise(x * 3.4, z * 3.4);
  const patch = noise(x / 7.5 + 4, z / 6.2);
  const drift = noise(x / 5.4, z / 4.8 + 19);
  if (spec.type === 'secondary' && !spec.allowCompound) {
    const asphalt = new THREE.Color('#3a3938');
    const faded = new THREE.Color('#6d675f');
    const repair = new THREE.Color('#2a2928');
    const gravel = new THREE.Color('#8d7d68');
    const sand = new THREE.Color(spec.material[1]);
    const shoulder = smoothstep(0.62, 0.9, across);
    const rut = 1 - smoothstep(0.05, 0.2, Math.abs(across - 0.34));
    color.copy(asphalt).lerp(faded, Math.min(1, 0.18 + 0.22 * Math.max(0, patch) + 0.16 * Math.max(0, drift)));
    if (patch < -0.28) color.lerp(repair, Math.min(0.72, (-0.28 - patch) * 1.6));
    color.multiplyScalar(1 - 0.1 * rut + 0.08 * grain);
    color.lerp(gravel, shoulder * 0.78);
    color.lerp(sand, smoothstep(0.84, 1, across) * (0.45 + 0.4 * Math.max(0, drift)));
    return;
  }
  if (spec.type !== 'secondary') {
    const packed = new THREE.Color('#8d7354');
    const dust = new THREE.Color('#c2a57a');
    const stone = new THREE.Color('#9a8468');
    const rut = 1 - smoothstep(0.04, 0.16, Math.abs(across - 0.4));
    const crown = 1 - smoothstep(0.02, 0.2, across);
    color.copy(packed).lerp(dust, 0.28 + 0.22 * Math.max(0, drift) + 0.18 * crown);
    color.multiplyScalar(1 - 0.16 * rut + 0.1 * grain);
    if (grain > 0.42) color.lerp(stone, Math.min(0.45, (grain - 0.42) * 1.4));
    color.lerp(dust, smoothstep(0.7, 1, across) * (0.35 + 0.3 * Math.max(0, drift)));
    return;
  }
  const gravel = new THREE.Color(spec.material[0]), sand = new THREE.Color(spec.material[1]);
  const edge = smoothstep(0.58, 1, across);
  const rut = 1 - smoothstep(0.03, 0.23, Math.abs(across - 0.44));
  color.copy(gravel).lerp(sand, Math.min(1, 0.1 + 0.69 * edge + 0.12 * (1 + drift)))
    .multiplyScalar(1 - 0.12 * rut + 0.13 * grain);
}

function settleDrivenSurface(mesh, road, grid, samples, offset) {
  const position = mesh.geometry.attributes.position;
  const half = road.spec.width / 2;
  const dirt = road.spec.type !== 'secondary';
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    let best = Infinity, lateral = 0;
    for (const row of road.rows) {
      const distance = Math.hypot(x - row.x, z - row.z);
      if (distance < best) {
        best = distance;
        lateral = Math.abs((x - row.x) * row.nx + (z - row.z) * row.nz);
      }
    }
    const across = Math.min(1, lateral / half);
    const ground = samplePreviewHeight(grid, samples, x, z);
    let lift = offset;
    if (dirt) {
      const rut = 1 - smoothstep(0.05, 0.18, Math.abs(across - 0.4));
      const crown = 1 - smoothstep(0, 0.22, across);
      lift += crown * 0.012 - rut * 0.01;
    }
    lift -= smoothstep(0.64, 1, across) * 0.026;
    position.setY(i, Math.max(ground + 0.014, ground + lift));
  }
  position.needsUpdate = true;
}

function joinInset(road, network) {
  if (!road.spec.join || road.spec.join === 'main-road') return 0;
  const parent = network.find(({ spec }) => spec.id === road.spec.join);
  return parent ? parent.spec.width * 0.42 : 0;
}

const PROTOTYPE_ROADS = new Set(['east-tarmac', 'desert-track']);
const TARMAC_REPEAT = 4;
const GRAVEL_REPEAT = 2;
const SAND_REPEAT = 3;
const TRACK_REPEAT = 4;
const TRACK_WIDTH = 3.4;
const SHOULDER_WIDTH = 0.85;
const VERGE_WIDTH = 1.45;

function clampPoint(grid, x, z) {
  return [
    Math.min(grid.x[grid.x.length - 1], Math.max(grid.x[0], x)),
    Math.min(grid.z[grid.z.length - 1], Math.max(grid.z[0], z)),
  ];
}

function lateralOf(row, x, z) {
  return (x - row.x) * row.nx + (z - row.z) * row.nz;
}

function finishPrototypeMesh(name, vertices, faces, grid, samples, offset, settle) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.92, metalness: 0,
  }));
  const { positions, colors, uvs, indices } = conformSurface(vertices, faces, grid, samples, offset);
  mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  mesh.geometry.setIndex(indices);
  settle?.(mesh);
  mesh.geometry.computeVertexNormals();
  mesh.name = name;
  return mesh;
}

function stripFaces(rowCount, columns, stride = columns, origin = 0) {
  const faces = [];
  for (let r = 0; r < rowCount - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const i = origin + r * stride + c;
      faces.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1);
    }
  }
  return faces;
}

function pairedStripFaces(rowCount, columns) {
  const stride = columns * 2;
  return [...stripFaces(rowCount, columns, stride, 0), ...stripFaces(rowCount, columns, stride, columns)];
}

function settlePrototype(mesh, grid, samples, edgeDrop) {
  const position = mesh.geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const ground = samplePreviewHeight(grid, samples, x, z);
    position.setY(i, Math.max(ground + 0.014, position.getY(i) - edgeDrop(x, z)));
  }
  position.needsUpdate = true;
}

function buildPrototypeRoads(road, grid, samples, seed, inset = 0) {
  const sourceRows = road.rows;
  const rows = inset > 0 ? sourceRows.filter((row) => row.along >= inset) : sourceRows;
  const { spec, order, length } = road;
  const noise = createNoise2D(randomFromSeed((seed ^ (0x51a7e11d + order * 131)) >>> 0));
  const openEnd = OPEN_END_ROADS.has(spec.id);
  const offset = 0.05 + order * 0.003;

  if (spec.id === 'east-tarmac') {
    const half = spec.width / 2;
    const asphaltCols = 17;
    const shoulderCols = 6;
    const vergeCols = 7;
    const asphalt = [], shoulder = [], verge = [];
    for (const row of rows) {
      const taper = endTaper(row.along, length, openEnd);
      const wander = 1 + 0.02 * noise(row.along / 18, 1.4);
      for (let i = 0; i < asphaltCols; i++) {
        const t = i / (asphaltCols - 1);
        const side = t * 2 - 1;
        const edge = 1 - 0.035 * smoothstep(0.7, 1, Math.abs(side)) * (0.5 + 0.5 * noise(row.along / 3.1, Math.sign(side) * 4.2));
        const lateral = side * half * taper * wander * edge;
        const [x, z] = clampPoint(grid, row.x + row.nx * lateral, row.z + row.nz * lateral);
        asphalt.push([x, z, 1, 1, 1, lateralOf(row, x, z) / TARMAC_REPEAT, row.along / TARMAC_REPEAT]);
      }
      for (const side of [-1, 1]) {
        for (let i = 0; i < shoulderCols; i++) {
          const t = i / (shoulderCols - 1);
          const inner = half * taper - 0.04;
          const outer = half * taper + SHOULDER_WIDTH * (0.86 + 0.14 * noise(row.along / 4.4, side * 2.1));
          const lateral = side * (inner + (outer - inner) * t) * wander;
          const [x, z] = clampPoint(grid, row.x + row.nx * lateral, row.z + row.nz * lateral);
          shoulder.push([x, z, 1, 1, 1, lateralOf(row, x, z) / GRAVEL_REPEAT, row.along / GRAVEL_REPEAT]);
        }
        for (let i = 0; i < vergeCols; i++) {
          const t = i / (vergeCols - 1);
          const inner = half * taper + SHOULDER_WIDTH * 0.82;
          const outer = half * taper + SHOULDER_WIDTH + VERGE_WIDTH * (0.72 + 0.28 * noise(row.along / 3.6, side * 5.3));
          const lateral = side * (inner + (outer - inner) * t);
          const [x, z] = clampPoint(grid, row.x + row.nx * lateral, row.z + row.nz * lateral);
          verge.push([x, z, 1, 1, 1, lateralOf(row, x, z) / SAND_REPEAT, row.along / SAND_REPEAT]);
        }
      }
    }
    const asphaltMesh = finishPrototypeMesh('east-tarmac', asphalt, stripFaces(rows.length, asphaltCols), grid, samples, offset, (mesh) => {
      settlePrototype(mesh, grid, samples, () => 0);
    });
    const shoulderMesh = finishPrototypeMesh('east-tarmac-shoulder', shoulder, pairedStripFaces(rows.length, shoulderCols), grid, samples, offset - 0.008, (mesh) => {
      settlePrototype(mesh, grid, samples, () => 0.004);
    });
    const vergeMesh = finishPrototypeMesh('east-tarmac-verge', verge, pairedStripFaces(rows.length, vergeCols), grid, samples, offset - 0.014, (mesh) => {
      settlePrototype(mesh, grid, samples, () => 0.008);
    });
    return [asphaltMesh, shoulderMesh, vergeMesh];
  }

  const half = spec.width / 2;
  const bedCols = 13;
  const wheelCols = 5;
  const bed = [], wheels = [];
  for (const row of rows) {
    const taper = endTaper(row.along, length, openEnd);
    for (let i = 0; i < bedCols; i++) {
      const side = (i / (bedCols - 1)) * 2 - 1;
      const edge = 1 - 0.12 * smoothstep(0.55, 1, Math.abs(side)) * (0.45 + 0.55 * noise(row.along / 2.8, Math.sign(side) * 3.4));
      const lateral = side * half * taper * edge;
      const [x, z] = clampPoint(grid, row.x + row.nx * lateral, row.z + row.nz * lateral);
      bed.push([x, z, 1, 1, 1, lateralOf(row, x, z) / TRACK_WIDTH + 0.5, row.along / TRACK_REPEAT]);
    }
    for (const side of [-1, 1]) {
      const centre = side * half * 0.42 * taper;
      for (let i = 0; i < wheelCols; i++) {
        const t = i / (wheelCols - 1);
        const lateral = centre + (t - 0.5) * 0.46 * taper;
        const [x, z] = clampPoint(grid, row.x + row.nx * lateral, row.z + row.nz * lateral);
        wheels.push([x, z, 1, 1, 1, lateralOf(row, x, z) / TRACK_WIDTH + 0.5, row.along / TRACK_REPEAT]);
      }
    }
  }
  const bedMesh = finishPrototypeMesh('desert-track', bed, stripFaces(rows.length, bedCols), grid, samples, offset, (mesh) => {
    settlePrototype(mesh, grid, samples, () => 0);
  });
  const wheelMesh = finishPrototypeMesh('desert-track-wheel', wheels, pairedStripFaces(rows.length, wheelCols), grid, samples, offset - 0.006, (mesh) => {
    settlePrototype(mesh, grid, samples, () => 0.006);
  });
  return [bedMesh, wheelMesh];
}

function buildRibbon(road, grid, samples, seed, replacedBySoil, inset = 0) {
  const sourceRows = road.rows;
  const rows = inset > 0 ? sourceRows.filter((row) => row.along >= inset) : sourceRows;
  const length = road.length;
  road = { ...road, rows, length };
  const { spec, order } = road;
  const half = spec.width / 2;
  const noise = createNoise2D(randomFromSeed((seed ^ (0x4eed34a7 + order * 131)) >>> 0));
  const color = new THREE.Color();
  const driven = !spec.exactEdges && !replacedBySoil && !spec.allowCompound;
  const openEnd = driven && OPEN_END_ROADS.has(spec.id);
  const acrossCount = Math.max(8, Math.ceil(spec.width / 0.35)) * 2;
  const columns = acrossCount + 1;
  const vertices = [], faces = [];
  for (const row of rows) {
    const atEnd = smoothstep(0, 3, Math.min(row.along, road.length - row.along));
    const taper = driven ? endTaper(row.along, road.length, openEnd) : 1;
    const wander = driven ? 1 + 0.028 * noise(row.along / 16, order + 1.7) : 1;
    for (let i = 0; i < columns; i++) {
      const u = 2 * i / acrossCount - 1;
      const irregular = spec.exactEdges ? 1 : driven
        ? 1 - (0.07 + 0.05 * smoothstep(0.45, 1, Math.abs(u))) * (0.5 + 0.5 * noise(row.along / 2.4, Math.sign(u) * 6.5 + 1))
        : 1 - 0.11 * smoothstep(0.55, 1, Math.abs(u)) * atEnd *
          (0.5 + 0.5 * noise(row.along / 2.6, Math.sign(u) * 7));
      const width = half * Math.min(1, irregular * taper * wander);
      const x = row.x + row.nx * u * width, z = row.z + row.nz * u * width;
      if (driven) drivenColor(spec, u * taper, x, z, noise, color);
      else {
        const gravel = new THREE.Color(spec.material[0]), sand = new THREE.Color(spec.material[1]);
        const edge = smoothstep(0.58, 1, Math.abs(u));
        const rut = 1 - smoothstep(0.03, 0.23, Math.abs(Math.abs(u) - 0.44));
        const grain = noise(x * 2.2, z * 2.2), drift = noise(x / 6, z / 5 + 23);
        color.copy(gravel).lerp(sand, Math.min(1, 0.1 + 0.69 * edge + 0.12 * (1 + drift)))
          .multiplyScalar(1 - 0.12 * rut + 0.13 * grain);
      }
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
    vertexColors: true, roughness: driven && spec.type === 'secondary' ? 0.88 : 0.97,
    // Keep surveyed geometry for export and validation. Its visible soil
    // finish is baked into the terrain maps instead of drawn twice.
    ...(replacedBySoil ? { opacity: 0, alphaTest: 0.5 } : {}),
  }));
  // Ordered clearance separates meshes where connected paths overlap.
  const offset = 0.047 + order * 0.003;
  const { positions, colors, indices } = conformSurface(vertices, faces, grid, samples, offset);
  mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mesh.geometry.setIndex(indices);
  if (driven) settleDrivenSurface(mesh, road, grid, samples, offset);
  mesh.geometry.computeVertexNormals();
  mesh.name = spec.id;
  return mesh;
}

export async function exportRoadNetwork(network, grid, samples, seed, replacedRibbons = new Set()) {
  const groups = {};
  for (const road of network) {
    const key = road.spec.type === 'secondary' ? 'secondary' : 'tracks';
    const group = groups[key] ??= new THREE.Group();
    const inset = joinInset(road, network);
    if (PROTOTYPE_ROADS.has(road.spec.id)) {
      for (const mesh of buildPrototypeRoads(road, grid, samples, seed, inset)) group.add(mesh);
    } else {
      group.add(buildRibbon(road, grid, samples, seed, replacedRibbons.has(road.spec.id), inset));
    }
  }
  const files = new Map();
  for (const [key, object] of Object.entries(groups)) {
    object.name = `${key}-roads`;
    files.set(ROAD_GROUPS[key], await exportGlb(object));
  }
  return files;
}
