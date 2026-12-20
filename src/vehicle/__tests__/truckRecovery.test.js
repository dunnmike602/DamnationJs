import RAPIER from '@dimforge/rapier3d-compat';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { VehiclePhysics } from '../VehiclePhysics.js';

const yawZero = { x: 0, y: 0, z: 0, w: 1 };

describe('the truck Upright control', () => {
  let world;

  beforeAll(async () => {
    await RAPIER.init();
  });

  afterEach(() => {
    world?.dispose();
    world = null;
  });

  function makeVehicle(supportWidth = 32) {
    world = new PhysicsWorld(RAPIER);
    world.world.createCollider(RAPIER.ColliderDesc.cuboid(supportWidth, 0.5, supportWidth)
      .setTranslation(0, -0.5, 0));
    return new VehiclePhysics(world);
  }

  function settle(vehicle) {
    for (let frame = 0; frame < 180; frame += 1) vehicle.step(FIXED_DT, { gear: 'P' });
  }

  it.each([false, true])('nudges a truck resting on its chassis with reverse=%s', (reverse) => {
    const vehicle = makeVehicle(0.7);
    settle(vehicle);
    expect(vehicle.layout.every((_, i) => !vehicle.vehicle.wheelIsInContact(i))).toBe(true);
    const start = vehicle.body.translation();

    vehicle.right(reverse);
    const launch = vehicle.body.linvel();
    expect(vehicle.body.translation()).toEqual(start);
    expect(launch.y).toBeGreaterThan(1);
    expect(launch.z * (reverse ? -1 : 1)).toBeGreaterThan(0.2);

    let highest = start.y;
    for (let frame = 0; frame < 30; frame += 1) {
      vehicle.step(FIXED_DT, { gear: 'P' });
      highest = Math.max(highest, vehicle.body.translation().y);
    }
    expect(highest - start.y).toBeGreaterThan(0.07);
    expect(highest - start.y).toBeLessThan(0.16);
    expect((vehicle.body.translation().z - start.z) * (reverse ? -1 : 1)).toBeGreaterThan(0.06);
  });

  it('does not boost a moving or airborne truck', () => {
    const vehicle = makeVehicle();
    settle(vehicle);
    vehicle.body.setLinvel({ x: 0, y: 0, z: 2 }, true);
    vehicle.right();
    expect(vehicle.body.linvel()).toMatchObject({ y: 0, z: 2 });

    vehicle.place({ x: 0, y: 4, z: 0 }, yawZero);
    vehicle.right();
    expect(vehicle.body.linvel()).toMatchObject({ x: 0, y: 0, z: 0 });
  });

  it('still turns an overturned truck upright', () => {
    const vehicle = makeVehicle();
    vehicle.place({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: 1, w: 0 });
    expect(vehicle.flipped).toBe(true);

    vehicle.right();

    expect(vehicle.flipped).toBe(false);
    expect(vehicle.body.rotation()).toMatchObject(yawZero);
  });
});
