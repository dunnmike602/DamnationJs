import RAPIER from '@dimforge/rapier3d-compat';
import { Group, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { BUILDING_GROUPS } from '../../world/CollisionProtocol.js';
import { Player, PLAYER_HEIGHT } from '../Player.js';

it.each([0, 0.18])('starts the truck exit at the settled eye height on ground pitched at %s radians', async (slope) => {
  await RAPIER.init();
  const physics = new PhysicsWorld(RAPIER);
  try {
    const truck = { object: new Group() };
    const ground = terrainHeight(1.53, 0.8);
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(5, 0.5, 5)
        .setTranslation(1.53, ground - 0.5, 0)
        .setRotation({ x: 0, y: 0, z: Math.sin(slope / 2), w: Math.cos(slope / 2) })
        .setCollisionGroups(BUILDING_GROUPS),
    );
    physics.step();
    const player = new Player(physics);
    player.spawn(truck);

    const eye = new Vector3();
    const exitY = player.eye(eye).y;
    if (slope === 0) expect(exitY - ground).toBeCloseTo(PLAYER_HEIGHT + 0.04, 2);
    else expect(exitY - ground).toBeLessThan(PLAYER_HEIGHT + 0.08);
    for (let frame = 0; frame < 60; frame += 1) {
      player.step(FIXED_DT, { down: () => false });
      physics.step();
    }
    expect(player.grounded).toBe(true);
    expect(Math.abs(player.eye(eye).y - exitY)).toBeLessThan(0.01);
  } finally {
    physics.dispose();
  }
});
