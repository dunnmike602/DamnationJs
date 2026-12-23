import RAPIER from '@dimforge/rapier3d-compat';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { VehiclePhysics } from '../../vehicle/VehiclePhysics.js';
import { ROAD, terrainBounds } from '../../world/fortSable.js';
import { fortSableRoadUrls } from '../../world/fortSableRoad.js';
import { fortSableRockUrls, fortSableScrub } from '../../world/fortSableLandscape.js';
import { Terrain } from '../Terrain.js';
import sable from '../assets/sable_grid.json';
import roadUrl from '../assets/sable_main_road.glb?url';
import rockUrl from '../assets/sable_rock_01.glb?url';
import groundUrl from '../assets/sable_terrain_albedo.png?url';
import scrub from '../assets/sable_vegetation_placement.json';
import { sableAssetUrl } from '../sableAssetUrls.js';
import { initializeSableTerrain } from '../sableTerrainData.js';

// A stale link must load the same built-in terrain as the plain game URL.
vi.hoisted(() => vi.stubGlobal('location', { search: '?terrain=SABLE_002' }));

describe('the main game terrain on startup', () => {
  let physics, terrain;

  beforeAll(async () => {
    await Promise.all([initializeSableTerrain(), RAPIER.init()]);
    physics = new PhysicsWorld(RAPIER);
    terrain = new Terrain(physics, terrainBounds());
    physics.step();
  });

  afterAll(() => {
    terrain?.mesh.geometry.dispose();
    terrain?.mesh.material.dispose();
    physics?.dispose();
    materialRegistry.clearBodies();
    vi.unstubAllGlobals();
  });

  it('uses the single SABLE_001 package even if the URL names another variant', () => {
    expect(sable.environmentId).toBe('SABLE_001');
    expect(fortSableRoadUrls[0]).toBe(roadUrl);
    expect(fortSableRockUrls[0]).toBe(rockUrl);
    expect(sableAssetUrl('sable_terrain_albedo.png')).toBe(groundUrl);
    expect(fortSableScrub).toBe(scrub);
    expect(terrain.heightAt(ROAD.end.x, ROAD.end.z)).toBeCloseTo(4, 3);
  });

  it('lets the Hellhound drive the southwest approach toward the gate', () => {
    const x = ROAD.start.x + 8;
    const z = ROAD.start.z + 2;
    const yaw = Math.atan2(ROAD.end.x - ROAD.start.x, ROAD.end.z - ROAD.start.z);
    const truck = new VehiclePhysics(physics, { spawn: { x, y: terrain.heightAt(x, z) + 1.5, z, yaw } });
    for (let frame = 0; frame < 90; frame += 1) truck.step(FIXED_DT, { gear: 'P' });
    for (let frame = 0; frame < 1800 && truck.body.translation().x < -40; frame += 1) {
      truck.step(FIXED_DT, { gear: 'D', throttle: 0.65 });
    }
    expect(truck.body.translation().x).toBeGreaterThanOrEqual(-40);
    expect(truck.flipped).toBe(false);
  });
});
