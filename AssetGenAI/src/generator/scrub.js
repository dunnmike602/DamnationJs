import { createNoise2D } from 'simplex-noise';
import { samplePreviewHeight } from '../format.js';
import { roadClearance } from './roadNetwork.js';
import { randomFromSeed } from './terrain.js';

export const SCRUB_FILE = 'data/vegetation_placement.json';

function inZone(zone, x, z, r) {
  return x - r >= zone.minX && x + r <= zone.maxX && z - r >= zone.minZ && z + r <= zone.maxZ;
}

const keepsClear = (finish, x, z, radius) => !finish || finish.hardstandClearance(x, z) >= radius + 0.5;

export function generateScrub(preset, terrain, network, grid, samples, rocks, finish = null) {
  const config = preset.scrub;
  if (!config) return null;
  if (![config.campPatches, config.desertPatches].every((n) => Number.isInteger(n) && n >= 0 && n <= 2000) ||
      !Number.isFinite(config.roadBuffer) || config.roadBuffer < 0 ||
      !Array.isArray(config.campZones) || (config.campPatches && !config.campZones.length) ||
      config.campZones.some((zone) =>
        ![zone.minX, zone.maxX, zone.minZ, zone.maxZ].every(Number.isFinite) ||
        zone.minX >= zone.maxX || zone.minZ >= zone.maxZ ||
        [zone.minX, zone.maxX, zone.minZ, zone.maxZ].some((v) => Math.abs(v) >= preset.base.size / 2))) {
    throw new Error('Invalid vegetation settings.');
  }
  const rng = randomFromSeed((preset.seed ^ 0x772acd77) >>> 0);
  const noise = createNoise2D(randomFromSeed((preset.seed ^ 0x639f1524) >>> 0));
  const { bounds } = terrain;
  const patches = [];
  const surveyed = network.filter(({ spec }) => !spec.surfaceOnly);
  for (const [area, count] of [['compound', config.campPatches], ['desert', config.desertPatches]]) {
    let remaining = count;
    for (let attempt = 0; remaining && attempt < count * 220; attempt++) {
      const zone = area === 'compound' ? config.campZones[Math.floor(rng() * config.campZones.length)] : bounds;
      const radius = area === 'compound' ? 0.9 + rng() * 1.65 : 1.4 + rng() ** 1.7 * 4.7;
      const x = zone.minX + rng() * (zone.maxX - zone.minX), z = zone.minZ + rng() * (zone.maxZ - zone.minZ);
      if (!inZone(zone, x, z, radius) || roadClearance(terrain, surveyed, x, z) < radius + config.roadBuffer ||
          (area === 'desert' && terrain.baseDistance(x, z) < radius + 1.5) ||
          patches.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + radius + 1.4)) continue;
      const y = samplePreviewHeight(grid, samples, x, z);
      const step = 5;
      const neighbours = [[x - step, z], [x + step, z], [x, z - step], [x, z + step]]
        .map(([px, pz]) => samplePreviewHeight(grid, samples, px, pz));
      const basin = Math.max(0, neighbours.reduce((a, b) => a + b, 0) / 4 - y);
      const slope = Math.hypot(neighbours[0] - neighbours[1], neighbours[2] - neighbours[3]) / (2 * step);
      const channels = Math.max(terrain.channel(x, z), terrain.crossing?.cut(x, z, terrain.baseDistance(x, z)) ?? 0);
      const aroundRock = rocks.some((p) => p.scale > 0.6 && Math.hypot(p.x - x, p.z - z) < radius + p.scale + 5);
      const cluster = Math.max(0, noise(x / 22, z / 22));
      if (area === 'desert' && (slope > 0.38 || rng() > 0.11 + 0.45 * cluster +
          Math.min(0.35, basin * 0.5 + 0.065 * channels) + (aroundRock ? 0.23 : 0))) continue;
      const density = Math.min(0.72, 0.1 + 0.26 * rng() + 0.2 * cluster + 0.07 * channels);
      patches.push({ area, x, y, z, radius, density, yaw: rng() * Math.PI * 2, shapeSeed: Math.floor(rng() * 0x100000000) });
      remaining--;
    }
    if (remaining) throw new Error(`Could not place ${remaining} of the requested ${area} scrub patches.`);
  }
  // Move only camp patches affected by new painted features after the usual seeded placement.
  for (const patch of patches) {
    if (patch.area !== 'compound') continue;
    const r = patch.radius;
    const clear = (x, z) => keepsClear(finish, x, z, r)
      && roadClearance(terrain, network, x, z) >= r + config.roadBuffer;
    if (clear(patch.x, patch.z)) continue;
    let moved = false;
    for (let attempt = 0; !moved && attempt < 2200; attempt++) {
      const zone = config.campZones[Math.floor(rng() * config.campZones.length)];
      const x = zone.minX + rng() * (zone.maxX - zone.minX);
      const z = zone.minZ + rng() * (zone.maxZ - zone.minZ);
      if (!inZone(zone, x, z, r) || !clear(x, z) ||
          patches.some((p) => p !== patch && Math.hypot(p.x - x, p.z - z) < p.radius + r + 1.4)) continue;
      Object.assign(patch, { x, z, y: samplePreviewHeight(grid, samples, x, z) });
      moved = true;
    }
    if (!moved) throw new Error('Could not clear the new compound surfaces of scrub.');
  }
  return { version: 1, units: 'metres', type: 'desert-scrub-patches', patches };
}

export function validateScrub(data, preset, terrain, network, grid, samples, finish = null) {
  const config = preset.scrub;
  let camp = 0, desert = 0;
  if (data.version !== 1 || data.units !== 'metres') throw new Error('Invalid vegetation distribution format.');
  for (const { area, x, y, z, radius, density, yaw, shapeSeed } of data.patches) {
    const inside = area === 'compound';
    const validZone = inside ? config.campZones.some((zone) => inZone(zone, x, z, radius)) :
      area === 'desert' && terrain.baseDistance(x, z) >= radius + 1.5;
    if (![x, y, z, radius, density, yaw, shapeSeed].every(Number.isFinite) || radius <= 0 ||
        density <= 0 || density >= 1 || !validZone || !inZone(terrain.bounds, x, z, radius) ||
        (inside && !keepsClear(finish, x, z, radius)) ||
        roadClearance(terrain, network, x, z) < radius + config.roadBuffer ||
        Math.abs(samplePreviewHeight(grid, samples, x, z) - y) > 0.0001) {
      throw new Error('A scrub patch leaves its usable area or overlaps a road.');
    }
    if (inside) camp++;
    else desert++;
  }
  if (camp !== config.campPatches || desert !== config.desertPatches) throw new Error('Incorrect scrub patch counts.');
  return { compoundPatches: camp, desertPatches: desert };
}
