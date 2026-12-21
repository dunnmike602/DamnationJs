import { readFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, BoxGeometry, Group, Mesh, PerspectiveCamera, Raycaster, Texture, Triangle, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it, vi } from 'vitest';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { loadGlb } from '../../core/glbCache.js';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { WorldProbe } from '../../core/WorldProbe.js';
import { initializeSableTerrain } from '../../environment/sableTerrainData.js';
import { Terrain } from '../../environment/Terrain.js';
import { Player } from '../../player/Player.js';
import { terrainBounds } from '../fortSable.js';
import { buildFortSableBlockout, loadFortSableModels } from '../fortSableBlockout.js';
import { COMPOUND, HANGARS, HANGAR_FRONT, LAYOUT_SCALE, hangarBayAt } from '../fortSableLayout.js';
import { HANGAR_DOOR_DURATION, resetHangarDoors, restoreHangarDoors, setHangarDoors, snapshotHangarDoors, updateHangarDoors } from '../hangarDoors.js';

vi.mock('../../core/glbCache.js', () => ({ loadGlb: vi.fn() }));
vi.mock('../hangarDoors.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadHangarDoorSound: async () => {},
}));

async function withFort(check) {
  const loader = new GLTFLoader().register(() => ({
    name: 'node-test-texture',
    async loadTexture() { return new Texture(); },
  }));
  const models = new Map();
  for (const file of ['hanger1.glb', 'switch1.glb', 'pumps1.glb']) {
    const bytes = await readFile(new URL(`../../../public/models/FortSable/${file}`, import.meta.url));
    models.set(file, await loader.parseAsync(Uint8Array.from(bytes).buffer, ''));
  }
  vi.mocked(loadGlb).mockClear().mockImplementation(async (url) => models.get(url.split('/').pop())
    ?? { scene: new Group().add(new Mesh(new BoxGeometry(4, 2, 0.2))) });

  await RAPIER.init();
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const physics = new PhysicsWorld(RAPIER);
  try {
    const fort = buildFortSableBlockout(physics);
    await loadFortSableModels(fort);
    fort.updateMatrixWorld(true);
    await check(fort, physics);
  } finally {
    physics.dispose();
    materialRegistry.clearBodies();
    vi.unstubAllGlobals();
  }
}

it('repeats the first hangar’s switch positions, wall clearance and button bindings at each bay', () =>
  withFort((fort, physics) => {
    physics.step();
    const poses = [
      ['-switch', -58.857401006966455, 4.04, 4.229423366910977, Math.PI / 2],
      ['-switch-b', -60.573679956802856, 4.075566946774557, 2.400000000000001, Math.PI * 1.5],
    ];
    for (const { id, z } of HANGARS) {
      const bay = fort.getObjectByName(id);
      const offsetZ = z * LAYOUT_SCALE - HANGAR_FRONT.z;
      for (const [suffix, x, y, firstZ, yaw] of poses) {
        const pedestal = fort.getObjectByName(`${id}${suffix}`);
        const p = pedestal.getWorldPosition(new Vector3());
        expect(p.x).toBeCloseTo(x, 12);
        expect(p.y).toBeCloseTo(y, 12);
        expect(p.z).toBeCloseTo(firstZ + offsetZ, 12);
        expect(pedestal.rotation.y).toBe(yaw);
        expect(pedestal.scale.toArray()).toEqual([1.4, 1.4, 1.4]);
        expect(pedestal.getObjectByName('BUTTON_1').userData.hangarButton).toEqual({ id, next: 'closed' });
        expect(pedestal.getObjectByName('BUTTON_2').userData.hangarButton).toEqual({ id, next: 'open' });

        const hit = physics.world.castRay(
          new RAPIER.Ray({ x: p.x, y: p.y + 2, z: p.z }, { x: 0, y: -1, z: 0 }),
          1, true,
        );
        expect(hit?.timeOfImpact).toBeCloseTo(0.6, 5);
        const at = hit.collider.translation();
        expect(at.x).toBeCloseTo(p.x, 5);
        expect(at.y).toBeCloseTo(p.y + 0.7, 5);
        expect(at.z).toBeCloseTo(p.z, 5);

        const clearance = new Box3().setFromObject(pedestal, true).expandByScalar(0.005);
        bay.traverse((part) => {
          if (!part.isMesh || !part.visible) return;
          const wall = new Box3().setFromObject(part, true);
          if (!wall.intersectsBox(clearance)) return;
          // One mesh can contain several separated panels, so check the surface itself.
          const vertices = part.geometry.getAttribute('position');
          const indices = part.geometry.getIndex();
          const triangle = new Triangle();
          for (let i = 0; i < (indices?.count ?? vertices.count); i += 3) {
            [triangle.a, triangle.b, triangle.c].forEach((point, corner) => {
              const vertex = i + corner;
              point.fromBufferAttribute(vertices, indices ? indices.getX(vertex) : vertex).applyMatrix4(part.matrixWorld);
            });
            expect(clearance.intersectsTriangle(triangle), `${pedestal.name}: ${part.name}`).toBe(false);
          }
        });
      }
    }
  }));

