import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { Terrain } from '../../environment/Terrain.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { Player } from '../../player/Player.js';
import { VehiclePhysics } from '../../vehicle/VehiclePhysics.js';
import { ROAD, terrainBounds } from '../fortSable.js';
import { buildFortSableBlockout, loadFortSableModels } from '../fortSableBlockout.js';
import { PLACEMENTS } from '../fortSableLayout.js';
import { forgetMovable, isMovableHandle, resetMovables } from '../movable.js';

vi.mock('../../core/glbCache.js', () => ({
  loadGlb: async (url) => {
    const scene = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(4, 2, 0.2)));
    if (String(url).includes('tower3')) {
      const part = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.56));
      part.name = 'tripo_part_0';
      scene.add(part);
    }
    return { scene };
  },
}));

vi.mock('../hangarDoors.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadHangarDoorSound: async () => {},
}));

const gate = PLACEMENTS.find(({ id }) => id === 'main-gate');
const sprint = { activeDevice: 'gamepad', moveX: 0, moveY: 1, sprintHeld: true, down: () => false };

describe('Fort Sable main gate', () => {
  let physics;
  let terrain;
  let fort;

  beforeAll(async () => RAPIER.init());
  beforeEach(async () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    physics = new PhysicsWorld(RAPIER);
    terrain = new Terrain(physics, terrainBounds());
    fort = buildFortSableBlockout(physics);
    await loadFortSableModels(fort);
  });
  afterEach(() => {
    resetMovables(physics.world);
    physics.world.forEachRigidBody((body) => {
      if (isMovableHandle(body.handle)) forgetMovable(body.handle);
    });
    fort.traverse((object) => object.geometry?.dispose());
    terrain.mesh.geometry.dispose();
    terrain.mesh.material.dispose();
    physics.dispose();
    materialRegistry.clearBodies();
    vi.unstubAllGlobals();
  });

  it('blocks a sprint from either side, away from the centre of the gate', () => {
    const { x, z } = gate.position;
    const player = new Player(physics);
    for (const [offset, side] of [[2, -1], [-2, 1]]) {
      player.spawnAt({ x: x + offset, z: z + side * 6, yaw: side < 0 ? 0 : Math.PI });
      physics.step();
      for (let frame = 0; frame < 110; frame += 1) {
        player.step(FIXED_DT, sprint);
        physics.step();
      }
      const stoppedAt = (player.body.translation().z - z) * side;
      expect(stoppedAt).toBeGreaterThan(0.25);
      expect(stoppedAt).toBeLessThan(2);
    }
  });

  it.each([
    { approach: 'near the gate', startZ: gate.position.z - 16, pastGate: 2 },
    { approach: 'from the southwest road', startZ: gate.position.z - 18, pastGate: 8 },
  ])('lets the Hellhound knock the gate down and pass through $approach', ({ startZ, pastGate }) => {
    const { x, y, z } = gate.position;
    const gateBodies = [];
    physics.world.forEachRigidBody((body) => {
      const pos = body.translation();
      if (isMovableHandle(body.handle) && Math.hypot(pos.x - x, pos.y - y, pos.z - z) < 0.01) gateBodies.push(body);
    });
    expect(gateBodies).toHaveLength(1);
    const truck = new VehiclePhysics(physics, { spawn: { x, y: terrainHeight(x, startZ) + 1.5, z: startZ, yaw: 0 } });
    for (let frame = 0; frame < 90; frame += 1) truck.step(FIXED_DT, { gear: 'P' });
    for (let frame = 0; frame < 1800 && truck.body.translation().z < z + pastGate; frame += 1) {
      truck.step(FIXED_DT, { gear: 'D', throttle: 0.65 });
    }
    const rotation = gateBodies[0].rotation();
    expect(Math.hypot(rotation.x, rotation.z)).toBeGreaterThan(0.35);
    expect(truck.body.translation().z).toBeGreaterThanOrEqual(z + pastGate);
    expect(truck.flipped).toBe(false);
  });

  it('lets the Hellhound knock the east gate down and pass through', () => {
    const east = PLACEMENTS.find(({ id }) => id === 'east-gate');
    const { x, y, z } = east.position;
    const gateBodies = [];
    physics.world.forEachRigidBody((body) => {
      const pos = body.translation();
      if (isMovableHandle(body.handle) && Math.hypot(pos.x - x, pos.y - y, pos.z - z) < 0.01) gateBodies.push(body);
    });
    expect(gateBodies).toHaveLength(1);
    const startX = x + 18;
    const truck = new VehiclePhysics(physics, {
      spawn: { x: startX, y: terrainHeight(startX, z) + 1.5, z, yaw: -Math.PI / 2 },
    });
    for (let frame = 0; frame < 90; frame += 1) truck.step(FIXED_DT, { gear: 'P' });
    for (let frame = 0; frame < 1800 && truck.body.translation().x > x - 8; frame += 1) {
      truck.step(FIXED_DT, { gear: 'D', throttle: 0.65 });
    }
    const rotation = gateBodies[0].rotation();
    expect(Math.hypot(rotation.x, rotation.z)).toBeGreaterThan(0.35);
    expect(truck.body.translation().x).toBeLessThanOrEqual(x - 8);
    expect(truck.flipped).toBe(false);
  });
});
