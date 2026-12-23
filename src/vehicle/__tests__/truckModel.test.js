import { readFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, BoxGeometry, Group, Mesh, Quaternion, Raycaster, ShaderLib, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it, vi } from 'vitest';
import { Camera } from '../../core/Camera.js';
import { BOARD_OPEN_HOLD, LeaveSequence } from '../../core/LeaveSequence.js';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { loadGlb } from '../../core/glbCache.js';
import { Terrain } from '../../environment/Terrain.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { codeFor } from '../../input/KeyBindingsRuntime.js';
import { Player } from '../../player/Player.js';
import { DoorState, doorsAnimating, updateDoors } from '../../world/doors.js';
import { buildFortSableBlockout, loadFortSableModels } from '../../world/fortSableBlockout.js';
import { terrainBounds } from '../../world/fortSable.js';
import { HANGAR_FRONT } from '../../world/fortSableLayout.js';
import { HANGAR_DOOR_DURATION, setHangarDoors, updateHangarDoors } from '../../world/hangarDoors.js';
import { Truck, truckModelUrls } from '../Truck.js';
import { MAX_STEER_ANGLE } from '../VehiclePhysics.js';
import { WHEEL_NAMES } from '../Wheels.js';

vi.mock('../../core/glbCache.js', () => ({ loadGlb: vi.fn() }));
vi.mock('../../world/hangarDoors.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadHangarDoorSound: async () => {},
}));

