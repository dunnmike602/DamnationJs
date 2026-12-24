import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/PhysicsWorld.js';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { Terrain } from '../../environment/Terrain.js';
import { initializeSableTerrain } from '../../environment/sableTerrainData.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { terrainBounds } from '../fortSable.js';
import { farHeight } from '../farLandforms.js';
import { createMovableBody, forgetMovable, freezeMovables } from '../movable.js';
import { wantsRegion } from '../regionStreamer.js';
import { regionById } from '../regionCatalog.js';

describe('region streaming', () => {
  let physics;
  let terrain;

  const groundAt = (x, z) => {
    const hit = physics.world.castRay(new RAPIER.Ray({ x, y: 80, z }, { x: 0, y: -1, z: 0 }), 150, true);
    return hit ? 80 - hit.timeOfImpact : null;
  };
  const go = (x, z) => {
    terrain.streamAt(x, z, { view: { x, z } });
    terrain.finish();
    physics.step();
  };

  beforeAll(async () => {
    await Promise.all([initializeSableTerrain(), RAPIER.init()]);
    physics = new PhysicsWorld(RAPIER);
    terrain = new Terrain(physics, terrainBounds());
    physics.step();
  });

  afterAll(() => {
    terrain?.dispose();
    physics?.dispose();
    materialRegistry.clearBodies();
  });

  it('loads a square before the player arrives and keeps it for longer than it needs to load', () => {
    const training = regionById('sable-training-area');
    expect(wantsRegion(training, [{ x: 0, z: -290 }], false)).toBe(false);
    expect(wantsRegion(training, [{ x: 0, z: -310 }], false)).toBe(true);
    expect(wantsRegion(training, [{ x: 0, z: -210 }], true)).toBe(true);
    expect(wantsRegion(training, [{ x: 0, z: -190 }], true)).toBe(false);
  });

  it('keeps only the square of the player at full detail', () => {
    go(0, 0);
    expect(terrain.isRegionLoaded('fort-sable')).toBe(true);
    expect(terrain.isRegionLoaded('sable-training-area')).toBe(false);
    expect(terrain.loadedMeshes()).toEqual([terrain.mesh]);
    go(0, -1000);
    expect(terrain.isRegionLoaded('fort-sable')).toBe(false);
    expect(terrain.isRegionLoaded('sable-training-area')).toBe(true);
    expect(terrain.mesh.children).toHaveLength(0);
    expect(groundAt(0, 0)).toBeNull();
    expect(groundAt(0, -1000)).toBeCloseTo(terrainHeight(0, -1000), 1);
  });

  it('has solid ground on both sides of the shared edge', () => {
    go(0, -490);
    expect(terrain.isRegionLoaded('fort-sable')).toBe(true);
    expect(terrain.isRegionLoaded('sable-training-area')).toBe(true);
    for (const x of [-120.5, 0, 180]) {
      expect(groundAt(x, -500)).toBeCloseTo(terrainHeight(x, -500), 2);
    }
  });

  it('makes the ground at a destination solid at once', () => {
    go(0, -1000);
    expect(groundAt(270, 200)).toBeNull();
    expect(terrain.streamAt(270, 200)).toBe(true);
    physics.step();
    expect(groundAt(270, 200)).toBeCloseTo(terrainHeight(270, 200), 1);
    expect(terrain.streamAt(270, 200)).toBe(false);
  });

  it('keeps solid ground under a parked truck that is far from the player', () => {
    const parked = { x: 270, z: 200 };
    terrain.streamAt(0, -1100, { view: { x: 0, z: -1100 }, parked });
    terrain.finish();
    physics.step();
    expect(terrain.hasDetail('fort-sable')).toBe(false);
    expect(groundAt(parked.x, parked.z)).toBeCloseTo(terrainHeight(parked.x, parked.z), 1);
    terrain.streamAt(0, 0, { parked: null });
  });

  it('shows coarse ground for the other squares, without collision', () => {
    go(0, 0);
    const names = terrain.root.children.filter((child) => child.isMesh && child.visible).map((child) => child.name);
    expect(names).toContain('south-desert-terrain-far');
    expect(names).toContain('far-centre');
    expect(names).toContain('far-region-1-4');
    // Every piece of the fort is full, so its coarse ground is not drawn.
    expect(names).not.toContain('terrain-far');
    expect(groundAt(700, 0)).toBeNull();
  });

  it('starts the distant land at the height of the real ground', () => {
    for (const along of [-480, -120, 0, 260, 480]) {
      expect(farHeight(500, along)).toBeCloseTo(terrainHeight(500, along), 6);
      expect(farHeight(500.01, along)).toBeCloseTo(terrainHeight(500, along), 1);
      expect(farHeight(along, 500.01)).toBeCloseTo(terrainHeight(along, 500), 1);
    }
  });

  it('holds movable objects still while their ground is away', () => {
    go(0, 0);
    const x = 40;
    const z = -200;
    const start = { x, y: terrainHeight(x, z) + 0.6, z };
    const body = createMovableBody(physics, start, new Quaternion(), { x: 1, y: 1, z: 1 }, 'metal', { pickable: true });
    const freeze = () => freezeMovables(physics.world, (px, pz) => terrain.solidAt(px, pz));
    terrain.onSolidChange = freeze;
    try {
      freeze();
      for (let i = 0; i < 60; i += 1) physics.step();
      const rest = body.translation().y;
      go(0, -1100);
      expect(body.isEnabled()).toBe(false);
      for (let i = 0; i < 120; i += 1) physics.step();
      expect(body.translation().y).toBeCloseTo(rest, 3);
      go(0, 0);
      expect(body.isEnabled()).toBe(true);
      for (let i = 0; i < 60; i += 1) physics.step();
      expect(body.translation().y).toBeCloseTo(rest, 1);
      // An object that Design Mode deleted stays deleted.
      body.setEnabled(false);
      freeze();
      expect(body.isEnabled()).toBe(false);
    } finally {
      terrain.onSolidChange = null;
      forgetMovable(body.handle);
      physics.world.removeRigidBody(body);
    }
  });

  it('fills the whole Fort Sable square with solid ground', () => {
    go(0, 0);
    for (const [x, z] of [[-400, 0], [400, 0], [0, 400], [0, -400], [-490, 490], [490, -490]]) {
      expect(Math.abs(groundAt(x, z) - terrainHeight(x, z)), `${x},${z}`).toBeLessThan(0.1);
    }
  });

  it('keeps the playable clamp on the two-square box', () => {
    expect(terrain.playableBounds).toEqual(terrainBounds());
    expect(terrainBounds()).toEqual({ minX: -500, maxX: 500, minZ: -1500, maxZ: 500 });
  });
});
