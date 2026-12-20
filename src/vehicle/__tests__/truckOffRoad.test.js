import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { VehiclePhysics } from '../VehiclePhysics.js';

function addRockyTrail(world) {
  const across = [-10, -2, 0, 2, 10];
  const profile = [
    [-10, 0, 0], [0, 0, 0], [2, 0.35, 0.12], [4, 0.9, 0.25], [6, 0.55, -0.15],
    [8, 0.8, -0.25], [10, 1.05, 0.1], [12, 0.75, 0.2], [15, 0.25, 0],
    [20, 0.25, 0], [30, 0.25, 0],
  ];
  const vertices = across.flatMap((x) => profile.flatMap(([z, height, bank]) => [
    x, height + bank * Math.max(-1, Math.min(1, x / 2)), z,
  ]));
  const indices = [];
  for (let col = 0; col < across.length - 1; col += 1) {
    for (let row = 0; row < profile.length - 1; row += 1) {
      const a = col * profile.length + row;
      const b = a + profile.length;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  world.createCollider(RAPIER.ColliderDesc.trimesh(
    new Float32Array(vertices), new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
  ).setFriction(1.05));
  world.createCollider(RAPIER.ColliderDesc.ball(0.35).setTranslation(1.2, 0.71, 5.2).setFriction(0.9));
  world.createCollider(RAPIER.ColliderDesc.ball(0.38).setTranslation(-0.3, 0.83, 9.6).setFriction(0.9));
}

describe('truck off-road traction', () => {
  beforeAll(async () => { await RAPIER.init(); });

  it.each([
    ['D', -5, 15, 1],
    ['R', 18, 0, -1],
  ])('crosses uneven ground and small solid rocks in %s', (gear, start, end, direction) => {
    const physics = new PhysicsWorld(RAPIER);
    try {
      addRockyTrail(physics.world);
      const truck = new VehiclePhysics(physics, { spawn: { x: 0, y: 1.65, z: start, yaw: 0 } });
      for (let frame = 0; frame < 100; frame += 1) truck.step(FIXED_DT, { gear: 'P' });

      const drive = { gear, throttle: gear === 'D' ? 0.65 : 0, reverse: gear === 'R' };
      for (let frame = 0; frame < 420 && (truck.body.translation().z - end) * direction < 0; frame += 1) {
        truck.step(FIXED_DT, drive);
      }

      expect((truck.body.translation().z - end) * direction).toBeGreaterThanOrEqual(0);
      expect(truck.flipped).toBe(false);
    } finally {
      physics.dispose();
    }
  });
});
