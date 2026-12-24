import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, Raycaster, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { VehiclePhysics } from '../../vehicle/VehiclePhysics.js';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { Terrain } from '../../environment/Terrain.js';
import { desertHeight, terrainHeight } from '../../environment/terrainHeight.js';
import { initializeSableTerrain } from '../../environment/sableTerrainData.js';
import {
  FORT_SABLE_AUTHORED,
  SOUTH_DESERT_SQUARE,
  fortSableTerrainBounds,
  terrainBounds,
} from '../fortSable.js';
import { districtAt, districtMapLabels } from '../districts.js';
import { BASE_OFFSET } from '../fortSableScale.js';

describe('south desert location', () => {
  let physics;
  let terrain;

  beforeAll(async () => {
    await Promise.all([initializeSableTerrain(), RAPIER.init()]);
    physics = new PhysicsWorld(RAPIER);
    terrain = new Terrain(physics, terrainBounds());
    terrain.loadRegion('sable-training-area');
    physics.step();
  });

  afterAll(() => {
    terrain?.dispose();
    physics?.dispose();
    materialRegistry.clearBodies();
  });

  it('adds a 1000 m desert square due south and fills the Fort Sable square with authored ground', () => {
    expect(fortSableTerrainBounds()).toEqual({
      minX: -500,
      maxX: 500,
      minZ: -500,
      maxZ: 500,
    });
    expect(SOUTH_DESERT_SQUARE).toMatchObject({
      minX: -500,
      maxX: 500,
      minZ: -1500,
      maxZ: -500,
      centerX: 0,
      centerZ: -1000,
    });
    expect(terrainBounds()).toEqual({
      minX: -500,
      maxX: 500,
      minZ: -1500,
      maxZ: 500,
    });
    const box = new Box3().setFromObject(terrain.desertMesh);
    expect(box.min.x).toBeCloseTo(-500, 5);
    expect(box.max.x).toBeCloseTo(500, 5);
    expect(box.min.z).toBeCloseTo(-1500, 5);
    expect(box.max.z).toBeCloseTo(-500, 5);
  });

  it('keeps the south square unnamed and leaves its desert ground in place', () => {
    expect(districtAt(BASE_OFFSET.x, BASE_OFFSET.z)?.name).toBe('Fort Sable');
    expect(districtAt(0, -200)).toBeNull();
    expect(districtAt(0, -510)?.id).toBe('sable-training-area');
    expect(districtAt(0, -510)?.name).toBe('');
    expect(districtAt(0, -1000)?.name).toBe('');
    expect(districtAt(-490, -1490)?.name).toBe('');
    expect(districtAt(0, -1500)?.name).toBe('');
    expect(districtAt(0, -500)).toBeNull();
    expect(districtMapLabels().some((entry) => entry.id === 'sable-training-area')).toBe(false);
  });

  it('meets the authored fort ground at the same height on all four edges', () => {
    const { minX, maxX, minZ, maxZ } = FORT_SABLE_AUTHORED;
    for (const along of [-500, -120.5, 0, 2.38, 180, 500]) {
      for (const [x, z, outX, outZ] of [
        [along, minZ, 0, -1], [along, maxZ, 0, 1], [minX, along, -1, 0], [maxX, along, 1, 0],
      ]) {
        const fort = terrainHeight(x, z);
        expect(desertHeight(x, z)).toBeCloseTo(fort, 6);
        expect(terrainHeight(x + outX * 0.001, z + outZ * 0.001)).toBeCloseTo(fort, 3);
      }
    }
  });

  it('keeps rendered and Rapier ground together in the south square', () => {
    const down = new Vector3(0, -1, 0);
    const raycaster = new Raycaster();
    for (const [x, z] of [[0, -510], [40.2, -810.5], [-380.4, -1220.8], [0, -1000]]) {
      const expected = terrainHeight(x, z);
      const ray = new RAPIER.Ray({ x, y: 80, z }, { x: 0, y: -1, z: 0 });
      const hit = physics.world.castRay(ray, 150, true);
      expect(hit?.collider.parent().handle).toBe(terrain.body.handle);
      raycaster.set(new Vector3(x, 80, z), down);
      const [renderHit] = raycaster.intersectObject(terrain.desertMesh);
      expect(renderHit.point.y).toBeCloseTo(80 - hit.timeOfImpact, 3);
      expect(renderHit.point.y).toBeCloseTo(expected, 1);
    }
  });

  it('leaves the shared south edge open and walls the new outer south edge', () => {
    const acrossSeam = physics.world.castRay(
      new RAPIER.Ray({ x: 0, y: 40, z: -490 }, { x: 0, y: 0, z: -1 }),
      30,
      true,
    );
    expect(acrossSeam).toBeNull();

    const southWall = physics.world.castRay(
      new RAPIER.Ray({ x: 0, y: 40, z: -1490 }, { x: 0, y: 0, z: -1 }),
      20,
      true,
    );
    expect(southWall).not.toBeNull();
    expect(-1490 - southWall.timeOfImpact).toBeLessThan(-1496);
  });

  it('lets the truck cross the shared south edge and stops it at the new outer edge', () => {
    const x = 2.38;
    const cross = new VehiclePhysics(physics, {
      spawn: { x, y: terrainHeight(x, -530) + 1.5, z: -530, yaw: 0 },
    });
    for (let frame = 0; frame < 90; frame += 1) cross.step(FIXED_DT, { gear: 'P' });
    for (let frame = 0; frame < 1800 && cross.body.translation().z < -480; frame += 1) {
      cross.step(FIXED_DT, { gear: 'D', throttle: 0.7 });
    }
    const crossed = cross.body.translation();
    expect(crossed.z).toBeGreaterThan(-490);
    expect(crossed.y).toBeGreaterThan(terrainHeight(crossed.x, crossed.z) - 0.5);
    expect(cross.flipped).toBe(false);

    const south = new VehiclePhysics(physics, {
      spawn: { x, y: terrainHeight(x, -1450) + 1.5, z: -1450, yaw: Math.PI },
    });
    for (let frame = 0; frame < 90; frame += 1) south.step(FIXED_DT, { gear: 'P' });
    for (let frame = 0; frame < 1800; frame += 1) {
      south.step(FIXED_DT, { gear: 'D', throttle: 0.7 });
    }
    const stopped = south.body.translation();
    expect(stopped.z).toBeGreaterThanOrEqual(-1492.5);
    expect(stopped.z).toBeLessThan(-1480);
    expect(south.flipped).toBe(false);
  });
});
