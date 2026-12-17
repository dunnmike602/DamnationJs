import { describe, expect, it } from 'vitest';
import { MapSystem } from '../MapSystem.js';

describe('MapSystem serialize / deserialize', () => {
  it('round-trips the exploration grid', () => {
    const map = new MapSystem();
    map.grid.revealAt(map.observerX, map.observerZ, 40);
    const data = map.serialize();
    expect(data).toBeTruthy();

    const other = new MapSystem();
    expect(other.deserialize(data)).toBe(true);
    expect(other.serialize()).toEqual(data);
  });

  it('resets when the data is missing or invalid', () => {
    const map = new MapSystem();
    map.grid.revealAt(map.observerX, map.observerZ, 40);
    expect(map.deserialize(null)).toBe(false);
    expect(map.deserialize({ version: -1 })).toBe(false);
  });
});
