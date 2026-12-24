import { describe, expect, it } from 'vitest';
import { FORT_SABLE_SQUARE, SOUTH_DESERT_SQUARE, terrainBounds } from '../fortSable.js';
import {
  REGIONS,
  REGION_COLUMNS,
  REGION_ROWS,
  REGION_SIZE,
  WORLD_DEPTH,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  WORLD_WIDTH,
  catalogMatchesAuthoredSquares,
  regionAt,
  regionById,
} from '../regionCatalog.js';
import { districtAt } from '../districts.js';

describe('open world region catalog', () => {
  it('covers 8 by 5 regions of 1000 m, 8 km by 5 km', () => {
    expect(REGION_COLUMNS).toBe(8);
    expect(REGION_ROWS).toBe(5);
    expect(REGION_SIZE).toBe(1000);
    expect(REGIONS).toHaveLength(40);
    expect(WORLD_WIDTH).toBe(8000);
    expect(WORLD_DEPTH).toBe(5000);
    expect(WORLD_MIN_X).toBe(-1500);
    expect(WORLD_MAX_X).toBe(6500);
    expect(WORLD_MIN_Z).toBe(-3500);
    expect(WORLD_MAX_Z).toBe(1500);
  });

  it('keeps Fort Sable centred on its square and reserves the centre region east of it', () => {
    const fort = regionById('fort-sable');
    const training = regionById('sable-training-area');
    const centre = regionById('centre');
    expect(fort).toMatchObject({
      column: 1,
      row: 3,
      minX: -500,
      maxX: 500,
      minZ: -500,
      maxZ: 500,
      centerX: 0,
      centerZ: 0,
      built: true,
    });
    expect(training).toMatchObject({
      column: 1,
      row: 2,
      minX: SOUTH_DESERT_SQUARE.minX,
      maxX: SOUTH_DESERT_SQUARE.maxX,
      minZ: SOUTH_DESERT_SQUARE.minZ,
      maxZ: SOUTH_DESERT_SQUARE.maxZ,
      centerX: 0,
      centerZ: -1000,
      built: true,
    });
    expect(centre).toMatchObject({
      column: 2,
      row: 3,
      centerX: 1000,
      centerZ: 0,
      minX: 500,
      maxX: 1500,
      minZ: -500,
      maxZ: 500,
      built: false,
    });
    expect(regionAt(0, 0)?.id).toBe('fort-sable');
    expect(regionAt(0, -1000)?.id).toBe('sable-training-area');
    expect(regionAt(1000, 0)?.id).toBe('centre');
    expect(catalogMatchesAuthoredSquares()).toBe(true);
    expect(fort.minX).toBe(FORT_SABLE_SQUARE.minX);
  });

  it('uses the shared-edge rule and leaves unbuilt cells unnamed', () => {
    expect(regionAt(0, -500)?.id).toBe('fort-sable');
    expect(regionAt(500, 0)?.id).toBe('centre');
    expect(regionAt(WORLD_MAX_X, WORLD_MAX_Z)?.column).toBe(7);
    expect(regionAt(WORLD_MAX_X, WORLD_MAX_Z)?.row).toBe(4);
    expect(regionAt(WORLD_MIN_X - 1, 0)).toBeNull();
    expect(districtAt(1000, 0)).toBeNull();
    expect(REGIONS.filter((region) => region.built).map((region) => region.id)).toEqual([
      'sable-training-area',
      'fort-sable',
    ]);
  });

  it('keeps the playable clamp on the two built squares', () => {
    expect(terrainBounds()).toEqual({
      minX: -500,
      maxX: 500,
      minZ: -1500,
      maxZ: 500,
    });
  });
});
