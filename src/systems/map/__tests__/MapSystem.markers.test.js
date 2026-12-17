import { describe, expect, it } from 'vitest';
import { MapSystem } from '../MapSystem.js';

describe('MapSystem markersFor', () => {
  it('returns only discovered location markers', () => {
    const map = new MapSystem();
    expect(map.locations.length).toBeGreaterThan(0);
    const first = map.locations[0];
    expect(map.markersFor([])).toEqual([]);
    expect(map.markersFor([first.id])).toEqual([
      { ...first, discovered: true },
    ]);
  });

  it('ignores unknown discovery ids', () => {
    const map = new MapSystem();
    expect(map.markersFor(['not-a-place'])).toEqual([]);
  });
});
