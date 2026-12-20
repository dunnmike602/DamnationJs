import { readFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, BoxGeometry, Group, Mesh, PerspectiveCamera, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it, vi } from 'vitest';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { loadGlb } from '../../core/glbCache.js';
import { PhysicsWorld } from '../../core/PhysicsWorld.js';
import { WorldProbe } from '../../core/WorldProbe.js';
import { buildFortSableBlockout, loadFortSableModels } from '../fortSableBlockout.js';
import { COMPOUND, HANGARS, HANGAR_FRONT, hangarBayAt } from '../fortSableLayout.js';
import { HANGAR_DOOR_DURATION, resetHangarDoors, restoreHangarDoors, snapshotHangarDoors, updateHangarDoors } from '../hangarDoors.js';

vi.mock('../../core/glbCache.js', () => ({ loadGlb: vi.fn() }));
vi.mock('../hangarDoors.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadHangarDoorSound: async () => {},
}));

it('gives each hangar independent switches, sliding leaves, collision and saved poses', async () => {
  const loader = new GLTFLoader().register(() => ({
    name: 'node-test-texture',
    async loadTexture() { return new Texture(); },
  }));
  const models = new Map();
  for (const file of ['hanger1.glb', 'switch1.glb']) {
    const bytes = await readFile(new URL(`../../../public/models/FortSable/${file}`, import.meta.url));
    models.set(file, await loader.parseAsync(Uint8Array.from(bytes).buffer, ''));
  }
  vi.mocked(loadGlb).mockImplementation(async (url) => models.get(url.split('/').pop())
    ?? { scene: new Group().add(new Mesh(new BoxGeometry(4, 2, 0.2))) });

  await RAPIER.init();
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const physics = new PhysicsWorld(RAPIER);
  try {
    const fort = buildFortSableBlockout(physics);
    await loadFortSableModels(fort);
    fort.updateMatrixWorld(true);
    expect(fort.getObjectByName('transmitter')).toBeUndefined();
    expect(vi.mocked(loadGlb).mock.calls.filter(([url]) => url.endsWith('/hanger1.glb'))).toHaveLength(1);
    expect(vi.mocked(loadGlb).mock.calls.some(([url]) => url.endsWith('/transmitter1.glb'))).toBe(false);
    const { x } = HANGAR_FRONT;
    const y = COMPOUND.elevation + 1.5;
    const cast = (rayX, rayZ, dx, dz, length) => physics.world.castRay(
      new RAPIER.Ray({ x: rayX, y, z: rayZ }, { x: dx, y: 0, z: dz }),
      length, true,
    );
    const placed = HANGARS.map(({ id }) => fort.getObjectByName(id));
    const [original, middle, north] = placed;
    const camera = new PerspectiveCamera(65, 1, 0.1, 1000);
    const deps = {
      cameraRig: { camera },
      player: { active: true },
      truck: { object: new Group(), model: null },
      world: { blockout: fort },
      isPlaying: () => true, isLeaving: () => false, isBlocked: () => false,
      padAim: { active: false },
      hud: { flash: vi.fn() },
      prompts: { hideEnter() {}, hideReset() {}, hideStart() {} },
    };
    const probe = new WorldProbe(deps);
    const aimSwitch = (model, companion, button) => {
      const pedestal = fort.getObjectByName(`${model.name}-switch${companion ? '-b' : ''}`);
      const part = pedestal.getObjectByName(button);
      const point = new Box3().setFromObject(part, true).getCenter(new Vector3());
      const center = new Box3().setFromObject(pedestal, true).getCenter(new Vector3());
      const outward = point.clone().sub(center).setY(0).normalize();
      camera.position.copy(point).addScaledVector(outward, 0.8);
      camera.position.y += 0.15;
      camera.lookAt(point);
      camera.updateMatrixWorld(true);
    };
    const expectEntrances = (open) => {
      physics.step();
      expect(placed.map(({ position }) => cast(x + 3, position.z, -1, 0, 6) === null)).toEqual(open);
    };
    expectEntrances([false, false, false]);
    expect(new Set(placed.map(({ position }) => hangarBayAt(x + 1, position.z))).size).toBe(3);
    const leftLeaves = placed.map((model) => model.getObjectByName('DOOR_1_LEFT'));
    const closed = leftLeaves.map((leaf) => leaf.getWorldPosition(new Vector3()));

    for (const model of placed) {
      const { z } = model.position;
      for (const companion of [false, true]) {
        aimSwitch(model, companion, 'BUTTON_1');
        expect(probe.compute(0, 0)).toEqual({ id: model.name, next: 'closed' });
        aimSwitch(model, companion, 'BUTTON_2');
        expect(probe.compute(0, 0)).toEqual({ id: model.name, next: 'open' });
      }
      for (const name of ['tripo_part_3', 'tripo_part_4']) {
        const bounds = new Box3().setFromObject(model.getObjectByName(name), true);
        const side = Math.sign((bounds.min.z + bounds.max.z) / 2 - z);
        const outerZ = side > 0 ? bounds.max.z : bounds.min.z;
        // The fit includes a roof overhang. Walking past the walls under it must be clear.
        expect(cast(bounds.max.x + 0.2, outerZ + side * 2, 0, -side, 4)).toBeNull();
        expect(cast(bounds.max.x - 0.8, outerZ + side * 2, 0, -side, 4)).not.toBeNull();
        // Fixed front panels still block either side of the door opening.
        expect(cast(x + 3, z + side * 7, -1, 0, 6)).not.toBeNull();
      }
    }

    aimSwitch(middle, false, 'BUTTON_2');
    deps.player.active = false;
    probe.activate(0, 0);
    deps.player.active = true;
    expect(snapshotHangarDoors(fort)[middle.name].to).toBeNull();
    probe.activate(0, 0);
    updateHangarDoors(fort, HANGAR_DOOR_DURATION / 2);
    expectEntrances([false, false, false]);
    expect(snapshotHangarDoors(fort)[middle.name].t).toBeCloseTo(0.5);
    expect(leftLeaves[0].getWorldPosition(new Vector3())).toEqual(closed[0]);
    expect(leftLeaves[1].getWorldPosition(new Vector3()).z).toBeGreaterThan(closed[1].z);
    expect(leftLeaves[2].getWorldPosition(new Vector3())).toEqual(closed[2]);

    aimSwitch(north, true, 'BUTTON_2');
    probe.activate(0, 0);
    updateHangarDoors(fort, HANGAR_DOOR_DURATION / 2);
    expectEntrances([false, true, false]);
    const saved = snapshotHangarDoors(fort);
    resetHangarDoors(fort);
    expectEntrances([false, false, false]);
    restoreHangarDoors(fort, saved);
    expectEntrances([false, true, false]);
    updateHangarDoors(fort, HANGAR_DOOR_DURATION / 2);
    expectEntrances([false, true, true]);

    aimSwitch(middle, true, 'BUTTON_1');
    probe.activate(0, 0);
    updateHangarDoors(fort, HANGAR_DOOR_DURATION);
    expectEntrances([false, false, true]);
    restoreHangarDoors(fort, { [original.name]: saved[middle.name] });
    expectEntrances([true, false, false]);
  } finally {
    physics.dispose();
    materialRegistry.clearBodies();
    vi.unstubAllGlobals();
  }
});
