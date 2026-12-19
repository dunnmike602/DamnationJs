import { describe, expect, it } from 'vitest';
import { COMPOUND, FENCE_DEPTH, LAYOUT_SCALE, PLACEMENTS } from '../fortSableLayout.js';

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
  it('adds 1 m to each booth dimension while preserving the base elevation and barrier clearance', () => {
    const booth = byId('checkpoint-gate');
    const barrier = byId('barrier-gate');
    const originalBoothFit = 3 / 0.646 * 1.1;
    const originalWidth = 0.553 * originalBoothFit;
    const originalRoadsideEdge = (8.2 + originalWidth / 2) * LAYOUT_SCALE - originalWidth / 2;
    expect(booth.size.x).toBeCloseTo(originalWidth + 1, 9);
    expect(booth.size.z).toBeCloseTo(0.726 * originalBoothFit + 1, 9);
    expect(booth.size.y).toBe(5);
    expect(footprint(booth).minX).toBeCloseTo(originalRoadsideEdge, 9);
    expect(footprint(booth).minX).toBeGreaterThan(footprint(barrier).maxX);
    expect(booth.position.z).toBe(barrier.position.z);
    expect(barrier.size.x).toBe(1.1773);
    expect(barrier.size.y).toBeCloseTo(1.43, 9);
    expect(barrier.size.z).toBe(0.5631);
    expect(barrier.modelHeightScale).toBe(1.1);
    expect(booth.position.y - booth.size.y / 2).toBeCloseTo(COMPOUND.elevation + 0.04 - 1, 9);
    expect(barrier.position.y - barrier.size.y / 2).toBeCloseTo(COMPOUND.elevation + 0.04, 9);
  });
});

describe('Fort Sable guard towers', () => {
  it('keeps the complete tower footprints inside the fence', () => {
    const fenceHalf = FENCE_DEPTH * LAYOUT_SCALE / 2;
    for (const id of ['tower-nw', 'tower-ne', 'tower-sw', 'tower-se', 'tower-fallen']) {
      const record = byId(id);
      const box = footprint(record);
      expect(box.minX, id).toBeGreaterThan(COMPOUND.minX + fenceHalf);
      expect(box.minZ, id).toBeGreaterThan(COMPOUND.minZ + fenceHalf);
      expect(box.maxX, id).toBeLessThan(COMPOUND.maxX - fenceHalf);
      expect(box.maxZ, id).toBeLessThan(COMPOUND.maxZ - fenceHalf);
      expect(record.position.y - record.size.y / 2, id).toBeCloseTo(COMPOUND.elevation, 6);
    }
  });

  it('keeps both southwest tower models separate and leans tower3 against tower2', () => {
    const tower = byId('tower-sw');
    const leaning = byId('tower-fallen');
    expect(tower.model).toBe('models/FortSable/tower2.glb');
    expect(leaning.model).toBe('models/FortSable/tower3.glb');
    expect(tower.rotationY).toBe(0);
    expect(leaning.rotationZ).toBeCloseTo(-52 * Math.PI / 180, 9);
    expect(leaning.modelScale).toBe(tower.modelScale);
    expect(leaning.position.x).toBeGreaterThan(tower.position.x);
    expect(footprint(leaning).minX).toBeLessThan(footprint(tower).maxX);
    expect(leaning.orientedColliderMesh).toBe('tripo_part_0');
  });
});
