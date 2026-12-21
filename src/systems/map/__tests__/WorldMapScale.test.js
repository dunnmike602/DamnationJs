import { describe, expect, it } from 'vitest';
import {
  FORT_SABLE_MAP_PIXEL,
  WORLD_MAP_HEIGHT,
  WORLD_MAP_HEIGHT_METRES,
  WORLD_MAP_WIDTH,
  WORLD_MAP_WIDTH_METRES,
  WORLD_SETTLEMENTS,
  worldMapScaleBarMetres,
  worldToGlobalMapPixel,
} from '../WorldMapCatalog.js';
import { METRES_PER_MILE } from '../../UnitSystem.js';

describe('world map scale', () => {
  it('spans 30 km by 20 km', () => {
    expect(WORLD_MAP_WIDTH_METRES).toBe(30_000);
    expect(WORLD_MAP_HEIGHT_METRES).toBe(20_000);
  });

  it('places the Fort Sable pin at image pixel X 193, Y 204', () => {
    const fort = WORLD_SETTLEMENTS.find((place) => place.id === 'fort-sable');
    expect(fort.pixelX).toBe(193);
    expect(fort.pixelY).toBe(204);
    expect(fort.u * WORLD_MAP_WIDTH).toBeCloseTo(193, 9);
    expect(fort.v * WORLD_MAP_HEIGHT).toBeCloseTo(204, 9);
    expect(FORT_SABLE_MAP_PIXEL).toEqual({ x: 193, y: 204 });
  });

  it('places a unit at the centre of the Fort Sable location on the Fort Sable pin', () => {
    expect(worldToGlobalMapPixel(0, 0)).toEqual({ x: 193, y: 204 });
  });

  it('places units from their world position relative to the 30 km by 20 km territory', () => {
    const east = worldToGlobalMapPixel(3000, 0);
    expect(east.x).toBeCloseTo(193 + (3000 * WORLD_MAP_WIDTH) / 30_000, 9);
    expect(east.y).toBeCloseTo(204, 9);

    const north = worldToGlobalMapPixel(0, 2000);
    expect(north.x).toBeCloseTo(193, 9);
    expect(north.y).toBeCloseTo(204 - (2000 * WORLD_MAP_HEIGHT) / 20_000, 9);

    const corner = worldToGlobalMapPixel(250, -250);
    expect(corner.x).toBeCloseTo(193 + (250 * WORLD_MAP_WIDTH) / 30_000, 9);
    expect(corner.y).toBeCloseTo(204 + (250 * WORLD_MAP_HEIGHT) / 20_000, 9);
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