it('places the fuel pumps inside each hangar and blocks movement through them', () =>
  withFort((fort, physics) => {
    physics.step();
    const first = fort.getObjectByName('hangar-pumps');
    first.updateWorldMatrix(true, true);
    const firstOrigin = first.getWorldPosition(new Vector3());
    expect(firstOrigin.x).toBeCloseTo(-72.84963025748729, 5);
    expect(firstOrigin.y).toBeCloseTo(4.205712108425712, 5);
    expect(firstOrigin.z).toBeCloseTo(3.1082183436103854, 5);
    expect(first.scale.x).toBeCloseTo(1.2552588326887695, 6);
    expect(first.scale.y).toBeCloseTo(1.2047272480901992, 6);
    expect(first.scale.z).toBeCloseTo(1, 6);
    let relative = null;
    for (const { id } of HANGARS) {
      const bay = fort.getObjectByName(id);
      const pumps = fort.getObjectByName(`${id}-pumps`);
      expect(pumps, id).toBeDefined();
      const bounds = new Box3().setFromObject(pumps, true);
      const bayBounds = new Box3().setFromObject(bay, true);
      const offset = pumps.getWorldPosition(new Vector3()).sub(bay.getWorldPosition(new Vector3()));
      if (!relative) relative = offset.clone();
      else expect(offset.distanceTo(relative), id).toBeLessThan(1e-6);
      expect(pumps.scale.x, id).toBeCloseTo(first.scale.x, 6);
      expect(pumps.scale.y, id).toBeCloseTo(first.scale.y, 6);
      expect(pumps.scale.z, id).toBeCloseTo(first.scale.z, 6);
      expect(bounds.min.x).toBeGreaterThan(bayBounds.min.x);
      expect(bounds.max.x).toBeLessThan(bayBounds.max.x);
      expect(bounds.min.z).toBeGreaterThan(bayBounds.min.z);
      expect(bounds.max.z).toBeLessThan(bayBounds.max.z);
      expect(bounds.min.y, id).toBeCloseTo(
        4.205712108425712 + -0.003848407184705138 * 1.2047272480901992, 5,
      );
      expect(pumps.rotation.y).toBeCloseTo(bay.rotation.y, 10);

      const center = bounds.getCenter(new Vector3());
      const hit = physics.world.castRay(
        new RAPIER.Ray({ x: center.x, y: bounds.max.y + 1, z: center.z }, { x: 0, y: -1, z: 0 }),
        bounds.getSize(new Vector3()).y + 2,
        true,
      );
      expect(hit, id).not.toBeNull();
      expect(bounds.max.y + 1 - hit.timeOfImpact).toBeCloseTo(bounds.max.y, 2);

      const clearance = bounds.clone().expandByScalar(-0.02);
      bay.traverse((part) => {
        if (!part.isMesh || !part.visible) return;
        if (!new Box3().setFromObject(part, true).intersectsBox(clearance)) return;
        const vertices = part.geometry.getAttribute('position');
        const indices = part.geometry.getIndex();
        const triangle = new Triangle();
        for (let i = 0; i < (indices?.count ?? vertices.count); i += 3) {
          [triangle.a, triangle.b, triangle.c].forEach((point, corner) => {
            const vertex = i + corner;
            point.fromBufferAttribute(vertices, indices ? indices.getX(vertex) : vertex).applyMatrix4(part.matrixWorld);
          });
          expect(clearance.intersectsTriangle(triangle), `${pumps.name}: ${part.name}`).toBe(false);
        }
      });
    }
  }));

