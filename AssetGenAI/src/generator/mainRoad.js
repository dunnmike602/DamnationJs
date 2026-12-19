import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { PNG } from 'pngjs';
import { smoothstep } from './roadProfile.js';
import { randomFromSeed } from './terrain.js';
import { exportGlb } from './glb.js';
import { conformSurface } from './conformSurface.js';
import { embedRoadMaterial } from './glbMaterial.js';
import { generateRoadWear } from './roadWear.js';

export const ROAD_CLEARANCE = 0.035;

export function buildMainRoad(terrain, seed, grid, samples) {
  const { road } = terrain;
  const { spec, length, pointAt, half } = road;
  const { material } = spec;
  const noise = createNoise2D(randomFromSeed((seed ^ 0x749d5d65) >>> 0));
  const asphalt = new THREE.Color(material.asphalt); // Legacy configuration key for the road's base colour.
  const dust = new THREE.Color(material.dust);
  const paint = new THREE.Color(material.paint);
  const color = new THREE.Color();
  const sideSteps = Math.max(2, Math.ceil(spec.width / 0.20));
  const count = Math.ceil(length / 0.40);
  const centreOffsets = material.centreMarks && half > 0.15 ? [-0.12, -0.07, 0, 0.07, 0.12] : [0];
  const offsets = Array.from({ length: sideSteps + 1 }, (_, i) => -half + spec.width * i / sideSteps)
    .filter((across) => Math.abs(across) > 0.13 || Math.abs(across) === half);
  offsets.push(...centreOffsets);
  offsets.sort((a, b) => a - b);
  const columns = offsets.length;
  const position = new Float32Array((count + 1) * columns * 3);
  const colors = new Float32Array(position.length);
  const indices = new Uint32Array(count * (columns - 1) * 6);
  for (let row = 0, k = 0; row <= count; row++) {
    const along = length * row / count;
    for (let col = 0; col < columns; col++) {
      const i = row * columns + col;
      const across = offsets[col];
      const { x, z } = pointAt(along, across);
      position.set([x, terrain.elevationAt(x, z) + ROAD_CLEARANCE, z], i * 3);
      const edge = smoothstep(0.64, 1, Math.abs(across) / half);
      const wind = noise(along / 13.7, across * 0.8 - 37);
      const grain = noise(along / 1.15 + 17, across / 0.47);
      const drift = smoothstep(0.11, 0.81, wind + 0.12 * grain);
      color.copy(asphalt).multiplyScalar(1 + grain * 0.13 + wind * 0.10)
        .lerp(dust, 0.09 + 0.36 * edge + drift * (0.25 + 0.18 * edge));
      if (material.earth) {
        const rut = 1 - smoothstep(0.06, 0.47, Math.abs(Math.abs(across) - 0.46 * half));
        const exposedGrit = smoothstep(0.32, 0.68, grain);
        const wash = terrain.crossing?.cut(x, z, terrain.baseDistance(x, z)) ?? 0;
        color.lerp(dust, Math.min(0.65, 0.25 * exposedGrit + 0.16 * edge))
          .multiplyScalar(1 - 0.12 * rut - 0.12 * Math.min(1, wash / 2));
      }
      if (material.centreMarks && half > 0.15) {
        const dash = (along + 0.6) % 8;
        const painted = (1 - smoothstep(0.055, 0.105, Math.abs(across))) *
          smoothstep(0.25, 0.62, dash) * (1 - smoothstep(3.2, 3.65, dash));
        color.lerp(paint, painted * (0.69 - drift * 0.40 + grain * 0.14));
      }
      colors.set([color.r, color.g, color.b], i * 3);
      if (row < count && col < columns - 1) {
        indices.set([i, i + columns, i + 1, i + 1, i + columns, i + columns + 1], k);
        k += 6;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  if (terrain.crossing && grid && samples) {
    const overlay = conformSurface(Array.from({ length: position.length / 3 }, (_, i) =>
      [position[3 * i], position[3 * i + 2], colors[3 * i], colors[3 * i + 1], colors[3 * i + 2]]),
    Array.from(indices), grid, samples, ROAD_CLEARANCE);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(overlay.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(overlay.colors, 3));
    geometry.setIndex(overlay.indices);
  } else {
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  geometry.computeVertexNormals();
  if (material.wornTarmac) {
    const position = geometry.getAttribute('position');
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i);
      uv[2 * i] = THREE.MathUtils.clamp((road.acrossAt(x, z) + half) / spec.width, 0, 1);
      uv[2 * i + 1] = THREE.MathUtils.clamp(road.alongAt(x, z) / length, 0, 1);
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.getAttribute('color').array.fill(1);
  }
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.92, ...(material.wornTarmac ? { metalness: 0 } : {}),
  }));
  mesh.name = 'main-road';
  return mesh;
}

