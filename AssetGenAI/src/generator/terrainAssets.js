import * as THREE from 'three';
import { PNG } from 'pngjs';
import { SAMPLE_STRIDE } from '../format.js';
import { exportGlb } from './glb.js';

export const TERRAIN_FILES = {
  model: 'terrain/terrain.glb', png: 'terrain/heightmap.png', binary: 'terrain/heightmap.bin',
  baseModel: 'base/base_surface.glb', transition: 'base/base_transition.glb', albedo: 'base/base_albedo.png',
};

function terrainMeshes(preset, { x, z }, samples) {
  const { base, materials } = preset;
  const groups = { 'desert-ground': [], 'base-surface': [], 'base-transition': [] };
  const all = new THREE.BufferGeometry();
  const positions = [], uv = [], colors = [], indices = [];
  const half = base.size / 2;
  const palette = ['sand', 'dirt', 'rock', 'sediment'].map((key) => ({
    dark: new THREE.Color(materials[key].dark), light: new THREE.Color(materials[key].light),
  }));
  const color = new THREE.Color(), blend = new THREE.Color();
  for (let r = 0, i = 0; r < z.length; r++) {
    for (let c = 0; c < x.length; c++, i++) {
      const [y, dirt, rock, silt, variation] = samples.subarray(i * SAMPLE_STRIDE, (i + 1) * SAMPLE_STRIDE);
      positions.push(x[c], y, z[r]);
      uv.push((x[c] - x[0]) / (x.at(-1) - x[0]), (z[r] - z[0]) / (z.at(-1) - z[0]));
      color.setRGB(0, 0, 0);
      const weights = [Math.max(0, 1 - dirt - rock - silt), dirt, rock, silt];
      for (let k = 0; k < weights.length; k++) {
        blend.copy(palette[k].dark).lerp(palette[k].light, 0.60 + 0.29 * variation);
        color.add(blend.multiplyScalar(weights[k]));
      }
      colors.push(color.r, color.g, color.b);
      if (c === x.length - 1 || r === z.length - 1) continue;
      const d = Math.max(Math.abs((x[c] + x[c + 1]) / 2 - (base.centerX ?? 0)), Math.abs((z[r] + z[r + 1]) / 2 - (base.centerZ ?? 0)));
      const faces = [i, i + x.length, i + 1, i + 1, i + x.length, i + x.length + 1];
      const key = d <= half ? 'base-surface' : d <= half + base.transitionWidth ? 'base-transition' : 'desert-ground';
      groups[key].push(...faces);
      indices.push(...faces);
    }
  }
  all.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  all.setIndex(indices);
  // Use the full terrain normals on both sides of each section seam.
  all.computeVertexNormals();
  function section(name, localUV = false) {
    const remap = new Map(), p = [], n = [], v = [], col = [];
    const normals = all.attributes.normal.array;
    const index = groups[name].map((global) => {
      if (!remap.has(global)) {
        remap.set(global, remap.size);
        const i = global * 3;
        p.push(positions[i], positions[i + 1], positions[i + 2]);
        n.push(normals[i], normals[i + 1], normals[i + 2]);
        col.push(colors[i], colors[i + 1], colors[i + 2]);
        if (localUV) v.push((positions[i] - (base.centerX ?? 0) + half) / base.size, (positions[i + 2] - (base.centerZ ?? 0) + half) / base.size);
        else v.push(uv[global * 2], uv[global * 2 + 1]);
      }
      return remap.get(global);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(v, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.92, vertexColors: true }));
    mesh.name = name;
    return mesh;
  }
  const whole = new THREE.Group();
  whole.name = 'terrain';
  for (const name of Object.keys(groups)) whole.add(section(name));
  const result = [whole, section('base-surface', true), section('base-transition')];
  all.dispose();
  return result;
}

function baseAlbedo(preset, png) {
  const source = PNG.sync.read(png);
  const size = preset.materials.resolution;
  const half = preset.base.size / 2;
  const data = Buffer.allocUnsafe(size ** 2 * 3);
  for (let r = 0, i = 0; r < size; r++) {
    const z = (preset.base.centerZ ?? 0) + ((r + 0.5) / size * 2 - 1) * half;
    const row = Math.max(0, Math.min(size - 1, (z / preset.terrain.depth + 0.5) * size - 0.5));
    const a = Math.floor(row), b = Math.min(size - 1, a + 1);
    for (let c = 0; c < size; c++) {
      const x = (preset.base.centerX ?? 0) + ((c + 0.5) / size * 2 - 1) * half;
      const col = Math.max(0, Math.min(size - 1, (x / preset.terrain.width + 0.5) * size - 0.5));
      const l = Math.floor(col), h = Math.min(size - 1, l + 1);
      const read = (px, pz, ch) => source.data[(pz * size + px) * 4 + ch];
      for (let ch = 0; ch < 3; ch++, i++) {
        const s = read(l, a, ch) * (1 - col + l) + read(h, a, ch) * (col - l);
        const t = read(l, b, ch) * (1 - col + l) + read(h, b, ch) * (col - l);
        data[i] = Math.round(s * (1 - row + a) + t * (row - a));
      }
    }
  }
  return PNG.sync.write({ width: size, height: size, data }, { colorType: 2, inputColorType: 2, inputHasAlpha: false });
}

export async function exportTerrainAssets(preset, grid, samples, heightfield, heightBytes, albedo) {
  const { minElevation, maxElevation, resolution } = preset.terrain;
  const range = maxElevation - minElevation;
  const data = Uint16Array.from(heightfield, (v) => Math.round(65535 * Math.max(0, Math.min(1, (v - minElevation) / range))));
  const [whole, base, transition] = terrainMeshes(preset, grid, samples);
  return new Map([
    [TERRAIN_FILES.model, await exportGlb(whole)],
    [TERRAIN_FILES.baseModel, await exportGlb(base)],
    [TERRAIN_FILES.transition, await exportGlb(transition)],
    [TERRAIN_FILES.binary, heightBytes],
    [TERRAIN_FILES.png, PNG.sync.write({ width: resolution, height: resolution, data: Buffer.from(data.buffer) },
      { bitDepth: 16, colorType: 0, inputColorType: 0, inputHasAlpha: false })],
    [TERRAIN_FILES.albedo, baseAlbedo(preset, albedo)],
  ]);
}
