import { describe, expect, it } from 'vitest';
import {
  WORLD_MAP_HEIGHT_METRES,
  WORLD_MAP_WIDTH_METRES,
  worldMapScaleBarMetres,
} from '../WorldMapCatalog.js';
import { METRES_PER_MILE } from '../../UnitSystem.js';

describe('world map scale', () => {
  it('spans 50 miles by 30 miles', () => {
    expect(WORLD_MAP_WIDTH_METRES).toBeCloseTo(50 * METRES_PER_MILE, 6);
    expect(WORLD_MAP_HEIGHT_METRES).toBeCloseTo(30 * METRES_PER_MILE, 6);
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
