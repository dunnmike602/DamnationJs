import * as THREE from 'three';
import { makeRng } from '../environment/rng.js';
import { terrainHeight, terrainSlope } from '../environment/terrainHeight.js';
import { sampleSableTerrain } from '../environment/sableTerrainData.js';
import grid from '../environment/assets/sable_grid.json';
import rockData from '../environment/assets/sable_rock_placement.json';
import { COMPOUND } from './fortSableLayout.js';
import { fortSableTerrainBounds } from './fortSable.js';

const EDGE_INSET = 4;
const COMPOUND_CLEARANCE = 6;

export function hashText(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function hashPlacement(placement, salt) {
  return hashText(`${placement.model}:${placement.x.toFixed(3)}:${placement.z.toFixed(3)}:${salt}`);
}

export function roadPaths() {
  return [
    { id: 'main-road', width: grid.mainRoad.width, points: [grid.mainRoad.start, grid.mainRoad.end] },
    ...grid.roads.map(({ id, width, points }) => ({ id, width, points })),
  ];
}

function distanceToSegment(x, z, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = dx * dx + dz * dz;
  let t = length > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / length : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

const PATHS = roadPaths();

/** Distance from a point to the edge of the nearest road or pad. Negative values are on the road. */
export function distanceToRoads(x, z) {
  let best = Infinity;
  for (const path of PATHS) {
    for (let i = 0; i < path.points.length - 1; i += 1) {
      const distance = distanceToSegment(x, z, path.points[i], path.points[i + 1]) - path.width / 2;
      if (distance < best) best = distance;
    }
  }
  return best;
}

export function isClearGround(x, z, radius = 0, roadClearance = 1.5) {
  const bounds = fortSableTerrainBounds();
  if (x < bounds.minX + EDGE_INSET || x > bounds.maxX - EDGE_INSET) return false;
  if (z < bounds.minZ + EDGE_INSET || z > bounds.maxZ - EDGE_INSET) return false;
  if (x > COMPOUND.minX - COMPOUND_CLEARANCE - radius && x < COMPOUND.maxX + COMPOUND_CLEARANCE + radius
    && z > COMPOUND.minZ - COMPOUND_CLEARANCE - radius && z < COMPOUND.maxZ + COMPOUND_CLEARANCE + radius) return false;
  if (distanceToRoads(x, z) < roadClearance + radius) return false;
  return true;
}

/**
 * Companion rocks around the existing outcrops, boulders, and larger rocks.
 * Each group has medium rocks close to the main rock and smaller fragments around them.
 */
export function createCompanionPlacements(placements = rockData.placements) {
  const companions = [];
  const modelIds = rockData.models.map(({ id }) => id);
  for (const placement of placements) {
    const large = placement.type === 'outcrops' || placement.type === 'boulders';
    const mediumRock = placement.type === 'rocks' && placement.scale >= 0.6;
    if (!large && !mediumRock) continue;
    const rng = makeRng(hashPlacement(placement, 'companions'));
    const mediumCount = large ? 2 + Math.floor(rng() * 3) : (rng() < 0.7 ? 1 : 2);
    const fragmentCount = large ? 2 + Math.floor(rng() * 3) : 1 + Math.floor(rng() * 2);
    const start = rng() * Math.PI * 2;
    const clusterSide = rng() * Math.PI * 2;

    const add = (kind, index, count) => {
      const spread = kind === 'medium' ? 1.9 : 2.8;
      const angle = start + clusterSide * 0.35 + ((index + rng() * 0.6) / count) * spread
        + (kind === 'fragment' ? Math.PI * (0.6 + rng() * 0.8) : 0);
      const scale = kind === 'medium'
        ? placement.scale * (large ? 0.42 + rng() * 0.3 : 0.45 + rng() * 0.25)
        : placement.scale * (0.12 + rng() * 0.14);
      const reach = placement.scale * (kind === 'medium' ? 0.62 + rng() * 0.55 : 1.05 + rng() * 0.9)
        + scale * 0.45;
      const x = placement.x + Math.cos(angle) * reach;
      const z = placement.z + Math.sin(angle) * reach;
      if (!isClearGround(x, z, scale)) return;
      if (terrainSlope(x, z) > 0.75) return;
      const ground = terrainHeight(x, z);
      const burial = kind === 'medium' ? 0.12 + rng() * 0.16 : 0.2 + rng() * 0.2;
      companions.push({
        model: modelIds[Math.floor(rng() * modelIds.length)],
        type: kind === 'medium' ? 'companion' : 'fragment',
        parent: placement,
        x,
        y: ground - scale * burial,
        z,
        yaw: rng() * Math.PI * 2,
        scale,
        variant: Math.floor(rng() * 4),
      });
    };

    for (let i = 0; i < mediumCount; i += 1) add('medium', i, mediumCount);
    for (let i = 0; i < fragmentCount; i += 1) add('fragment', i, fragmentCount);
  }
  return companions;
}

/**
 * Loose groups of small stones across the open desert.
 * The groups are denser near existing rocks, in the wash, and at the base of slopes.
 */
export function createLooseStonePlacements(placements = rockData.placements) {
  const stones = [];
  const modelIds = rockData.models.map(({ id }) => id);
  const bounds = fortSableTerrainBounds();
  const rng = makeRng(hashText('fort-sable-loose-stones'));
  const cell = 9;
  const anchors = placements.filter((placement) => placement.type !== 'stones');

  for (let z = bounds.minZ + EDGE_INSET; z < bounds.maxZ - EDGE_INSET; z += cell) {
    for (let x = bounds.minX + EDGE_INSET; x < bounds.maxX - EDGE_INSET; x += cell) {
      const cx = x + rng() * cell;
      const cz = z + rng() * cell;
      if (!isClearGround(cx, cz, 0.5, 3)) continue;

      let nearRock = false;
      for (const anchor of anchors) {
        if (Math.abs(anchor.x - cx) < 9 && Math.abs(anchor.z - cz) < 9
          && Math.hypot(anchor.x - cx, anchor.z - cz) < 7 + anchor.scale * 2) {
          nearRock = true;
          break;
        }
      }
      const deposit = sampleSableTerrain(cx, cz, 3);
      const slope = terrainSlope(cx, cz);
      const patch = Math.sin(cx * 0.071 + Math.sin(cz * 0.053) * 2.1) * Math.sin(cz * 0.067 + cx * 0.013);
      let chance = 0.07 + Math.max(0, patch) * 0.16;
      if (nearRock) chance += 0.38;
      chance += deposit * 0.3;
      if (slope > 0.12 && slope < 0.45) chance += 0.12;
      if (slope > 0.6) chance *= 0.3;
      if (rng() > chance) continue;

      const count = 2 + Math.floor(rng() * (nearRock ? 6 : 4));
      const groupRadius = 0.8 + rng() * 1.8;
      for (let i = 0; i < count; i += 1) {
        const angle = rng() * Math.PI * 2;
        const distance = Math.sqrt(rng()) * groupRadius;
        const sx = cx + Math.cos(angle) * distance;
        const sz = cz + Math.sin(angle) * distance;
        if (!isClearGround(sx, sz, 0.2, 2.5)) continue;
        const scale = 0.07 + rng() * rng() * 0.2;
        stones.push({
          model: modelIds[Math.floor(rng() * modelIds.length)],
          type: 'loose-stone',
          x: sx,
          y: terrainHeight(sx, sz) - scale * (0.25 + rng() * 0.25),
          z: sz,
          yaw: rng() * Math.PI * 2,
          scale,
          scaleY: 0.55 + rng() * 0.35,
          variant: Math.floor(rng() * 4),
        });
      }
    }
  }
  return stones;
}

/** Split placements into square chunks so that distant small stones can be hidden. */
export function chunkPlacements(placements, size) {
  const chunks = new Map();
  for (const placement of placements) {
    const key = `${Math.floor(placement.x / size)}:${Math.floor(placement.z / size)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(placement);
  }
  return [...chunks.values()];
}