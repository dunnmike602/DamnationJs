import { describe, expect, it } from 'vitest';
import { COMPOUND, LAYOUT_SCALE, PLACEMENTS } from '../fortSableLayout.js';

const byId = (id) => PLACEMENTS.find((record) => record.id === id);

function footprint({ position, size, rotationY }) {
  const c = Math.abs(Math.cos(rotationY));
  const s = Math.abs(Math.sin(rotationY));
  const halfX = (size.x * c + size.z * s) / 2;
  const halfZ = (size.x * s + size.z * c) / 2;
  return {
    minX: position.x - halfX, maxX: position.x + halfX,
    minZ: position.z - halfZ, maxZ: position.z + halfZ,
  };
}

describe('Fort Sable firing range', () => {
  it('joins the backstop and side walls without a gap or overlap at either corner', () => {
    const back = PLACEMENTS.filter(({ id }) => id.startsWith('range-wall-')).map(footprint);
    const west = PLACEMENTS.filter(({ id }) => id.startsWith('range-side-w-')).map(footprint);
    const east = PLACEMENTS.filter(({ id }) => id.startsWith('range-side-e-')).map(footprint);
    expect([back.length, west.length, east.length]).toEqual([3, 5, 5]);
    expect(back[0].minX).toBeCloseTo(west[0].minX, 9);
    expect(back.at(-1).maxX).toBeCloseTo(east[0].maxX, 9);
    expect(back[0].maxZ).toBeCloseTo(west[0].minZ, 9);
    expect(back.at(-1).maxZ).toBeCloseTo(east[0].minZ, 9);

    for (let i = 1; i < back.length; i += 1) expect(back[i].minX).toBeCloseTo(back[i - 1].maxX, 9);
    for (const side of [west, east]) {
      for (let i = 1; i < side.length; i += 1) expect(side[i].minZ).toBeCloseTo(side[i - 1].maxZ, 9);
    }

    expect(footprint(byId('range-sign-sw')).maxX).toBeLessThan(back[0].minX);
    expect(footprint(byId('range-sign-se')).minX).toBeGreaterThan(back.at(-1).maxX);
  });
});

describe('Fort Sable checkpoint', () => {
  it('raises the booth and barrier without changing their footprints or base elevation', () => {
    const booth = byId('checkpoint-gate');
    const barrier = byId('barrier-gate');
    const originalBoothFit = 3 / 0.646 * 1.1;
    expect(booth.size.x).toBeCloseTo(0.553 * originalBoothFit, 9);
    expect(booth.size.z).toBeCloseTo(0.726 * originalBoothFit, 9);
    expect(booth.position.x - booth.size.x / 2 * LAYOUT_SCALE).toBeCloseTo(8.2 * LAYOUT_SCALE, 9);
    expect(booth.size.y).toBe(4);
    expect(barrier.size.x).toBe(1.1773);
    expect(barrier.size.y).toBeCloseTo(1.43, 9);
    expect(barrier.size.z).toBe(0.5631);
    expect(barrier.modelHeightScale).toBe(1.1);
    for (const { position, size } of [booth, barrier]) {
      expect(position.y - size.y / 2).toBeCloseTo(COMPOUND.elevation + 0.04, 9);
    }
  });
});
