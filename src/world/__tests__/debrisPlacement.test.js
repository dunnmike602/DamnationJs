import { describe, expect, it } from 'vitest';
import { Box3 } from 'three';
import { BASE_OFFSET, COMPOUND, PLACEMENTS } from '../fortSableLayout.js';

const DEBRIS_FILES = [1, 2, 3, 4].map((n) => `models/desert/debris${n}.glb`);

const PARADE_POSITIONS = [
  [-27, 36.5], [-15, 36.5], [-3, 36.5], [12, 36.5], [26, 36.5],
  [-27, -6.5], [-14, -6.5], [-1, -6.5], [13, -6.5], [27, -6.5],
  [-33.5, -1], [-33.5, 7], [-33.5, 16], [-33.5, 25], [-33.5, 32],
  [33.5, -1], [33.5, 8], [33.5, 17], [33.5, 24], [33.5, 32],
];

const CAMP_POSITIONS = [
  [-88, 82], [-70, 88], [-50, 91], [-24, 88], [-18, 72],
  [18, 88], [34, 78], [48, 90], [62, 76], [96, 70],
  [92, 42], [88, 18], [90, -8], [94, -36], [86, -88],
  [70, -86], [42, -91], [-12, -92], [-30, -86], [-48, -72],
  [-88, -70], [-94, -46], [-92, -12], [-90, 18], [-88, 48],
  [-52, 48], [64, 32], [66, -24], [-22, -24], [36, -18],
];

describe('fixed debris positions', () => {
  const parade = PLACEMENTS.filter((record) => record.debrisArea === 'parade');
  const camp = PLACEMENTS.filter((record) => record.debrisArea === 'camp');

  it('places 20 debris objects around the parade ground at the fixed positions', () => {
    expect(parade).toHaveLength(20);
    parade.forEach((record, index) => {
      expect(record.position.x).toBeCloseTo(PARADE_POSITIONS[index][0] + BASE_OFFSET.x, 9);
      expect(record.position.z).toBeCloseTo(PARADE_POSITIONS[index][1] + BASE_OFFSET.z, 9);
      expect(record.position.y - record.size.y / 2).toBeCloseTo(COMPOUND.elevation + 0.19, 9);
    });
  });

  it('places 30 debris objects around the camp at the fixed positions', () => {
    expect(camp.length).toBeGreaterThanOrEqual(30);
    CAMP_POSITIONS.forEach((spot, index) => {
      const record = camp[index];
      expect(record.position.x).toBeCloseTo(spot[0] + BASE_OFFSET.x, 9);
      expect(record.position.z).toBeCloseTo(spot[1] + BASE_OFFSET.z, 9);
      expect(record.position.y - record.size.y / 2).toBeCloseTo(COMPOUND.elevation, 9);
      expect(record.position.x).toBeGreaterThan(COMPOUND.minX);
      expect(record.position.x).toBeLessThan(COMPOUND.maxX);
      expect(record.position.z).toBeGreaterThan(COMPOUND.minZ);
      expect(record.position.z).toBeLessThan(COMPOUND.maxZ);
    });
  });

  it('adds 100 more fixed camp debris pieces inside the fence', () => {
    expect(camp).toHaveLength(130);
    const extra = camp.slice(30);
    expect(extra).toHaveLength(100);
    for (const record of extra) {
      expect(record.position.x).toBeGreaterThan(COMPOUND.minX + 8);
      expect(record.position.x).toBeLessThan(COMPOUND.maxX - 8);
      expect(record.position.z).toBeGreaterThan(COMPOUND.minZ + 8);
      expect(record.position.z).toBeLessThan(COMPOUND.maxZ - 8);
      expect(record.position.y - record.size.y / 2).toBeCloseTo(COMPOUND.elevation, 9);
      expect(DEBRIS_FILES).toContain(record.model);
    }
  });

  it('uses the four debris models and keeps their original scale', () => {
    const all = [...parade, ...camp];
    expect(new Set(all.map((record) => record.model))).toEqual(new Set(DEBRIS_FILES));
    for (const record of all) {
      expect(record.keepScale).toBe(true);
      expect(record.modelScale).toBe(1);
      expect(record.solid).toBe(false);
      expect(record.alwaysVisible).toBe(true);
    }
  });

  it('keeps the debris positions inside the parade ground perimeter', () => {
    const ground = PLACEMENTS.find((record) => record.id === 'parade');
    const box = new Box3().setFromCenterAndSize(
      { x: ground.position.x, y: ground.position.y, z: ground.position.z },
      { x: ground.size.x, y: ground.size.y, z: ground.size.z },
    );
    for (const record of parade) {
      expect(record.position.x).toBeGreaterThan(box.min.x);
      expect(record.position.x).toBeLessThan(box.max.x);
      expect(record.position.z).toBeGreaterThan(box.min.z);
      expect(record.position.z).toBeLessThan(box.max.z);
    }
  });
});
