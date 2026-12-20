import RAPIER from '@dimforge/rapier3d-compat';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { IDLE_RPM, Truck } from '../Truck.js';
import { VehiclePhysics } from '../VehiclePhysics.js';

const stopped = { x: 0, y: 0, z: 0 };

describe('truck transmission', () => {
  let world;

  beforeAll(async () => {
    await RAPIER.init();
  });

  afterEach(() => {
    world?.dispose();
    world = null;
  });

  function makeTruck(grade = 0) {
    world = new PhysicsWorld(RAPIER);
    world.world.createCollider(RAPIER.ColliderDesc.cuboid(32, 0.5, 32)
      .setTranslation(0, -0.5, 0)
      .setRotation({ x: Math.sin(grade / 2), y: 0, z: 0, w: Math.cos(grade / 2) }));
    const truck = new Truck(world);
    truck.physics = new VehiclePhysics(world);
    return truck;
  }

  it('refuses Park until linear and angular motion have stopped', () => {
    const truck = makeTruck();
    const { physics } = truck;
    truck.engineOn = true;
    truck.setGear('D');
    physics.cruise = 5;

    for (const [axis, speed] of [['z', 3], ['z', -3], ['x', 0.3], ['y', -0.3]]) {
      physics.body.setLinvel({ ...stopped, [axis]: speed }, true);
      expect(truck.setGear('P')).toBe(false);
      expect(truck.gear).toBe('D');
      expect(physics.handbrake).toBe(false);
      expect(physics.cruise).toBe(5);
    }

    physics.body.setLinvel(stopped, true);
    physics.body.setAngvel({ x: 0, y: 0.2, z: 0 }, true);
    expect(truck.setGear('P')).toBe(false);

    physics.body.setAngvel(stopped, true);
    expect(truck.setGear('P')).toBe(true);
    expect(truck.gear).toBe('P');
    expect(truck.engineOn).toBe(true);
    expect(physics.handbrake).toBe(true);
    expect(physics.cruise).toBeNull();
  });

  it.each([0, 0.12])('engages Park after braking with the engine running on a grade of %f radians', (grade) => {
    const truck = makeTruck(grade);
    const { physics } = truck;
    truck.engineOn = true;
    for (let frame = 0; frame < 180; frame += 1) physics.step(FIXED_DT, { gear: 'P' });

    truck.setGear('D');
    physics.body.setLinvel({ x: 0, y: 0, z: 3 }, true);
    for (let frame = 0; frame < 180; frame += 1) {
      physics.step(FIXED_DT, { engine: truck.engineOn, gear: truck.gear, brake: true });
    }

    expect(truck.setGear('P')).toBe(true);
    expect(truck.gear).toBe('P');
    expect(truck.engineOn).toBe(true);

    // A small push after the last physics step is new motion, not suspension jitter.
    truck.setGear('N');
    physics.body.setLinvel({ x: 0.1, y: 0, z: 0 }, true);
    expect(truck.setGear('P')).toBe(false);
    expect(truck.gear).toBe('N');
  });

  it.each([0, 0.12])('coasts in Neutral on a surface pitched by %f radians', (grade) => {
    const truck = makeTruck(grade);
    const { physics } = truck;
    const step = (input = {}) => physics.step(FIXED_DT, { gear: truck.gear, ...input });
    for (let frame = 0; frame < 90; frame += 1) step();
    truck.setGear('D');
    physics.body.setLinvel({ x: 0, y: 0, z: 4 }, true);
    physics.cruise = 8;

    expect(truck.setGear('N')).toBe(true);
    expect(physics.cruise).toBeNull();
    const initialSpeed = physics.body.linvel().z;
    for (let frame = 0; frame < 60; frame += 1) step({ throttle: 1 });
    const coastingSpeed = physics.body.linvel().z;
    expect(coastingSpeed).toBeGreaterThan(0);
    if (grade === 0) expect(coastingSpeed).toBeLessThan(initialSpeed);
    else expect(coastingSpeed).toBeGreaterThan(initialSpeed);
    for (let index = 0; index < physics.layout.length; index += 1) {
      expect(physics.vehicle.wheelEngineForce(index)).toBe(0);
      expect(physics.vehicle.wheelBrake(index)).toBe(0);
    }

    physics.body.setLinvel({ x: 0, y: 0, z: 0.5 }, true);
    step({ brake: true });
    expect(physics.vehicle.wheelBrake(0)).toBeGreaterThan(0);
  });

  it('keeps the engine at idle while tracking the distance travelled in Neutral', () => {
    const truck = makeTruck();
    const updateAudio = vi.spyOn(truck.engineAudio, 'update').mockImplementation(() => {});
    truck.engineOn = true;
    truck.setGear('N');
    truck.physics.speed = 8;
    truck.rpm = 2000;
    const fuelBefore = truck.fuel.amount;

    const input = { accelerate: true, throttle: 1, loadFuelMultiplier: 1 };
    truck.updateFuelAndRpm(4, input);
    truck.updateEngine(input);

    expect(truck.engineOn).toBe(true);
    expect(truck.rpm).toBeCloseTo(IDLE_RPM, 2);
    expect(updateAudio).toHaveBeenCalledWith(true, 0, 0);
    expect(fuelBefore - truck.fuel.amount).toBeCloseTo(4 * truck.fuel.idleLitresPerSecond, 8);
    expect(truck.fuel.odometerMetres).toBe(32);
  });

  it.each([
    ['D', { accelerate: true, throttle: 1 }],
    ['D', { throttle: 0.15 }],
    ['R', { reverse: true, throttle: 0 }],
  ])('raises the tachometer and plays the rev loops in %s without road speed', (gear, input) => {
    const truck = makeTruck();
    truck.engineOn = true;
    truck.setGear(gear);
    truck.rpm = IDLE_RPM;
    const audio = truck.engineAudio;
    audio.context = { currentTime: 0 };
    audio.idle = { id: 'idle' };
    audio.low = { id: 'low' };
    audio.high = { id: 'high' };
    const setLayer = vi.spyOn(audio, 'setLayer').mockImplementation(() => {});

    truck.updateFuelAndRpm(0.5, input);
    truck.updateEngine(input);

    expect(truck.physics.speed).toBe(0);
    expect(truck.rpm).toBeGreaterThan(IDLE_RPM + 500);
    const lowGain = setLayer.mock.calls.find(([layer]) => layer === audio.low)?.[1];
    expect(lowGain).toBeGreaterThan(0.1);
    truck.setGear('N');
    truck.updateFuelAndRpm(4, input);
    truck.updateEngine(input);
    expect(truck.rpm).toBeCloseTo(IDLE_RPM, 1);
    expect(setLayer).toHaveBeenLastCalledWith(audio.high, 0, expect.any(Number), 0, 0.12);
  });

  it('does not force Park if the engine shuts down while moving', () => {
    const truck = makeTruck();
    vi.spyOn(truck.engineAudio, 'resume').mockImplementation(() => {});
    truck.engineOn = true;
    truck.setGear('D');
    truck.physics.body.setLinvel({ x: 0, y: 0, z: 5 }, true);
    truck.physics.cruise = 5;

    expect(truck.toggleEngine()).toBe(true);
    expect(truck.engineOn).toBe(false);
    expect(truck.gear).toBe('N');
    expect(truck.physics.cruise).toBeNull();
    expect(truck.tryLeave()).toBe(false);
  });
});
