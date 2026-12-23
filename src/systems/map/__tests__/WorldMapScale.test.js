import { describe, expect, it } from 'vitest';
import {
  FORT_SABLE_MAP_PIXEL,
  WORLD_MAP_HEIGHT,
  WORLD_MAP_HEIGHT_METRES,
  WORLD_MAP_WIDTH,
  WORLD_MAP_WIDTH_METRES,
  WORLD_SETTLEMENTS,
  worldMapScaleBarMetres,
  worldSettlementsFor,
  worldToGlobalMapPixel,
  SABLE_TRAINING_MAP_PIXEL,
} from '../WorldMapCatalog.js';
import { METRES_PER_MILE } from '../../UnitSystem.js';
import {
  REGIONS,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  regionAt,
  regionById,
  regionCorners,
} from '../../../world/regionCatalog.js';

const fortPixel = () => worldToGlobalMapPixel(0, 0);

describe('world map scale', () => {
  it('spans the 4 km by 2.5 km region catalog', () => {
    expect(WORLD_MAP_WIDTH_METRES).toBe(4000);
    expect(WORLD_MAP_HEIGHT_METRES).toBe(2500);
    expect(WORLD_MAP_WIDTH).toBe(1344);
    expect(WORLD_MAP_HEIGHT).toBe(757);
  });

  it('places the Fort Sable pin on the centre of its catalog square', () => {
    const fort = WORLD_SETTLEMENTS.find((place) => place.id === 'fort-sable');
    const pixel = fortPixel();
    expect(fort.pixelX).toBeCloseTo(pixel.x, 9);
    expect(fort.pixelY).toBeCloseTo(pixel.y, 9);
    expect(fort.u * WORLD_MAP_WIDTH).toBeCloseTo(pixel.x, 9);
    expect(fort.v * WORLD_MAP_HEIGHT).toBeCloseTo(pixel.y, 9);
    expect(FORT_SABLE_MAP_PIXEL.x).toBeCloseTo(pixel.x, 9);
    expect(FORT_SABLE_MAP_PIXEL.y).toBeCloseTo(pixel.y, 9);
  });

  it('places a unit at the centre of the Fort Sable location on the Fort Sable pin', () => {
    expect(worldToGlobalMapPixel(0, 0)).toEqual({
      x: FORT_SABLE_MAP_PIXEL.x,
      y: FORT_SABLE_MAP_PIXEL.y,
    });
  });

  it('places units from their world position on the 4 km by 2.5 km map', () => {
    const origin = fortPixel();
    const east = worldToGlobalMapPixel(500, 0);
    expect(east.x).toBeCloseTo(origin.x + (500 * WORLD_MAP_WIDTH) / 4000, 9);
    expect(east.y).toBeCloseTo(origin.y, 9);

    const north = worldToGlobalMapPixel(0, 500);
    expect(north.x).toBeCloseTo(origin.x, 9);
    expect(north.y).toBeCloseTo(origin.y - (500 * WORLD_MAP_HEIGHT) / 2500, 9);

    const corner = worldToGlobalMapPixel(250, -250);
    expect(corner.x).toBeCloseTo(origin.x + (250 * WORLD_MAP_WIDTH) / 4000, 9);
    expect(corner.y).toBeCloseTo(origin.y + (250 * WORLD_MAP_HEIGHT) / 2500, 9);

    const south = worldToGlobalMapPixel(0, -500);
    expect(south.x).toBeCloseTo(origin.x, 9);
    expect(south.y).toBeCloseTo(origin.y + (500 * WORLD_MAP_HEIGHT) / 2500, 9);
    expect(south.y).toBeGreaterThan(origin.y);
  });

  it('places the Sable Training Area pin on the square centre, south of Fort Sable', () => {
    const area = WORLD_SETTLEMENTS.find((place) => place.id === 'sable-training-area');
    const centre = worldToGlobalMapPixel(0, -500);
    const origin = fortPixel();
    expect(area.label).toBe('');
    expect(area.pixelX).toBeCloseTo(centre.x, 9);
    expect(area.pixelY).toBeCloseTo(centre.y, 9);
    expect(area.pixelX).toBeCloseTo(origin.x, 9);
    expect(area.pixelY).toBeGreaterThan(origin.y);
    expect(SABLE_TRAINING_MAP_PIXEL.x).toBeCloseTo(centre.x, 9);
    expect(worldSettlementsFor(['fort-sable']).map((place) => place.id)).toEqual(['fort-sable']);
    expect(worldSettlementsFor(['fort-sable', 'sable-training-area']).map((place) => place.id)).toEqual([
      'fort-sable',
      'sable-training-area',
    ]);
  });

  it('covers the whole map image with the 40-cell catalog', () => {
    expect(REGIONS).toHaveLength(40);
    expect(regionById('fort-sable')).toMatchObject({ minX: -250, maxX: 250, minZ: -250, maxZ: 250 });
    expect(regionAt(0, 0)?.id).toBe('fort-sable');
    const fort = regionById('fort-sable');
    const corners = regionCorners(fort).map((corner) => worldToGlobalMapPixel(corner.x, corner.z));
    const origin = fortPixel();
    expect(corners[0].x).toBeCloseTo(origin.x + (-250 * WORLD_MAP_WIDTH) / 4000, 9);
    expect(corners[0].y).toBeCloseTo(origin.y - (-250 * WORLD_MAP_HEIGHT) / 2500, 9);
    expect(corners[2].x).toBeCloseTo(origin.x + (250 * WORLD_MAP_WIDTH) / 4000, 9);
    expect(corners[2].y).toBeCloseTo(origin.y - (250 * WORLD_MAP_HEIGHT) / 2500, 9);
    const worldSouthWest = worldToGlobalMapPixel(WORLD_MIN_X, WORLD_MIN_Z);
    const worldNorthEast = worldToGlobalMapPixel(WORLD_MAX_X, WORLD_MAX_Z);
    expect(worldSouthWest.x).toBeCloseTo(0, 9);
    expect(worldSouthWest.y).toBeCloseTo(WORLD_MAP_HEIGHT, 9);
    expect(worldNorthEast.x).toBeCloseTo(WORLD_MAP_WIDTH, 9);
    expect(worldNorthEast.y).toBeCloseTo(0, 9);
  });

  it('rounds the bar to whole miles in imperial units', () => {
    expect(worldMapScaleBarMetres(8000, false)).toBeCloseTo(5 * METRES_PER_MILE, 6);
    expect(worldMapScaleBarMetres(1_000_000, false)).toBeCloseTo(50 * METRES_PER_MILE, 6);
  });

  it('rounds the bar to kilometres in metric units', () => {
    expect(worldMapScaleBarMetres(8000, true)).toBe(10_000);
    expect(worldMapScaleBarMetres(1, true)).toBe(500);
  });
});
