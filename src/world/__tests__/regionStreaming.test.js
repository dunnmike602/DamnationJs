import RAPIER from '@dimforge/rapier3d-compat';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/PhysicsWorld.js';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { Terrain } from '../../environment/Terrain.js';
import { initializeSableTerrain } from '../../environment/sableTerrainData.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { terrainBounds } from '../fortSable.js';
import { shouldKeepRegionLoaded } from '../regionStreamer.js';
import { regionById } from '../regionCatalog.js';

describe('region streaming', () => {
  let physics;
  let terrain;

  beforeAll(async () => {
    await Promise.all([initializeSableTerrain(), RAPIER.init()]);
    physics = new PhysicsWorld(RAPIER);
    terrain = new Terrain(physics, terrainBounds());
    physics.step();
  });

  afterAll(() => {
    terrain?.mesh?.geometry.dispose();
    terrain?.mesh?.material.dispose();
    terrain?.desertMesh?.geometry.dispose();
    terrain?.desertMesh?.material.dispose();
    physics?.dispose();
    materialRegistry.clearBodies();
  });

  it('loads both built regions near Fort Sable', () => {
    terrain.streamAt(0, 0);
    expect(terrain.isRegionLoaded('fort-sable')).toBe(true);
    expect(terrain.isRegionLoaded('sable-training-area')).toBe(true);
    expect(terrain.streamer.loadedIds()).toEqual(['sable-training-area', 'fort-sable']);
    expect(shouldKeepRegionLoaded(regionById('centre'), 0, 0)).toBe(false);
  });

  it('keeps collision height on the south seam while both regions stay loaded', () => {
    terrain.streamAt(0, -240);
    for (const x of [-120.5, 0, 180]) {
      const ray = new RAPIER.Ray({ x, y: 80, z: -250 }, { x: 0, y: -1, z: 0 });
      const hit = physics.world.castRay(ray, 150, true);
      expect(hit).not.toBeNull();
      expect(80 - hit.timeOfImpact).toBeCloseTo(terrainHeight(x, -250), 3);
    }
    terrain.streamAt(0, -500);
    expect(terrain.isRegionLoaded('fort-sable')).toBe(true);
    expect(terrain.isRegionLoaded('sable-training-area')).toBe(true);
    const south = new RAPIER.Ray({ x: 0, y: 80, z: -500 }, { x: 0, y: -1, z: 0 });
    const southHit = physics.world.castRay(south, 150, true);
    expect(80 - southHit.timeOfImpact).toBeCloseTo(terrainHeight(0, -500), 3);
  });

  it('unloads built regions only after the player leaves the neighbour ring', () => {
    terrain.streamAt(0, 1100);
    expect(terrain.isRegionLoaded('fort-sable')).toBe(false);
    expect(terrain.isRegionLoaded('sable-training-area')).toBe(false);
    const missing = physics.world.castRay(
      new RAPIER.Ray({ x: 0, y: 80, z: 0 }, { x: 0, y: -1, z: 0 }),
      150,
      true,
    );
    expect(missing).toBeNull();

    terrain.streamAt(0, 0);
    physics.step();
    expect(terrain.isRegionLoaded('fort-sable')).toBe(true);
    expect(terrain.isRegionLoaded('sable-training-area')).toBe(true);
    const restored = physics.world.castRay(
      new RAPIER.Ray({ x: 0, y: 80, z: -260 }, { x: 0, y: -1, z: 0 }),
      150,
      true,
    );
    expect(restored).not.toBeNull();
    expect(80 - restored.timeOfImpact).toBeCloseTo(terrainHeight(0, -260), 2);
  });

  it('keeps the playable clamp on the two-square box', () => {
    expect(terrain.playableBounds).toEqual(terrainBounds());
    expect(terrainBounds()).toEqual({
      minX: -250,
      maxX: 250,
      minZ: -750,
      maxZ: 250,
    });
  });
});
