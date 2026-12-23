import { sampleSableTerrain } from './sableTerrainData.js';
import {
  FORT_SABLE_SQUARE,
  SOUTH_DESERT_SQUARE,
  inSquare,
} from '../world/fortSable.js';

export { sampleSableTerrain };

function fade(t) {
  return t * t * (3 - 2 * t);
}

function hash(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function terrainNoise(x, z) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = fade(x - x0);
  const tz = fade(z - z0);
  const a = hash(x0, z0);
  const b = hash(x0 + 1, z0);
  const c = hash(x0, z0 + 1);
  const d = hash(x0 + 1, z0 + 1);
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

/** Metres south of the Fort Sable edge over which desert relief takes over. */
const SOUTH_DESERT_BLEND_METRES = 48;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Open desert height for the south square.
 * The shared edge matches Fort Sable, then eases into low desert relief.
 * @param {number} x
 * @param {number} z
 */
export function southDesertHeight(x, z) {
  const seamX = clamp(x, FORT_SABLE_SQUARE.minX, FORT_SABLE_SQUARE.maxX);
  const seam = sampleSableTerrain(seamX, FORT_SABLE_SQUARE.minZ);
  const desert = 4
    + (terrainNoise(x * 0.035, z * 0.035) - 0.5) * 2.4
    + (terrainNoise(x * 0.012, z * 0.012) - 0.5) * 4.2;
  const into = Math.max(0, FORT_SABLE_SQUARE.minZ - z);
  const t = fade(Math.min(1, into / SOUTH_DESERT_BLEND_METRES));
  return seam + (desert - seam) * t;
}

/**
 * Ground height for the loaded world squares.
 * Fort Sable keeps the authored grid. The south square uses desert relief.
 * Other channels stay on the Fort Sable sample, which clamps outside that grid.
 * @param {number} x
 * @param {number} z
 * @param {number} [channel]
 */
export function terrainHeight(x, z, channel = 0) {
  if (channel !== 0) return sampleSableTerrain(x, z, channel);
  if (z < FORT_SABLE_SQUARE.minZ && inSquare(x, z, SOUTH_DESERT_SQUARE)) {
    return southDesertHeight(x, z);
  }
  return sampleSableTerrain(x, z);
}

export function terrainSlope(x, z) {
  const step = 4;
  const dx = (terrainHeight(x + step, z) - terrainHeight(x - step, z)) / (2 * step);
  const dz = (terrainHeight(x, z + step) - terrainHeight(x, z - step)) / (2 * step);
  return Math.hypot(dx, dz);
}