it('uses the game terrain as the visible and physical floor through all three hangar entrances', () =>
  withFort(async (fort, physics) => {
    await initializeSableTerrain();
    const terrain = new Terrain(physics, terrainBounds());
    try {
      for (const { id } of HANGARS) setHangarDoors(fort, id, 'open');
      updateHangarDoors(fort, HANGAR_DOOR_DURATION);
      physics.step();
      const down = new Vector3(0, -1, 0);
      for (const { id, z } of HANGARS) {
        const bay = fort.getObjectByName(id);
        expect(new Box3().setFromObject(bay).min.y).toBeCloseTo(COMPOUND.elevation, 4);
        expect(bay.getObjectByName('Geom137__asset')).toBeUndefined();
        for (const offset of [-7.5, -0.5, 0, 1.75, 3.6]) {
          const origin = new Vector3(HANGAR_FRONT.x + offset, 5.2, z * LAYOUT_SCALE);
          const hit = physics.world.castRay(new RAPIER.Ray(origin, down), 1.3, true);
          expect(hit?.collider.parent()?.handle).toBe(terrain.body.handle);
          const [surface] = new Raycaster(origin, down).intersectObjects([bay, terrain.mesh], true);
          expect(surface.object.name, `${id} at ${offset} m, surface Y ${surface.point.y}`).toBe('terrain');
          expect(origin.y - hit.timeOfImpact).toBeCloseTo(surface.point.y, 4);
        }
      }
    } finally {
      terrain.mesh.geometry.dispose();
      terrain.mesh.material.dispose();
    }
  }));

it('blocks walking through hangar walls, equipment and closed doors, but lets the player enter an open bay', () =>
  withFort(async (fort, physics) => {
    await initializeSableTerrain();
    const terrain = new Terrain(physics, terrainBounds());
    const player = new Player(physics);
    const move = { activeDevice: 'gamepad', moveX: 0, moveY: 1, down: () => false };
    const walk = (x, z, yaw) => {
      player.spawnAt({ x, z, yaw });
      physics.step();
      for (let frame = 0; frame < 210; frame += 1) {
        player.step(FIXED_DT, move);
        physics.step();
      }
      return player.body.translation();
    };
    try {
      for (const { id, z } of HANGARS) {
        const bay = fort.getObjectByName(id);
        const centerZ = z * LAYOUT_SCALE;
        const faceX = HANGAR_FRONT.x;
        const equipment = new Box3().setFromObject(bay.getObjectByName('mesh005__asset'), true);
        const point = equipment.getCenter(new Vector3());
        const outward = Math.sign(point.z - centerZ);
        const edge = outward < 0 ? equipment.min.z : equipment.max.z;
        const fromSide = walk(point.x, edge + 1.5 * outward, outward < 0 ? 0 : Math.PI);
        expect((fromSide.z - edge) * outward, id).toBeGreaterThan(0.1);
        const rearStart = faceX - 16;
        const [rearWall] = new Raycaster(
          new Vector3(rearStart, COMPOUND.elevation + 1.25, centerZ), new Vector3(1, 0, 0),
        ).intersectObject(bay, true);
        expect(walk(rearStart, centerZ, Math.PI / 2).x, id).toBeLessThan(rearWall.point.x - 0.1);
        expect(walk(faceX + 3, centerZ, -Math.PI / 2).x, id).toBeGreaterThan(faceX - 0.1);
        setHangarDoors(fort, id, 'open');
        updateHangarDoors(fort, HANGAR_DOOR_DURATION);
        expect(walk(faceX + 3, centerZ, -Math.PI / 2).x, id).toBeLessThan(faceX - 2);
      }
    } finally {
      player.standDown();
      terrain.mesh.geometry.dispose();
      terrain.mesh.material.dispose();
    }
  }));

it('gives each hangar independent switches, sliding leaves, collision and saved poses', () =>
  withFort((fort, physics) => {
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
      // Lower side wall panels in hanger1.glb, at the height of the collision ray.
      for (const name of ['mesh009__asset', 'mesh022__asset']) {
        const bounds = new Box3().setFromObject(model.getObjectByName(name), true);
        const side = Math.sign((bounds.min.z + bounds.max.z) / 2 - z);
        const outerZ = side > 0 ? bounds.max.z : bounds.min.z;
        // The apron in front of the building is clear; the side wall is solid.
        expect(cast(x + 0.6, outerZ + side * 2, 0, -side, 4) === null).toBe(true);
        expect(cast(bounds.max.x - 0.8, outerZ + side * 2, 0, -side, 4) === null).toBe(false);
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
  }));
