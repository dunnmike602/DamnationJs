import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, Raycaster, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { VehiclePhysics } from '../../vehicle/VehiclePhysics.js';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { Terrain } from '../../environment/Terrain.js';
import { southDesertHeight, terrainHeight } from '../../environment/terrainHeight.js';
import { initializeSableTerrain } from '../../environment/sableTerrainData.js';
import {
  FORT_SABLE_SQUARE,
  SOUTH_DESERT_SQUARE,
  fortSableTerrainBounds,
  terrainBounds,
} from '../fortSable.js';
import { districtAt, districtMapLabels } from '../districts.js';

describe('south desert location', () => {
  let physics;
  let terrain;

  beforeAll(async () => {
    await Promise.all([initializeSableTerrain(), RAPIER.init()]);
    physics = new PhysicsWorld(RAPIER);
    terrain = new Terrain(physics, terrainBounds());
    physics.step();
  });

  afterAll(() => {
    terrain?.mesh.geometry.dispose();
    terrain?.mesh.material.dispose();
    terrain?.desertMesh.geometry.dispose();
    terrain?.desertMesh.material.dispose();
    physics?.dispose();
    materialRegistry.clearBodies();
  });

  it('adds a 500 m desert square due south of Fort Sable', () => {
    expect(fortSableTerrainBounds()).toEqual({
      minX: -250,
      maxX: 250,
      minZ: -250,
      maxZ: 250,
    });
    expect(SOUTH_DESERT_SQUARE).toMatchObject({
      minX: -250,
      maxX: 250,
      minZ: -750,
      maxZ: -250,
      centerX: 0,
      centerZ: -500,
    });
    expect(terrainBounds()).toEqual({
      minX: -250,
      maxX: 250,
      minZ: -750,
      maxZ: 250,
    });
    const box = new Box3().setFromObject(terrain.desertMesh);
    expect(box.min.x).toBeCloseTo(-250, 5);
    expect(box.max.x).toBeCloseTo(250, 5);
    expect(box.min.z).toBeCloseTo(-750, 5);
    expect(box.max.z).toBeCloseTo(-250, 5);
  });

  it('keeps the south square unnamed and leaves its desert ground in place', () => {
    expect(districtAt(0, 0)?.name).toBe('Fort Sable');
    expect(districtAt(0, -200)).toBeNull();
    expect(districtAt(0, -260)?.id).toBe('sable-training-area');
    expect(districtAt(0, -260)?.name).toBe('');
    expect(districtAt(0, -500)?.name).toBe('');
    expect(districtAt(-240, -740)?.name).toBe('');
    expect(districtAt(0, -750)?.name).toBe('');
    expect(districtAt(0, -250)).toBeNull();
    expect(districtMapLabels().some((entry) => entry.id === 'sable-training-area')).toBe(false);
  });

  it('matches Fort Sable height along the shared south edge', () => {
    for (const x of [-250, -120.5, 0, 2.38, 180, 250]) {
      const fort = terrainHeight(x, FORT_SABLE_SQUARE.minZ);
      expect(southDesertHeight(x, SOUTH_DESERT_SQUARE.maxZ)).toBeCloseTo(fort, 6);
      expect(terrainHeight(x, -250)).toBeCloseTo(fort, 6);
      expect(terrainHeight(x, -250.001)).toBeCloseTo(fort, 3);
    }
  });

  it('keeps rendered and Rapier ground together in the south square', () => {
    const down = new Vector3(0, -1, 0);
    const raycaster = new Raycaster();
    for (const [x, z] of [[0, -260], [40.2, -410.5], [-180.4, -620.8], [0, -500]]) {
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
      new RAPIER.Ray({ x: 0, y: 40, z: -240 }, { x: 0, y: 0, z: -1 }),
      30,
      true,
    );
    expect(acrossSeam).toBeNull();

    const southWall = physics.world.castRay(
      new RAPIER.Ray({ x: 0, y: 40, z: -740 }, { x: 0, y: 0, z: -1 }),
      20,
      true,
    );
    expect(southWall).not.toBeNull();
    expect(-740 - southWall.timeOfImpact).toBeLessThan(-746);
  });

  it('lets the truck cross the shared south edge and stops it at the new outer edge', () => {
    const x = 2.38;
    const cross = new VehiclePhysics(physics, {
      spawn: { x, y: terrainHeight(x, -280) + 1.5, z: -280, yaw: 0 },
    });
    for (let frame = 0; frame < 90; frame += 1) cross.step(FIXED_DT, { gear: 'P' });
    for (let frame = 0; frame < 1800 && cross.body.translation().z < -230; frame += 1) {
      cross.step(FIXED_DT, { gear: 'D', throttle: 0.7 });
    }
    const crossed = cross.body.translation();
    expect(crossed.z).toBeGreaterThan(-240);
    expect(crossed.y).toBeGreaterThan(terrainHeight(crossed.x, crossed.z) - 0.5);
    expect(cross.flipped).toBe(false);

    const south = new VehiclePhysics(physics, {
      spawn: { x, y: terrainHeight(x, -700) + 1.5, z: -700, yaw: Math.PI },
    });
    for (let frame = 0; frame < 90; frame += 1) south.step(FIXED_DT, { gear: 'P' });
    for (let frame = 0; frame < 1800; frame += 1) {
      south.step(FIXED_DT, { gear: 'D', throttle: 0.7 });
    }
    const stopped = south.body.translation();
    expect(stopped.z).toBeGreaterThanOrEqual(-742.5);
    expect(stopped.z).toBeLessThan(-730);
    expect(south.flipped).toBe(false);
  });
});