it('loads BaseModel as the driveable exterior and keeps the separate cabin and equipment', async () => {
  const [baseUrl, cabinUrl, searchlightUrl, gunUrl] = truckModelUrls();
  expect(baseUrl).toMatch(/\/Hellhound\/BaseModel\.glb$/);
  expect(cabinUrl).toMatch(/\/Hellhound\/basemodelint\.glb$/);
  const scenes = new Map();
  const exteriorWindows = new Map();
  const doorwayParts = new Map();
  const wheelOrigins = new Map();
  const rearLensMaps = new Map();
  const cabinSeats = new Map();
  let cabinYoke;
  let originalHull;
  let searchlightAsset;
  let gunAsset;
  vi.mocked(loadGlb).mockImplementation(async (url) => {
    const file = url.split('/models/')[1];
    const bytes = await readFile(new URL(`../../../public/models/${file}`, import.meta.url));
    // Keep the real meshes and metadata without using the browser's image decoder.
    const loader = new GLTFLoader().register(() => ({
      name: 'node-test-texture',
      async loadTexture() { return new Texture(); },
    }));
    const result = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
    scenes.set(url, result.scene);
    if (url === baseUrl) {
      originalHull = result.scene.getObjectByName('BRAKE_LIGHT_R');
      for (const name of [
        'model', 'Yoke', 'COLUMN',
        'tripo_node_50e6278d-9dd1-459b-8c8c-bcf0db2c45d6001',
        'tripo_node_50e6278d-9dd1-459b-8c8c-bcf0db2c45d6002',
      ]) {
        const part = result.scene.getObjectByName(name);
        doorwayParts.set(part, part.getWorldPosition(new Vector3()));
      }
      for (const [id, source] of [
        ['TAIL_LIGHT_R', 'TAIL_LIGHT_2'],
        ['TAIL_LIGHT_L', 'TAIL_LIGHT_L'],
        ['BRAKE_LIGHT_R', 'BRAKE_LIGHT_2'],
        ['BRAKE_LIGHT_L', 'BRAKE_LIGHT_1'],
      ]) {
        rearLensMaps.set(id, result.scene.getObjectByName(source).material.map);
      }
      result.scene.traverse((node) => {
        if (node.isMesh && /^WINDOW_/i.test(node.name)) exteriorWindows.set(node, node.material);
        if (WHEEL_NAMES.includes(node.name)) wheelOrigins.set(node.name, node.getWorldPosition(new Vector3()));
      });
    }
    if (url === cabinUrl) {
      for (const id of ['POV_1', 'POV_2', 'POV_3']) {
        const node = result.scene.getObjectByName(id);
        cabinSeats.set(id, { node, position: node.getWorldPosition(new Vector3()) });
      }
      const node = result.scene.getObjectByName('YOKE');
      cabinYoke = { node, position: node.position.clone(), neutral: node.quaternion.clone() };
    }
    if (url === searchlightUrl) {
      const source = result.scene.getObjectByName('POV_1');
      const head = result.scene.getObjectByName('SPOT');
      searchlightAsset = {
        source, head, material: head.material, base: result.scene.getObjectByName('SPOT_BASE'),
        lens: head.worldToLocal(source.getWorldPosition(new Vector3())),
      };
    }
    if (url === gunUrl) {
      gunAsset = {
        base: result.scene.getObjectByName('GUN1_BASE'),
        gimbal: result.scene.getObjectByName('GIMBAL'),
        barrel: result.scene.getObjectByName('GUN_1'),
        magazine: result.scene.getObjectByName('MAGAZINE_1'),
      };
    }
    return result;
  });

  await RAPIER.init();
  const physics = new PhysicsWorld(RAPIER);
  try {
    const truck = new Truck(physics);
    await truck.load();

    expect(truck.model).toBe(scenes.get(baseUrl));
    const doorwayInterior = truck.exteriorInterior;
    expect(doorwayInterior.visible).toBe(false);
    expect(doorwayInterior.children).toHaveLength(5);
    expect(doorwayInterior.parent).toBe(truck.object);
    for (const [part, originalPosition] of doorwayParts) {
      expect(part.parent).toBe(doorwayInterior);
      expect(truck.model.getObjectByName(part.name)).toBeUndefined();
      const expected = originalPosition.multiplyScalar(truck.model.scale.x);
      expect(part.getWorldPosition(new Vector3()).distanceTo(expected)).toBeLessThan(1e-6);
    }
    const hull = truck.model.getObjectByName('HULL');
    const hullMaterial = hull.material;
    expect(hull).toBe(originalHull);
    expect(new Box3().setFromObject(hull).getSize(new Vector3()).z).toBeGreaterThan(4);
    expect(hullMaterial).toMatchObject({ transparent: false, opacity: 1, depthWrite: true });
    expect(exteriorWindows.size).toBeGreaterThan(0);
    for (const [window, material] of exteriorWindows) {
      expect(window.material).toBe(material);
      expect(window.material).toMatchObject({ transparent: false, opacity: 1, depthWrite: true });
    }

    const expectBaseAtSocket = (part, name) => {
      const bounds = new Box3().setFromObject(part, true);
      const contact = bounds.getCenter(new Vector3());
      contact.y = bounds.min.y;
      const socket = truck.model.getObjectByName(name);
      expect(socket.getWorldPosition(new Vector3()).distanceTo(contact)).toBeLessThan(1e-6);
    };
    const gun = truck.gun;
    expect(gun.base).toBe(gunAsset.base);
    expect(gun.gunRoot).toBe(gunAsset.barrel);
    expect(gunAsset.gimbal.parent).toBe(gun.pivot);
    expect(gunAsset.magazine.parent).toBe(gun.pitchPivot);
    expect(gun.pivot).toBe(truck.model.getObjectByName('GUN_YAW'));
    expectBaseAtSocket(gun.base, 'WEAPON_1');
    const aimOrigin = new Vector3();
    const aimDirection = new Vector3();
    expect(gun.readAim(aimOrigin, aimDirection)).toBe(true);
    expect(aimDirection.distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-6);
    expect(aimOrigin.z).toBeGreaterThan(new Box3().setFromObject(gun.gunRoot, true).max.z);
    gun.setAim(0.5, -0.2);
    expect(gun.readAim(aimOrigin, aimDirection)).toBe(true);
    expect(aimDirection.x).toBeGreaterThan(0.4);
    expect(aimDirection.y).toBeGreaterThan(0.19);
    expectBaseAtSocket(gun.base, 'WEAPON_1');
    gun.setAim(0, 0);

    const searchlight = truck.searchlight;
    expect(searchlight.base).toBe(searchlightAsset.base);
    expectBaseAtSocket(searchlight.base, 'EQUIP_1');
    expect(searchlight.source).toBe(searchlightAsset.source);
    expect(searchlight.head).toBe(searchlightAsset.head);
    expect(searchlight.source.position.distanceTo(searchlightAsset.lens)).toBeLessThan(1e-6);
    expect(truck.model.getObjectByName('POV_1')).not.toBe(searchlight.source);
    const emitters = searchlight.emitters.map(({ spot }) => spot);
    expect(emitters).toHaveLength(4);
    expect(emitters.every(({ visible }) => !visible)).toBe(true);
    expect(searchlight.cone.visible).toBe(false);
    expect(searchlight.lensMaterial.emissiveIntensity).toBe(0);
    const [housing, lens] = searchlight.head.material;
    expect(housing).toBe(searchlightAsset.material);
    expect(lens).toBe(searchlight.lensMaterial);
    expect(lens.map).toBe(housing.map);
    const faceMaterialAt = (x, y, front = true) => {
      const { head } = searchlight;
      const lensOrigin = searchlightAsset.lens;
      const origin = head.localToWorld(new Vector3(lensOrigin.x + x, lensOrigin.y + y, front ? 1 : -1));
      const direction = new Vector3(0, 0, front ? -1 : 1).transformDirection(head.matrixWorld);
      return new Raycaster(origin, direction).intersectObject(head, false)[0]?.face.materialIndex;
    };
    for (const [x, y] of [[0, 0], [0.105, 0.105], [-0.105, 0.105], [-0.105, -0.105], [0.105, -0.105]]) {
      expect(faceMaterialAt(x, y)).toBe(1);
    }
    expect(faceMaterialAt(0.244, 0)).toBe(0); // Outer rim
    expect(faceMaterialAt(0, 0.17)).toBe(0); // Front guard
    expect(faceMaterialAt(0, 0, false)).toBe(0); // Back of the housing
    const beamRadius = searchlight.cone.geometry.parameters.radiusTop;
    const lensRadius = beamRadius / searchlight.head.getWorldScale(new Vector3()).x;
    expect(lensRadius).toBeCloseTo(0.206, 3);
    const nearRim = new Vector3().fromBufferAttribute(searchlight.cone.geometry.getAttribute('position'), 0);
    expect(nearRim.z).toBeCloseTo(0, 5);
    expect(nearRim.length()).toBeCloseTo(beamRadius, 5);
    const expectBeamAtLens = () => {
      const { head, cone, source } = searchlight;
      const lensCenter = head.worldToLocal(cone.getWorldPosition(new Vector3()));
      expect(lensCenter.z).toBeCloseTo(0.24, 2);
      const forward = searchlight.source.getWorldDirection(new Vector3());
      expect(cone.getWorldDirection(new Vector3()).distanceTo(forward)).toBeLessThan(1e-6);
      const quadrants = new Set();
      for (const spot of emitters) {
        const origin = spot.getWorldPosition(new Vector3());
        const local = head.worldToLocal(origin.clone());
        const { x, y } = local.clone().sub(lensCenter);
        quadrants.add(`${Math.sign(x)},${Math.sign(y)}`);
        expect(Math.hypot(x, y)).toBeCloseTo(lensRadius * 0.6, 5);
        expect(local.z).toBeGreaterThan(source.position.z);
        const aim = spot.target.getWorldPosition(new Vector3()).sub(origin).normalize();
        expect(aim.distanceTo(forward)).toBeLessThan(1e-6);
      }
      expect(quadrants.size).toBe(4);
    };
    expectBeamAtLens();
    searchlight.restoreState({ on: true, spin: false, yaw: 0.7, pitch: 0.2 });
    expect(emitters.every(({ visible }) => visible)).toBe(true);
    expect(emitters.reduce((total, { intensity }) => total + intensity, 0)).toBe(480);
    expect(searchlight.cone.visible).toBe(true);
    expect(searchlight.cone.material.opacity).toBe(0.12);
    expect(lens.emissiveIntensity).toBeGreaterThan(0);
    expect(housing.emissive.getHex()).toBe(0);
    expectBeamAtLens();
    expectBaseAtSocket(searchlight.base, 'EQUIP_1');
    truck.setCockpitPresentation(true);
    expect(searchlight.cone.visible).toBe(false);
    expect(emitters.every(({ visible }) => visible)).toBe(true);
    truck.setCockpitPresentation(false);
    expect(searchlight.cone.visible).toBe(true);
    searchlight.restoreState({ on: false, spin: false, yaw: 0, pitch: 0 });
    expect(emitters.every(({ visible }) => !visible)).toBe(true);
    expect(lens.emissiveIntensity).toBe(0);

    expect(truck.spots).toHaveLength(4);
    const rightLens = truck.model.getObjectByName('LIGHT_FR_1');
    const leftLens = truck.model.getObjectByName('LIGHT_FL_1');
    expect(new Box3().setFromObject(rightLens).min.z).toBeGreaterThan(2);
    expect(new Box3().setFromObject(rightLens).max.x).toBeLessThan(0);
    expect(rightLens.material.map).toBe(hullMaterial.map);
    expect(rightLens.material.emissiveIntensity).toBe(0);
    expect(truck.object.getObjectByName('LIGHT_FR_1_BEAM').position.z).toBeCloseTo(
      truck.object.getObjectByName('LIGHT_FL_1_BEAM').position.z, 1,
    );
    truck.setHeadlights(true);
    expect(truck.spots.every(({ visible }) => visible)).toBe(true);
    expect(rightLens.material.emissiveIntensity).toBe(14);
    expect(leftLens.material.emissiveIntensity).toBe(14);
    expect(hullMaterial.emissiveIntensity).not.toBe(14);
    truck.setHeadlights(false);
    expect(rightLens.material.emissiveIntensity).toBe(0);

    const tailLenses = ['TAIL_LIGHT_R', 'TAIL_LIGHT_L'].map((name) => truck.model.getObjectByName(name));
    const brakeLenses = ['BRAKE_LIGHT_R', 'BRAKE_LIGHT_L'].map((name) => truck.model.getObjectByName(name));
    const fromRear = new Vector3(0, -0.3, 1).normalize();
    for (const lens of [...tailLenses, ...brakeLenses]) {
      const bounds = new Box3().setFromObject(lens);
      expect(bounds.max.z).toBeLessThan(-2);
      const from = bounds.getCenter(new Vector3()).addScaledVector(fromRear, -3);
      expect(new Raycaster(from, fromRear).intersectObject(truck.model, true)[0]?.object).toBe(lens);
      expect(lens.material.map).toBe(rearLensMaps.get(lens.name));
      expect(lens.material.map).not.toBe(hullMaterial.map);
      expect(lens.material.emissiveIntensity).toBe(0);
      const shader = { fragmentShader: ShaderLib.standard.fragmentShader };
      lens.material.onBeforeCompile(shader);
      expect(shader.fragmentShader).toContain(
        'outgoingLight = max(outgoingLight, diffuseColor.rgb);\n#include <opaque_fragment>',
      );
    }
    const hullShader = { fragmentShader: ShaderLib.standard.fragmentShader };
    hullMaterial.onBeforeCompile(hullShader);
    expect(hullShader.fragmentShader).toBe(ShaderLib.standard.fragmentShader);
    const rearLampOutput = (lens) => {
      const center = new Box3().setFromObject(lens).getCenter(new Vector3());
      const glow = truck.object.getObjectByName(`${lens.name}_GLOW`);
      const point = truck.object.getObjectByName(`${lens.name}_POINT`);
      expect(glow.position.x).toBe(center.x);
      expect(glow.position.y).toBe(center.y);
      expect(glow.position.z).toBeCloseTo(center.z - 0.08, 6);
      expect(point.position.x).toBe(center.x);
      expect(point.position.y).toBe(center.y);
      return {
        emissive: lens.material.emissive.getHex(),
        intensity: lens.material.emissiveIntensity,
        glow: glow.material.color.getHex(),
        glowOpacity: glow.material.opacity,
        glowVisible: glow.visible,
        point: point.color.getHex(),
        pointIntensity: point.intensity,
        pointVisible: point.visible,
      };
    };
    truck.setHeadlights(true);
    const runningLight = rearLampOutput(tailLenses[0]);
    expect(runningLight).toMatchObject({ emissive: 0xff1515, glowVisible: true, pointVisible: true });
    expect(runningLight.intensity).toBeGreaterThan(0);
    expect(runningLight.glowOpacity).toBeGreaterThan(0);
    expect(runningLight.pointIntensity).toBeGreaterThan(0);

    const off = { intensity: 0, glowOpacity: 0, glowVisible: false, pointIntensity: 0, pointVisible: false };
    for (const lens of brakeLenses) expect(rearLampOutput(lens)).toMatchObject(off);
    truck.setBrakeLights(true);
    for (const lens of [...tailLenses, ...brakeLenses]) expect(rearLampOutput(lens)).toEqual(runningLight);

    truck.setHeadlights(false);
    truck.setCockpitPresentation(true);
    truck.setCockpitPresentation(false);
    for (const lens of tailLenses) expect(rearLampOutput(lens)).toMatchObject(off);
    for (const lens of brakeLenses) expect(rearLampOutput(lens)).toEqual(runningLight);

    truck.setHeadlights(true);
    truck.setBrakeLights(false);
    for (const lens of tailLenses) expect(rearLampOutput(lens)).toEqual(runningLight);
    for (const lens of brakeLenses) expect(rearLampOutput(lens)).toMatchObject(off);
    expect(hullMaterial.emissive.getHex()).toBe(0x000000);
    truck.setHeadlights(false);

    expect(truck.interiorModel).toBe(scenes.get(cabinUrl));
    expect(truck.dashboardScreen).toBe(truck.interiorModel.getObjectByName('DASH_SCREEN'));
    expect(truck.dashboardScreen?.isMesh).toBe(true);
    expect(truck.interiorModel.scale).toEqual(truck.model.scale);
    const cabin = truck.cabinView;
    expect(cabin.views.size).toBe(5);
    for (const [key, id, direction] of [
      [1, 'POV_1', new Vector3(0, 0, 1)],
      [2, 'POV_1', new Vector3(1, 0, 0)],
      [3, 'POV_2', new Vector3(0, 0, 1)],
      [4, 'POV_2', new Vector3(-1, 0, 0)],
      [5, 'POV_3', new Vector3(0, 0, 1).transformDirection(cabinSeats.get('POV_3').node.matrixWorld)],
    ]) {
      const { node, position } = cabinSeats.get(id);
      cabin.active = true;
      expect(cabin.handleKeys({ consume: (code) => code === `Digit${key}` })).toBe(true);
      expect(cabin.currentSeat().node).toBe(node);
      cabin.poseTarget();
      expect(cabin.toPos.distanceTo(position.clone().multiply(truck.model.scale))).toBeLessThan(1e-6);
      expect(cabin.toLook.clone().sub(cabin.toPos).normalize().distanceTo(direction)).toBeLessThan(1e-6);
    }
    cabin.deactivate();
    truck.setCockpitPresentation(true);
    expect(truck.model.visible).toBe(false);
    expect(truck.interiorModel.visible).toBe(true);
    for (const name of ['WINDOW_F', 'WINDOW_SL', 'WINDOW_SR']) {
      const pane = truck.interiorModel.getObjectByName(name);
      expect(pane.material, name)
        .toMatchObject({ transparent: true, opacity: 0, colorWrite: false, depthWrite: false });
    }
    expect(truck.interiorModel.getObjectByName('BRAKE_LIGHT_R').material)
      .toMatchObject({ transparent: false, opacity: 1, colorWrite: true, depthWrite: true });
    truck.setCockpitPresentation(false);
    expect(truck.model.visible).toBe(true);
    expect(truck.interiorModel.visible).toBe(false);

    expect(truck.wheels.wheels).toHaveLength(6);
    for (const [index, { node }] of truck.wheels.wheels.entries()) {
      const expected = wheelOrigins.get(node.name).clone().multiplyScalar(truck.wheels.scale);
      expect(node.getWorldPosition(new Vector3()).distanceTo(expected)).toBeLessThan(1e-6);
      const { x, y, z } = truck.physics.layout[index];
      expect(new Vector3(x, y - truck.physics.restLength, z).distanceTo(expected)).toBeLessThan(1e-6);
    }
    const wheel = truck.wheels.wheels[0].node;
    const axle = wheel.getWorldPosition(new Vector3());
    const tire = wheel.getObjectByName('WHEEL_FL_MESH');
    const fullTurn = 2 * Math.PI;
    truck.physics.prevSpin[0] = fullTurn - 0.1;
    truck.physics.spin[0] = fullTurn + 0.1;
    truck.physics.wheelSteer[0] = 0.3;
    truck.wheels.update(truck.physics, 0.5);
    expect(wheel.rotation.x).toBeCloseTo(fullTurn, 6);
    expect(wheel.rotation.y).toBeCloseTo(0.15, 6);
    expect(tire.getWorldPosition(new Vector3()).distanceTo(axle)).toBeLessThan(1e-6);
    truck.physics.suspension[0] += 0.1;
    truck.wheels.update(truck.physics, 0.5);
    expect(tire.getWorldPosition(new Vector3()).y).toBeCloseTo(axle.y - 0.05, 6);

    const { x, z } = truck.physics.spawn;
    const groundY = terrainHeight(x, z);
    const ground = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(100, 0.5, 100).setTranslation(x, groundY - 0.5, z),
    );
    for (let frame = 0; frame < 180; frame += 1) truck.physics.step(FIXED_DT, { gear: 'P' });
    const yokeAxis = new Vector3(0, 0, 1);
    const expectYokeAngle = (angle, alpha = 1) => {
      truck.sync(alpha);
      const { node, position, neutral } = cabinYoke;
      const expected = neutral.clone().multiply(new Quaternion().setFromAxisAngle(yokeAxis, angle));
      expect(node.quaternion.angleTo(expected)).toBeLessThan(1e-6);
      expect(node.position).toEqual(position);
    };
    expectYokeAngle(0);
    for (const [input, sign] of [['right', -1], ['left', 1]]) {
      for (let frame = 0; frame < 180; frame += 1) {
        truck.physics.step(FIXED_DT, { gear: 'P', [input]: true });
      }
      expectYokeAngle(sign * Math.PI / 6);
    }
    for (let frame = 0; frame < 120; frame += 1) truck.physics.step(FIXED_DT, { gear: 'P' });
    expectYokeAngle(0);
    truck.physics.prevSteer = 0;
    truck.physics.steer = -2 * MAX_STEER_ANGLE;
    expectYokeAngle(-Math.PI / 12, 0.25);
    expectYokeAngle(-Math.PI / 6);
    truck.physics.steer = 2 * MAX_STEER_ANGLE;
    expectYokeAngle(Math.PI / 6);
    truck.physics.halt();
    expectYokeAngle(0, 0.5);
    truck.sync(1);
    truck.object.updateMatrixWorld(true);
    const aboveCab = truck.object.localToWorld(new Vector3(0, 6, truck.driverDoorTarget.z));
    const down = new Vector3(0, -1, 0).applyQuaternion(truck.object.quaternion);
    const [roof] = new Raycaster(aboveCab, down).intersectObject(hull, true);
    expect(roof.point.y - groundY).toBeCloseTo(2.5, 2);
    expect(truck.model.scale.y).toBe(truck.model.scale.x);
    expect(truck.model.scale.z).toBe(truck.model.scale.x);
    for (const [index, { node }] of truck.wheels.wheels.entries()) {
      expect(truck.physics.vehicle.wheelIsInContact(index)).toBe(true);
      const bottom = new Box3().setFromObject(node, true).min.y;
      expect(Math.abs(bottom - groundY), node.name).toBeLessThan(0.02);
    }

    const runner = new Player(physics);
    const sprint = { down: (code) => code === codeFor('footForward') };
    const parkedAt = truck.object.position.clone();
    const height = groundY + runner.halfHeight + runner.radius + 0.1;
    expect(truck.physics.body.mass()).toBeCloseTo(5200, 0);
    const shell = hull.geometry.boundingBox;
    for (const [axis, sign, edge] of [['x', 1, shell.max.x], ['z', -1, shell.min.z]]) {
      const skin = edge * truck.model.scale.x;
      const localStart = new Vector3();
      localStart[axis] = skin + sign * 3;
      const start = truck.object.localToWorld(localStart);
      runner.spawnAt({
        x: start.x, y: height, z: start.z,
        yaw: Math.atan2(parkedAt.x - start.x, parkedAt.z - start.z),
      });
      runner.running = true;
      for (let frame = 0; frame < 180; frame += 1) {
        runner.step(FIXED_DT, sprint);
        truck.physics.step(FIXED_DT, { gear: 'P' });
      }
      truck.sync(1);
      const runnerLocal = truck.object.worldToLocal(runner.eye(new Vector3()));
      const clearance = sign * (runnerLocal[axis] - skin);
      expect(clearance).toBeLessThan(1);
      expect(clearance).toBeGreaterThan(runner.radius * 0.8);
      expect(truck.object.position.distanceTo(parkedAt)).toBeLessThan(0.01);
      runner.standDown();
    }
    // Even an overlapping character must not apply contact forces to the chassis.
    const overlap = truck.object.localToWorld(new Vector3(0.5, 0, 0));
    runner.spawnAt({ x: overlap.x, y: height, z: overlap.z });
    for (let frame = 0; frame < 60; frame += 1) truck.physics.step(FIXED_DT, { gear: 'P' });
    truck.sync(1);
    expect(truck.object.position.distanceTo(parkedAt)).toBeLessThan(0.01);
    runner.standDown();

    // Test the actual hangar shell and open doorway with the full-sized truck.
    const loadModel = vi.mocked(loadGlb).getMockImplementation();
    vi.mocked(loadGlb).mockImplementation((url) => url.endsWith('/hanger1.glb')
      ? loadModel(url)
      : Promise.resolve({ scene: new Group().add(new Mesh(new BoxGeometry(4, 2, 0.2))) }));
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    let fort;
    try {
      fort = buildFortSableBlockout(physics);
      await loadFortSableModels(fort);
    } finally {
      vi.mocked(loadGlb).mockImplementation(loadModel);
      vi.unstubAllGlobals();
    }
    const expectWheelsOnFloor = () => {
      for (let frame = 0; frame < 180; frame += 1) truck.physics.step(FIXED_DT, { gear: 'P' });
      truck.sync(1);
      truck.object.updateMatrixWorld(true);
      for (const [index, { node }] of truck.wheels.wheels.entries()) {
        expect(truck.physics.vehicle.wheelIsInContact(index)).toBe(true);
        expect(Math.abs(new Box3().setFromObject(node, true).min.y - groundY), node.name).toBeLessThan(0.02);
      }
    };
    truck.physics.reset();
    expectWheelsOnFloor();
    // A saved pose on the former slab must settle to the same floor.
    const { y } = truck.physics.body.translation();
    truck.physics.place({ x, y: y + 0.45371, z }, truck.physics.body.rotation());
    expectWheelsOnFloor();
    expect(setHangarDoors(fort, 'hangar', 'open')).toBe(true);
    updateHangarDoors(fort, HANGAR_DOOR_DURATION);
    const drive = { gear: 'D', throttle: 0.65 };
    for (let frame = 0; frame < 360 && truck.physics.body.translation().x < HANGAR_FRONT.x + 5; frame += 1) {
      truck.physics.step(FIXED_DT, drive);
    }
    const end = truck.physics.body.translation();
    expect(end.x).toBeGreaterThanOrEqual(HANGAR_FRONT.x + 5);
    expect(truck.physics.flipped).toBe(false);
    expect(truck.physics.spin[0]).toBeGreaterThan(truck.physics.prevSpin[0]);
    truck.sync(0.5);
    expect(wheel.rotation.x).toBeCloseTo((truck.physics.prevSpin[0] + truck.physics.spin[0]) / 2, 6);

    truck.engineOn = true;
    truck.setGear('D');
    expect(truck.setGear('P')).toBe(false);
    for (let frame = 0; frame < 240 && !truck.isStationary(); frame += 1) {
      truck.physics.step(FIXED_DT, { gear: truck.gear, engine: truck.engineOn, brake: true });
    }
    expect(truck.setGear('P')).toBe(true);
    expect(truck.engineOn).toBe(true);

    truck.physics.placeOnGround(HANGAR_FRONT.x + 5, z, Math.PI / 2);
    const reverse = { gear: 'R', reverse: true };
    for (let frame = 0; frame < 600 && truck.physics.body.translation().x > x; frame += 1) {
      truck.physics.step(FIXED_DT, reverse);
    }
    expect(truck.physics.body.translation().x).toBeLessThanOrEqual(x);
    truck.physics.halt();
    expectWheelsOnFloor();
    truck.physics.reset();
    expect(truck.physics.prevSpin).toEqual(truck.physics.spin);

    const doorPanel = truck.model.getObjectByName('DOOR_L');
    const door = truck.model.getObjectByName('WHOLE_LEFT_DOOR');
    const sideWindow = truck.model.getObjectByName('WINDOW_L');
    expect(doorPanel.parent).toBe(door);
    expect(sideWindow.parent).toBe(door);
    expect(door.userData.doorPivot.name).toBe('DOOR_L_HINGE');
    const centerOf = (part) => {
      part.updateWorldMatrix(true, false);
      return new Box3().setFromObject(part).getCenter(new Vector3());
    };
    const fixedParts = [...tailLenses, ...brakeLenses, hull, rightLens];
    truck.object.rotation.set(0, 0, 0);
    const originalPosition = truck.object.position.clone();

    // Measure the swing with the truck aligned, then test exit at another heading.
    const closedDoorX = centerOf(door).x;
    const closedWindowX = centerOf(sideWindow).x;
    const closedPositions = fixedParts.map(centerOf);
    const hinge = door.userData.doorPivot;
    const closedAngle = hinge.rotation.y;
    const hingeLocation = hinge.getWorldPosition(new Vector3());
    const rig = new Camera(new EventTarget());
    rig.follow(truck, 1 / 60, true);
    rig.onWheel({ deltaY: -10_000, deltaMode: 0, preventDefault() {} });
    rig.pitch = 0;
    rig.follow(truck, 1 / 60, true);
    const zoomedEye = truck.object.worldToLocal(rig.camera.position.clone());
    expect(zoomedEye.z).toBeLessThan(truck.exteriorBounds.min.z - rig.camera.near);

    const player = new Player(physics);
    player.spawn(truck);
    truck.syncExteriorInterior(true);
    expect(doorwayInterior.visible).toBe(false);
    const eyeHeight = player.eye(new Vector3()).y;
    rig.frameExitDoor(truck, 1, eyeHeight);
    expect(rig.camera.position.y).toBeCloseTo(eyeHeight, 6);
    const rayDirection = rig.look.clone().sub(rig.camera.position).normalize();
    const [closedPanel] = new Raycaster(rig.camera.position, rayDirection, 0, 2).intersectObject(doorPanel, false);
    expect(closedPanel?.distance * Math.hypot(rayDirection.x, rayDirection.z)).toBeCloseTo(1, 5);
    expect(truck.tryLeave()).toBe(true);
    expect(doorsAnimating(truck.model)).toBe(false);
    truck.openDriverDoor();
    truck.syncExteriorInterior(false);
    expect(doorwayInterior.visible).toBe(false);
    truck.syncExteriorInterior(true);
    expect(doorwayInterior.visible).toBe(true);
    expect(truck.interiorModel.visible).toBe(false);
    truck.setCockpitPresentation(true);
    expect(doorwayInterior.visible).toBe(false);
    expect(truck.interiorModel.visible).toBe(true);
    truck.setCockpitPresentation(false);
    expect(doorsAnimating(truck.model)).toBe(true);
    expect(hinge.rotation.y).toBe(closedAngle);
    updateDoors(truck.model, 0.2);
    const earlyAngle = hinge.rotation.y - closedAngle;
    expect(earlyAngle).toBeLessThan(0);
    expect(earlyAngle).toBeGreaterThan(-Math.PI / 8);
    expect(doorsAnimating(truck.model)).toBe(true);
    updateDoors(truck.model, 0.2);
    expect(hinge.rotation.y - closedAngle).toBeCloseTo(-Math.PI / 4);
    expect(hinge.getWorldPosition(new Vector3()).distanceTo(hingeLocation)).toBeLessThan(1e-6);
    updateDoors(truck.model, 0.4);
    expect(doorsAnimating(truck.model)).toBe(false);
    expect(hinge.rotation.y - closedAngle).toBeCloseTo(-Math.PI / 2);
    expect(truck.model.userData.doors).toEqual([
      { id: 'DOOR_L', state: DoorState.Open },
      { id: 'DOOR_R', state: DoorState.LockedClosed },
    ]);
    expect(centerOf(door).x).toBeGreaterThan(closedDoorX + 0.1);
    expect(centerOf(sideWindow).x).toBeGreaterThan(closedWindowX + 0.1);
    expect(fixedParts.map(centerOf)).toEqual(closedPositions);

    truck.object.rotation.y = Math.PI / 2;
    player.spawn(truck);
    const exitLocal = truck.object.worldToLocal(player.place.clone());
    expect(exitLocal.x).toBeGreaterThan(truck.exitSide.x + player.radius);
    expect(exitLocal.z).toBeCloseTo(truck.exitSide.z, 6);
    const look = new Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    const toTruck = originalPosition.sub(player.place);
    toTruck.y = 0;
    expect(look.dot(toTruck.normalize())).toBeCloseTo(1, 6);
    expect(rig.isCameraSolid(player.collider, truck.physics.body, RAPIER)).toBe(false);
    expect(rig.isCameraSolid(ground, truck.physics.body, RAPIER)).toBe(true);
    const input = { setProfile: vi.fn() };
    const noop = () => {};
    const sequence = new LeaveSequence({
      player, truck, cameraRig: rig, input,
      hud: { setDisplayMode: noop, setCockpitAvailable: noop, flash: noop },
      setDisplayMode: (mode) => rig.setDisplayMode(mode),
      isPlaying: () => true,
      snapCamera: noop, rememberFootPose: noop, clearFootPose: noop,
      hideEnterPrompt: noop, hideAllWorldPrompts: noop, refreshMapHideList: noop,
    });
    const frame = (dt) => {
      updateDoors(truck.model, dt);
      sequence.update(dt);
      truck.syncExteriorInterior(player.active && rig.displayMode === 'exterior');
    };

    // Returning after an exit uses the door already open, then swings it shut.
    sequence.beginDrive();
    frame(0.01);
    expect(sequence.seq.phase).toBe('board-hold');
    expect(doorwayInterior.visible).toBe(true);
    expect(hinge.rotation.y - closedAngle).toBeCloseTo(-Math.PI / 2);
    frame(BOARD_OPEN_HOLD);
    frame(0.4);
    expect(sequence.seq.phase).toBe('board-close');
    expect(hinge.rotation.y - closedAngle).toBeCloseTo(-Math.PI / 4);
    expect(player.active).toBe(true);
    expect(doorwayInterior.visible).toBe(true);
    expect(input.setProfile).not.toHaveBeenCalled();
    frame(0.41);
    expect(sequence.active).toBe(false);
    expect(player.active).toBe(false);
    expect(doorwayInterior.visible).toBe(false);
    expect(input.setProfile).toHaveBeenLastCalledWith('vehicle');

    // Entering with the door shut shows both motions and leaves the other side closed.
    player.spawn(truck);
    sequence.beginDrive();
    frame(0.4);
    expect(sequence.seq.phase).toBe('board-open');
    expect(hinge.rotation.y - closedAngle).toBeCloseTo(-Math.PI / 4);
    expect(truck.model.userData.doors.find(({ id }) => id === 'DOOR_R').state).toBe(DoorState.LockedClosed);
    frame(0.41);
    expect(sequence.seq.phase).toBe('board-hold');
    frame(BOARD_OPEN_HOLD);
    frame(0.81);
    expect(sequence.active).toBe(false);
    expect(truck.model.userData.doors.every(({ state }) => state === DoorState.LockedClosed)).toBe(true);
    truck.object.rotation.y = 0;
    expect(centerOf(door).x).toBeCloseTo(closedDoorX, 6);
    expect(centerOf(sideWindow).x).toBeCloseTo(closedWindowX, 6);

    // Board at the real spawn and continue into the exterior chase without a camera cut.
    truck.physics.reset();
    expectWheelsOnFloor();
    player.spawn(truck);
    sequence.beginDrive();
    const dt = 1 / 60;
    frame(dt);
    const priorEye = new Vector3();
    const priorRotation = new Quaternion();
    for (let i = 0; i < 180; i += 1) {
      priorEye.copy(rig.camera.position);
      priorRotation.copy(rig.camera.quaternion);
      truck.physics.step(FIXED_DT, { gear: 'P' });
      truck.sync(1);
      if (sequence.active) frame(dt);
      else rig.follow(truck, dt);
      expect(priorEye.distanceTo(rig.camera.position), `camera position at frame ${i}`).toBeLessThan(0.45);
      expect(priorRotation.angleTo(rig.camera.quaternion), `camera angle at frame ${i}`).toBeLessThan(0.2);
    }
    expect(sequence.active).toBe(false);
    expect(player.active).toBe(false);
    expect(rig.review).toBe('follow');
    expect(priorEye.distanceTo(rig.camera.position)).toBeLessThan(0.025);
    rig.dispose();

    // The full-length flat chassis used to catch on this slope and lift the driven wheels.
    const terrain = new Terrain(physics, terrainBounds());
    try {
      for (const yaw of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75].map((turn) => turn * Math.PI)) {
        const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
        for (const gear of ['D', 'R']) {
          truck.physics.place({ x: 149.7, y: 3.2, z: 185.2 }, rotation);
          for (let frame = 0; frame < 80; frame += 1) truck.physics.step(FIXED_DT, { gear: 'P' });
          const start = truck.physics.body.translation();
          for (let frame = 0; frame < 180; frame += 1) {
            truck.physics.step(FIXED_DT, { gear, throttle: gear === 'D' ? 1 : 0, reverse: gear === 'R' });
          }
          const end = truck.physics.body.translation();
          const travel = (end.x - start.x) * Math.sin(yaw) + (end.z - start.z) * Math.cos(yaw);
          expect(travel * (gear === 'D' ? 1 : -1), `${gear} at heading ${yaw}`).toBeGreaterThan(2);
        }
      }
    } finally {
      terrain.mesh.geometry.dispose();
      terrain.mesh.material.dispose();
    }
  } finally {
    physics.dispose();
  }
}, 20000);
