import { PAD, ROAD } from '../world/fortSable.js';

export const WORLD_SIZE = 480;
export const ROAD_HALF_WIDTH = 7.5;
export const SHOULDER_WIDTH = 18;

/** Lateral blend from road deck to dune (metres). Wider = gentler bank, less tip. */
const ROAD_SHOULDER = 40;
const PAD_BLEND = 70;

function fade(t) {
  return t * t * (3 - 2 * t);
}

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return fade(t);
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

function fbm(x, z) {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let octave = 0; octave < 4; octave += 1) {
    sum += amplitude * terrainNoise(x * frequency, z * frequency);
    frequency *= 2;
    amplitude *= 0.5;
  }
  return sum;
}

function dunes(x, z) {
  const warpX = terrainNoise(x * 0.004, z * 0.004) - 0.5;
  const warpZ = terrainNoise(x * 0.004 + 19, z * 0.004 - 7) - 0.5;
  const px = x + warpX * 40;
  const pz = z + warpZ * 40;
  const broad = fbm(px * 0.0032, pz * 0.0032);
  const roll = fbm(px * 0.014 + 12, pz * 0.014 - 9);
  const grain = fbm(px * 0.028 + 4, pz * 0.028);
  const ridge = 1 - Math.abs(fbm(px * 0.009 + 8, pz * 0.009) * 2 - 1);
  const height = broad * 5 + roll * 8 + grain * 3.2 + ridge * ridge * 4.2 - 3.4;
  return Math.min(18, Math.max(0.3, height));
}

function shapedHeight(x, z) {
  const dx = Math.max(Math.abs(x - PAD.centerX) - PAD.half, 0);
  const dz = Math.max(Math.abs(z - PAD.centerZ) - PAD.half, 0);
  const outside = Math.hypot(dx, dz);
  if (outside <= 0) return PAD.elevation;
  const wobble = (terrainNoise(x * 0.01, z * 0.01) - 0.5) * 40;
  const blend = smoothstep(0, PAD_BLEND, outside + wobble);
  return PAD.elevation + (dunes(x, z) - PAD.elevation) * blend;
}

function roadProfile(z) {
  const span = ROAD.toZ - ROAD.fromZ;
  const t = span === 0 ? 1 : Math.min(1, Math.max(0, (z - ROAD.fromZ) / span));
  return ROAD.southHeight + (ROAD.northHeight - ROAD.southHeight) * fade(t);
}

export function terrainHeight(x, z) {
  const base = shapedHeight(x, z);
  if (z < ROAD.fromZ || z > ROAD.toZ) return base;
  const lateral = Math.abs(x - ROAD.x);
  if (lateral >= ROAD.halfWidth + ROAD_SHOULDER) return base;
  const ramp = roadProfile(z);
  // Keep a short flat apron past the asphalt so climbing the bank is not a cliff.
  const deck = ROAD.halfWidth + 3.5;
  if (lateral <= deck) return ramp;
  const blend = smoothstep(deck, ROAD.halfWidth + ROAD_SHOULDER, lateral);
  // Ease the falloff so mid-bank stays closer to road height.
  const soft = blend * blend;
  return ramp + (base - ramp) * soft;
}

export function terrainSlope(x, z) {
  const step = 4;
  const dx = (terrainHeight(x + step, z) - terrainHeight(x - step, z)) / (2 * step);
  const dz = (terrainHeight(x, z + step) - terrainHeight(x, z - step)) / (2 * step);
  return Math.hypot(dx, dz);
}
