import { terrainHeight, terrainNoise } from '../environment/terrainHeight.js';
import { distanceToRegion } from './regionStreamer.js';
import {
  REGION_COLUMNS, REGION_ROWS, REGION_SIZE, WORLD_MIN_X, WORLD_MIN_Z, builtRegions,
} from './regionCatalog.js';

/**
 * Land seen from a distance on squares that are not built yet.
 * The letters follow the global map image: one letter per map square, north row first.
 * M grey mountains, R red mountains, F foothills, D dunes, S salt flat, V volcanic, C canyon land.
 */
const GLOBAL_MAP = [
  'MMRSFFFR',
  'DDMFFFCC',
  'DDDSFCCC',
  'FVVSFFCC',
  'MMVVFRRC',
];

/**
 * `height`: metres of the tallest ground. `ridge`: 1 gives sharp crests, 0 gives round hills.
 * `tint`: colour of the slopes, multiplied with the sand texture.
 */
const LANDFORMS = {
  M: { height: 150, ridge: 1, tint: [0.6, 0.62, 0.72] },
  R: { height: 130, ridge: 1, tint: [0.78, 0.5, 0.44] },
  F: { height: 48, ridge: 0.7, tint: [0.72, 0.7, 0.72] },
  D: { height: 13, ridge: 0.35, tint: [1, 1, 1] },
  S: { height: 1, ridge: 0, tint: [1, 1, 1] },
  V: { height: 34, ridge: 0.6, tint: [0.3, 0.31, 0.36] },
  C: { height: 58, ridge: 0.5, tint: [0.84, 0.52, 0.4] },
};

/** Metres beyond a built square over which the land rises to its full height. */
const RISE_METRES = 260;

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const smooth = (t) => t * t * (3 - 2 * t);

function landformOf(column, row) {
  const c = Math.min(REGION_COLUMNS - 1, Math.max(0, column));
  const r = Math.min(REGION_ROWS - 1, Math.max(0, row));
  return LANDFORMS[GLOBAL_MAP[REGION_ROWS - 1 - r][c]];
}

/** Landform values at a point, blended between the centres of the four nearest squares. */
function blendedLandform(x, z) {
  const gx = (x - WORLD_MIN_X) / REGION_SIZE - 0.5;
  const gz = (z - WORLD_MIN_Z) / REGION_SIZE - 0.5;
  const column = Math.floor(gx);
  const row = Math.floor(gz);
  const u = smooth(clamp01((gx - column - 0.2) / 0.6));
  const v = smooth(clamp01((gz - row - 0.2) / 0.6));
  const out = { height: 0, ridge: 0, tint: [0, 0, 0] };
  for (const [dc, dr, weight] of [
    [0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v],
  ]) {
    if (!weight) continue;
    const form = landformOf(column + dc, row + dr);
    out.height += form.height * weight;
    out.ridge += form.ridge * weight;
    for (let i = 0; i < 3; i += 1) out.tint[i] += form.tint[i] * weight;
  }
  return out;
}

function distanceToBuilt(x, z) {
  let nearest = Infinity;
  for (const region of builtRegions()) nearest = Math.min(nearest, distanceToRegion(x, z, region));
  return nearest;
}

/** 0 to 1. Broad ranges first, then shoulders and gullies. */
function relief(x, z, sharpness) {
  const layer = (metres, offset) => {
    const n = terrainNoise(x / metres + offset, z / metres - offset);
    const crest = 1 - Math.abs(2 * n - 1);
    return n + (crest * crest - n) * sharpness;
  };
  return 0.56 * layer(230, 11.3) + 0.27 * layer(96, 4.7) + 0.12 * layer(41, 19.1) + 0.05 * layer(19, 7.9);
}

/**
 * Ground height for distant views. It equals the real ground at the edge of every built
 * square and rises into the land of the global map beyond it.
 * @param {number} x
 * @param {number} z
 */
export function farHeight(x, z) {
  const away = distanceToBuilt(x, z);
  const ground = terrainHeight(x, z);
  if (away <= 0) return ground;
  const { height, ridge } = blendedLandform(x, z);
  return ground + height * smooth(clamp01(away / RISE_METRES)) * relief(x, z, ridge);
}

/**
 * Colour multiplier for the sand texture. Flat ground stays sand, slopes take the rock colour.
 * @param {number} x
 * @param {number} z
 * @param {number} up  Vertical part of the ground normal: 1 on flat ground.
 * @returns {[number, number, number]}
 */
export function farTint(x, z, up) {
  const rise = smooth(clamp01(distanceToBuilt(x, z) / RISE_METRES));
  const { tint, height } = blendedLandform(x, z);
  const slope = smooth(clamp01((1 - up) / 0.12));
  // Tall ground keeps some rock colour on its flat parts too.
  const rock = rise * Math.max(slope, clamp01(height / 150) * 0.45);
  return [1 + (tint[0] - 1) * rock, 1 + (tint[1] - 1) * rock, 1 + (tint[2] - 1) * rock];
}
