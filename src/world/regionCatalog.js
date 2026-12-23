import { FORT_SABLE_SQUARE, SOUTH_DESERT_SQUARE } from './fortSable.js';

/** Each region is one 500 m square on the existing terrain grid. */
export const REGION_SIZE = 500;
export const REGION_COLUMNS = 8;
export const REGION_ROWS = 5;

/** Fort Sable sits on map cell 2,2. Catalog rows count south to north, so row 3 is the second row from the north. */
const FORT_COLUMN = 1;
const FORT_ROW = 3;

export const WORLD_MIN_X = FORT_SABLE_SQUARE.minX - FORT_COLUMN * REGION_SIZE;
export const WORLD_MAX_X = WORLD_MIN_X + REGION_COLUMNS * REGION_SIZE;
export const WORLD_MIN_Z = FORT_SABLE_SQUARE.minZ - FORT_ROW * REGION_SIZE;
export const WORLD_MAX_Z = WORLD_MIN_Z + REGION_ROWS * REGION_SIZE;

export const WORLD_WIDTH = WORLD_MAX_X - WORLD_MIN_X;
export const WORLD_DEPTH = WORLD_MAX_Z - WORLD_MIN_Z;

const BUILT_IDS = Object.freeze({
  '1,3': 'fort-sable',
  '1,2': 'sable-training-area',
});

/**
 * @param {number} column
 * @param {number} row
 */
function regionId(column, row) {
  if (column === FORT_COLUMN + 1 && row === FORT_ROW) return 'centre';
  return BUILT_IDS[`${column},${row}`] ?? `region-${column}-${row}`;
}

function buildRegions() {
  const regions = [];
  for (let row = 0; row < REGION_ROWS; row += 1) {
    for (let column = 0; column < REGION_COLUMNS; column += 1) {
      const minX = WORLD_MIN_X + column * REGION_SIZE;
      const minZ = WORLD_MIN_Z + row * REGION_SIZE;
      const id = regionId(column, row);
      regions.push(Object.freeze({
        id,
        column,
        row,
        minX,
        maxX: minX + REGION_SIZE,
        minZ,
        maxZ: minZ + REGION_SIZE,
        centerX: minX + REGION_SIZE * 0.5,
        centerZ: minZ + REGION_SIZE * 0.5,
        built: id === 'fort-sable' || id === 'sable-training-area',
      }));
    }
  }
  return Object.freeze(regions);
}

/** All 40 catalog cells, west to east within each row, south to north. */
export const REGIONS = buildRegions();

/**
 * @param {string} id
 */
export function regionById(id) {
  return REGIONS.find((region) => region.id === id) ?? null;
}

export function builtRegions() {
  return REGIONS.filter((region) => region.built);
}

/**
 * Region that contains a world point.
 * Shared edges use the same rule as districtAt: the minimum edge is inside,
 * and the maximum edge belongs to the next cell. The outer world edges stay
 * inside the last cell so the catalog covers the whole rectangle.
 * @param {number} x
 * @param {number} z
 */
export function regionAt(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (x < WORLD_MIN_X || x > WORLD_MAX_X || z < WORLD_MIN_Z || z > WORLD_MAX_Z) return null;
  let column = Math.floor((x - WORLD_MIN_X) / REGION_SIZE);
  let row = Math.floor((z - WORLD_MIN_Z) / REGION_SIZE);
  if (column >= REGION_COLUMNS) column = REGION_COLUMNS - 1;
  if (row >= REGION_ROWS) row = REGION_ROWS - 1;
  if (column < 0) column = 0;
  if (row < 0) row = 0;
  return REGIONS[row * REGION_COLUMNS + column] ?? null;
}

/**
 * World corners of one region, clockwise from the south-west corner.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} region
 */
export function regionCorners(region) {
  return [
    { x: region.minX, z: region.minZ },
    { x: region.maxX, z: region.minZ },
    { x: region.maxX, z: region.maxZ },
    { x: region.minX, z: region.maxZ },
  ];
}

/** Confirm the catalog still sits on the authored Fort Sable and training squares. */
export function catalogMatchesAuthoredSquares() {
  const fort = regionById('fort-sable');
  const training = regionById('sable-training-area');
  return fort.minX === FORT_SABLE_SQUARE.minX
    && fort.maxX === FORT_SABLE_SQUARE.maxX
    && fort.minZ === FORT_SABLE_SQUARE.minZ
    && fort.maxZ === FORT_SABLE_SQUARE.maxZ
    && training.minX === SOUTH_DESERT_SQUARE.minX
    && training.maxX === SOUTH_DESERT_SQUARE.maxX
    && training.minZ === SOUTH_DESERT_SQUARE.minZ
    && training.maxZ === SOUTH_DESERT_SQUARE.maxZ;
}