export async function exportMainRoad(terrain, seed, grid, samples) {
  const glb = await exportGlb(buildMainRoad(terrain, seed, grid, samples));
  if (!terrain.road.spec.material.wornTarmac) return glb;
  const { albedo, normal } = generateRoadWear(terrain, seed);
  return embedRoadMaterial(glb, albedo, normal);
}

export function buildRoadMask(terrain, size, network = []) {
  const { road, bounds } = terrain;
  const dx = (bounds.maxX - bounds.minX) / size, dz = (bounds.maxZ - bounds.minZ) / size;
  const feather = Math.min(dx, dz) * 0.5;
  const coverage = Buffer.alloc(size ** 2);
  for (let iz = 0, i = 0; road && iz < size; iz++) {
    const z = bounds.minZ + (iz + 0.5) * dz;
    for (let ix = 0; ix < size; ix++, i++) {
      const x = bounds.minX + (ix + 0.5) * dx;
      const along = road.alongAt(x, z);
      const lateral = road.half - Math.abs(road.acrossAt(x, z));
      const signed = Math.min(lateral, along, road.length - along);
      coverage[i] = Math.round(255 * smoothstep(-feather, feather, signed));
    }
  }
  // Rasterize each short segment only within its pixel bounds.
  for (const { rows, spec } of network) {
    const radius = spec.width / 2 + feather;
    const first = rows[0], last = rows.at(-1);
    for (let j = 1; j < rows.length; j++) {
      const a = rows[j - 1], b = rows[j];
      const col = (x) => Math.floor((x - bounds.minX) / dx);
      const row = (z) => Math.floor((z - bounds.minZ) / dz);
      for (let iz = Math.max(0, row(Math.min(a.z, b.z) - radius));
        iz <= Math.min(size - 1, row(Math.max(a.z, b.z) + radius)); iz++) {
        const z = bounds.minZ + (iz + 0.5) * dz;
        for (let ix = Math.max(0, col(Math.min(a.x, b.x) - radius));
          ix <= Math.min(size - 1, col(Math.max(a.x, b.x) + radius)); ix++) {
          const x = bounds.minX + (ix + 0.5) * dx;
          const vx = b.x - a.x, vz = b.z - a.z;
          const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz)));
          const distance = Math.hypot(x - a.x - t * vx, z - a.z - t * vz);
          const atStart = (x - first.x) * -first.nz + (z - first.z) * first.nx;
          const atEnd = (x - last.x) * last.nz - (z - last.z) * last.nx;
          const signed = Math.min(spec.width / 2 - distance,
            a.along < radius ? atStart : Infinity, last.along - b.along < radius ? atEnd : Infinity);
          const value = Math.round(255 * smoothstep(-feather, feather, signed));
          const i = iz * size + ix;
          coverage[i] = Math.max(coverage[i], value);
        }
      }
    }
  }
  return PNG.sync.write({ width: size, height: size, data: coverage }, {
    colorType: 0, inputColorType: 0, inputHasAlpha: false,
  });
}
