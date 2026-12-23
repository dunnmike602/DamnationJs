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
  it('covers 8 by 5 regions of 500 m, 4 km by 2.5 km', () => {
    expect(REGION_COLUMNS).toBe(8);
    expect(REGION_ROWS).toBe(5);
    expect(REGION_SIZE).toBe(500);
    expect(REGIONS).toHaveLength(40);
    expect(WORLD_WIDTH).toBe(4000);
    expect(WORLD_DEPTH).toBe(2500);
    expect(WORLD_MIN_X).toBe(-750);
    expect(WORLD_MAX_X).toBe(3250);
    expect(WORLD_MIN_Z).toBe(-1750);
    expect(WORLD_MAX_Z).toBe(750);
  });

  it('keeps Fort Sable on its current square and reserves the centre region east of it', () => {
    const fort = regionById('fort-sable');
    const training = regionById('sable-training-area');
    const centre = regionById('centre');
    expect(fort).toMatchObject({
      column: 1,
      row: 3,
      minX: -250,
      maxX: 250,
      minZ: -250,
      maxZ: 250,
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
      centerZ: -500,
      built: true,
    });
    expect(centre).toMatchObject({
      column: 2,
      row: 3,
      centerX: 500,
      centerZ: 0,
      minX: 250,
      maxX: 750,
      minZ: -250,
      maxZ: 250,
      built: false,
    });
    expect(regionAt(0, 0)?.id).toBe('fort-sable');
    expect(regionAt(0, -500)?.id).toBe('sable-training-area');
    expect(regionAt(500, 0)?.id).toBe('centre');
    expect(catalogMatchesAuthoredSquares()).toBe(true);
    expect(fort.minX).toBe(FORT_SABLE_SQUARE.minX);
  });

  it('uses the shared-edge rule and leaves unbuilt cells unnamed', () => {
    expect(regionAt(0, -250)?.id).toBe('fort-sable');
    expect(regionAt(250, 0)?.id).toBe('centre');
    expect(regionAt(WORLD_MAX_X, WORLD_MAX_Z)?.column).toBe(7);
    expect(regionAt(WORLD_MAX_X, WORLD_MAX_Z)?.row).toBe(4);
    expect(regionAt(WORLD_MIN_X - 1, 0)).toBeNull();
    expect(districtAt(500, 0)).toBeNull();
    expect(REGIONS.filter((region) => region.built).map((region) => region.id)).toEqual([
      'sable-training-area',
      'fort-sable',
    ]);
  });

  it('keeps the playable clamp on the two built squares', () => {
    expect(terrainBounds()).toEqual({
      minX: -250,
      maxX: 250,
      minZ: -750,
      maxZ: 250,
    });
  });
});
