import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/PhysicsWorld.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { findClearSpawnXZ } from '../clearSpawn.js';

it('keeps the larger truck clear of an obstacle at the nose after a rotated fast travel', async () => {
  await RAPIER.init();
  const physics = new PhysicsWorld(RAPIER);
  try {
    const ground = terrainHeight(0, 0);
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.1, 0.6, 0.1).setTranslation(4.6, ground + 0.6, 0),
    );
    physics.step();
    const request = { x: 0, z: 0, yaw: Math.PI / 2, kind: 'truck' };
    const truckBounds = new Box3(new Vector3(-1.65, 0, -4), new Vector3(1.65, 4.5, 4.4));
    expect(findClearSpawnXZ(physics, request)).toEqual({ x: 0, z: 0 });
    expect(findClearSpawnXZ(physics, { ...request, truckBounds })).not.toEqual({ x: 0, z: 0 });
  } finally {
    physics.dispose();
  }
});
