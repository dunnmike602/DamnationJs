import { Group, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { RANGE, addRangeLights, addRangeScoreboard } from '../fortSableRange.js';
import { BASE_OFFSET, LAYOUT_SCALE } from '../fortSableScale.js';

const SANDBAG_Z = -41.5;
const SANDBAG_DEPTH = 0.80325;

it('stands the firing-range scoreboard at the front of the moved range', () => {
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  });
  const group = new Group();
  addRangeScoreboard(group);
  addRangeLights(group);

  const board = group.getObjectByName('range-scoreboard');
  const p = board.getWorldPosition(new Vector3());
  const sandbagZ = SANDBAG_Z * LAYOUT_SCALE + BASE_OFFSET.z;
  expect(p.x).toBeCloseTo((RANGE.wall.startX + RANGE.wall.length / 2) * LAYOUT_SCALE + BASE_OFFSET.x, 6);
  expect(p.y).toBe(4);
  expect(p.z).toBeCloseTo(sandbagZ + SANDBAG_DEPTH / 2 + 0.85, 6);
  expect(p.z).toBeGreaterThan(sandbagZ);
  expect(board.rotation.y).toBe(0);

  const key = group.getObjectByName('range-fill-key').position;
  expect(key.x).toBeCloseTo((RANGE.wall.startX + RANGE.wall.length / 2) * LAYOUT_SCALE + BASE_OFFSET.x, 6);
  expect(key.z).toBeCloseTo(((RANGE.wall.z + RANGE.sign.z) / 2) * LAYOUT_SCALE + BASE_OFFSET.z, 6);

  vi.unstubAllGlobals();
});
