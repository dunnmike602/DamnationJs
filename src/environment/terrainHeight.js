import { sampleSableTerrain } from './sableTerrainData.js';
import { FORT_SABLE_AUTHORED, inSquare } from '../world/fortSable.js';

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

/** Metres beyond the authored south edge over which desert relief takes over. */
const SOUTH_BLEND_METRES = 48;
/** The other three edges end on high ground, so they ease down over a longer run. */
const EDGE_BLEND_METRES = 120;
/** Distance along the edge that is averaged at the far end of the blend. */
const EDGE_SMOOTH_METRES = 150;
const EDGE_SAMPLES = 6;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Open desert height outside the authored Fort Sable ground.
 * The authored edge matches exactly, then eases into low desert relief.
 * @param {number} x
 * @param {number} z
 */
export function desertHeight(x, z) {
  const desert = 4
    + (terrainNoise(x * 0.035, z * 0.035) - 0.5) * 2.4
    + (terrainNoise(x * 0.012, z * 0.012) - 0.5) * 4.2;
  const seamX = clamp(x, FORT_SABLE_AUTHORED.minX, FORT_SABLE_AUTHORED.maxX);
  const seamZ = clamp(z, FORT_SABLE_AUTHORED.minZ, FORT_SABLE_AUTHORED.maxZ);
  const away = Math.hypot(
    (x - seamX) / EDGE_BLEND_METRES,
    (z - seamZ) / (z < seamZ ? SOUTH_BLEND_METRES : EDGE_BLEND_METRES),
  );
  if (away >= 1) return desert;
  const east = Math.abs(x - seamX) / EDGE_BLEND_METRES;
  const north = Math.max(0, z - seamZ) / EDGE_BLEND_METRES;
  const seam = smoothedEdge(seamX, seamZ, north * EDGE_SMOOTH_METRES, east * EDGE_SMOOTH_METRES);
  return seam + (desert - seam) * fade(away);
}

/**
 * Authored edge height averaged along the edge. The reach grows with distance, so small
 * bumps on the edge fade out instead of stretching into long grooves.
 */
function smoothedEdge(x, z, reachX, reachZ) {
  if (reachX === 0 && reachZ === 0) return sampleSableTerrain(x, z);
  let sum = 0;
  let total = 0;
  for (let i = -EDGE_SAMPLES; i <= EDGE_SAMPLES; i += 1) {
    const t = i / (EDGE_SAMPLES + 1);
    const weight = 1 - Math.abs(t);
    sum += weight * sampleSableTerrain(
      clamp(x + t * reachX, FORT_SABLE_AUTHORED.minX, FORT_SABLE_AUTHORED.maxX),
      clamp(z + t * reachZ, FORT_SABLE_AUTHORED.minZ, FORT_SABLE_AUTHORED.maxZ),
    );
    total += weight;
  }
  return sum / total;
}

/**
 * Ground height anywhere in the world.
 * Fort Sable keeps the authored grid. Everything around it uses desert relief.
 * Other channels stay on the Fort Sable sample, which clamps outside that grid.
 * @param {number} x
 * @param {number} z
 * @param {number} [channel]
 */
export function terrainHeight(x, z, channel = 0) {
  if (channel !== 0) return sampleSableTerrain(x, z, channel);
  return inSquare(x, z, FORT_SABLE_AUTHORED) ? sampleSableTerrain(x, z) : desertHeight(x, z);
}

export function terrainSlope(x, z) {
  const step = 4;
  const dx = (terrainHeight(x + step, z) - terrainHeight(x - step, z)) / (2 * step);
  const dz = (terrainHeight(x, z + step) - terrainHeight(x, z - step)) / (2 * step);
  return Math.hypot(dx, dz);
}
