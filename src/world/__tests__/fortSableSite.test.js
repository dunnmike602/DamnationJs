import { beforeAll, describe, expect, it } from 'vitest';
import preset from '../../../AssetGenAI/config/environments/sable_001.js';
import { BASE_OFFSET as SITE_OFFSET } from '../../../AssetGenAI/config/fort-sable-site.js';
import { mountains } from '../../environment/assets/sable_grid.json';
import { initializeSableTerrain } from '../../environment/sableTerrainData.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { FORT_SABLE_SQUARE } from '../fortSable.js';
import { BASE_OFFSET, COMPOUND } from '../fortSableLayout.js';

function tallest(xs, zs) {
  let best = -Infinity;
  for (const x of xs) for (const z of zs) best = Math.max(best, terrainHeight(x, z));
  return best;
}
const span = (from, to, step = 2) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('Fort Sable site plan', () => {
  beforeAll(initializeSableTerrain);

  it('uses one compound position in the game and the terrain generator', () => {
    expect(SITE_OFFSET).toEqual(BASE_OFFSET);
  });

  it('leaves 50 m between the fence and the mountains to the north and east', () => {
    expect(mountains.eastFoot - COMPOUND.maxX).toBeCloseTo(50, 6);
    expect(mountains.northFoot - COMPOUND.maxZ).toBeCloseTo(50, 6);
  });

  it('raises the mountains against the north and east edges of the square', () => {
    const { maxX, maxZ } = FORT_SABLE_SQUARE;
    for (const from of [-400, -200, 0, 200, 300]) {
      expect(tallest(span(from, from + 80), span(maxZ - 40, maxZ)), `north ${from}`).toBeGreaterThan(14);
    }
    for (const from of [-400, -250, -100, 200, 350]) {
      expect(tallest(span(maxX - 40, maxX), span(from, from + 80)), `east ${from}`).toBeGreaterThan(14);
    }
  });

  it('sets the 180 m berm maze 200 m from the fence', () => {
    const { centerX, centerZ, size } = preset.maze;
    expect(size).toBe(120 * 1.5);
    const gapX = Math.max(0, COMPOUND.minX - (centerX + size / 2));
    const gapZ = Math.max(0, COMPOUND.minZ - (centerZ + size / 2));
    expect(Math.hypot(gapX, gapZ)).toBeCloseTo(200, 1);
  });
});
