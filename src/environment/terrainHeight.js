export { sampleSableTerrain as terrainHeight } from './sableTerrainData.js';
import { sampleSableTerrain as terrainHeight } from './sableTerrainData.js';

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

export function terrainSlope(x, z) {
  const step = 4;
  const dx = (terrainHeight(x + step, z) - terrainHeight(x - step, z)) / (2 * step);
  const dz = (terrainHeight(x, z + step) - terrainHeight(x, z - step)) / (2 * step);
  return Math.hypot(dx, dz);
}
