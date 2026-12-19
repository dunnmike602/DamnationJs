import { readFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it, vi } from 'vitest';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { loadGlb } from '../../core/glbCache.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { Truck, truckModelUrls } from '../Truck.js';
import { WHEEL_NAMES } from '../Wheels.js';

vi.mock('../../core/glbCache.js', () => ({ loadGlb: vi.fn() }));

it('loads BaseModel as the driveable exterior and keeps the separate cabin and equipment', async () => {
  const [baseUrl, , cabinUrl] = truckModelUrls();
  expect(baseUrl).toMatch(/\/Hellhound\/BaseModel\.glb$/);
  const scenes = new Map();
  const exteriorWindows = new Map();
  const wheelOrigins = new Map();
  let originalHullMaterial;
  let originalRightLens;
  let originalRightBrakeLens;
  vi.mocked(loadGlb).mockImplementation(async (url) => {
    const file = url.slice(url.lastIndexOf('/') + 1);
    const bytes = await readFile(new URL(`../../../public/models/truck/Hellhound/${file}`, import.meta.url));
    // Keep the real meshes and metadata without using the browser's image decoder.
    const loader = new GLTFLoader().register(() => ({
      name: 'node-test-texture',
      async loadTexture() { return new Texture(); },
    }));
    const result = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
    scenes.set(url, result.scene);
    if (url === baseUrl) {
      originalHullMaterial = result.scene.getObjectByName('BRAKE_LIGHT_R').material;
      originalRightLens = result.scene.getObjectByName('LIGHT_FR_1');
      originalRightBrakeLens = result.scene.getObjectByName('BRAKE_LIGHT_2');
      result.scene.traverse((node) => {
        if (node.isMesh && /^WINDOW_/i.test(node.name)) exteriorWindows.set(node, node.material);
        if (WHEEL_NAMES.includes(node.name)) wheelOrigins.set(node.name, node.getWorldPosition(new Vector3()));
      });
    }
    return result;
  });

  await RAPIER.init();
  const physics = new PhysicsWorld(RAPIER);
  try {
    const truck = new Truck(physics);
    await truck.load();

    expect(truck.model).toBe(scenes.get(baseUrl));
    const hull = truck.model.getObjectByName('HULL');
    const hullMaterial = hull.material;
    expect(new Box3().setFromObject(hull).getSize(new Vector3()).z).toBeCloseTo(5, 6);
    expect(hullMaterial).toBe(originalHullMaterial);
    expect(hullMaterial).toMatchObject({ transparent: false, opacity: 1, depthWrite: true });
    expect(exteriorWindows.size).toBeGreaterThan(0);
    for (const [window, material] of exteriorWindows) {
      expect(window.material).toBe(material);
      expect(window.material).toMatchObject({ transparent: false, opacity: 1, depthWrite: true });
    }

    expect(truck.gun.pivot).toBe(truck.model.getObjectByName('GUN_YAW'));
    expect(truck.searchlight.spot).toBeTruthy();
    expect(truck.spots).toHaveLength(4);
    expect(truck.rearPoints).toHaveLength(2);
    const rightLens = truck.model.getObjectByName('LIGHT_FR_1');
    const leftLens = truck.model.getObjectByName('LIGHT_FL_1');
    const trim = truck.model.getObjectByName('LIGHT_FR_1_TRIM');
    expect(rightLens).toBe(originalRightLens);
    expect(new Box3().setFromObject(rightLens).min.z).toBeGreaterThan(2);
    expect(new Box3().setFromObject(trim).max.z).toBeLessThan(0);
    expect(rightLens.material.map).toBe(originalHullMaterial.map);
    expect(rightLens.material.emissiveIntensity).toBe(0);
    expect(truck.object.getObjectByName('LIGHT_FR_1_BEAM').position.z).toBeCloseTo(
      truck.object.getObjectByName('LIGHT_FL_1_BEAM').position.z, 1,
    );
    truck.setHeadlights(true);
    expect(truck.spots.every(({ visible }) => visible)).toBe(true);
    expect(rightLens.material.emissiveIntensity).toBe(14);
    expect(leftLens.material.emissiveIntensity).toBe(14);
    expect(trim.material).toBe(hullMaterial);
    expect(hullMaterial.emissiveIntensity).not.toBe(14);
    truck.setHeadlights(false);
    expect(rightLens.material.emissiveIntensity).toBe(0);

    const tailLenses = ['TAIL_LIGHT_R', 'TAIL_LIGHT_L'].map((name) => truck.model.getObjectByName(name));
    const brakeLenses = ['BRAKE_LIGHT_R', 'BRAKE_LIGHT_L'].map((name) => truck.model.getObjectByName(name));
    expect(brakeLenses[0]).toBe(originalRightBrakeLens);
    for (const lens of [...tailLenses, ...brakeLenses]) {
      expect(lens.material.map).toBe(hullMaterial.map);
      expect(lens.material.emissiveIntensity).toBe(0);
    }
    for (const lens of tailLenses) {
      const center = new Box3().setFromObject(lens).getCenter(new Vector3());
      const glow = truck.object.getObjectByName(`${lens.name}_GLOW`);
      const point = truck.object.getObjectByName(`${lens.name}_POINT`);
      expect(glow.position.x).toBe(center.x);
      expect(glow.position.y).toBe(center.y);
      expect(glow.position.z).toBeCloseTo(center.z - 0.08, 6);
      expect(point.position.x).toBe(center.x);
      expect(point.position.y).toBe(center.y);
    }
    truck.setBrakeLights(true);
    expect(brakeLenses.every(({ material }) => material.emissiveIntensity > 0
      && material.emissive.getHex() === 0xff1515)).toBe(true);
    expect(tailLenses.every(({ material }) => material.emissiveIntensity === 0)).toBe(true);
    truck.setHeadlights(true);
    truck.setBrakeLights(false);
    expect(brakeLenses.every(({ material }) => material.emissiveIntensity === 0)).toBe(true);
    expect(tailLenses.every(({ material }) => material.emissiveIntensity > 0)).toBe(true);
    expect(truck.rearGlows.every(({ visible }) => visible)).toBe(true);
    expect(hullMaterial.emissive.getHex()).toBe(0x000000);
    truck.setHeadlights(false);
    expect(truck.rearGlows.every(({ visible }) => !visible)).toBe(true);

    expect(truck.interiorModel).toBe(scenes.get(cabinUrl));
    expect(truck.cabinView.seats.size).toBe(2);
    expect(truck.interiorModel.getObjectByName('WINDOW_FL').material)
      .toMatchObject({ transparent: true, opacity: 0.18, depthWrite: false });
    truck.setCockpitPresentation(true);
    expect(truck.model.visible).toBe(false);
    expect(truck.interiorModel.visible).toBe(true);
    truck.setCockpitPresentation(false);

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
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.5, 100).setTranslation(x, groundY - 0.5, z));
    for (let frame = 0; frame < 180; frame += 1) truck.physics.step(FIXED_DT, { gear: 'P' });
    truck.sync(1);
    truck.object.updateMatrixWorld(true);
    for (const [index, { node }] of truck.wheels.wheels.entries()) {
      expect(truck.physics.vehicle.wheelIsInContact(index)).toBe(true);
      const bottom = new Box3().setFromObject(node, true).min.y;
      expect(Math.abs(bottom - groundY), node.name).toBeLessThan(0.02);
    }

    for (let frame = 0; frame < 240; frame += 1) truck.physics.step(FIXED_DT, { gear: 'D', throttle: 0.65 });
    const end = truck.physics.body.translation();
    expect(Math.hypot(end.x - x, end.z - z)).toBeGreaterThan(10);
    expect(truck.physics.flipped).toBe(false);
    expect(truck.physics.spin[0]).toBeGreaterThan(truck.physics.prevSpin[0]);
    truck.sync(0.5);
    expect(wheel.rotation.x).toBeCloseTo((truck.physics.prevSpin[0] + truck.physics.spin[0]) / 2, 6);
    truck.physics.reset();
    expect(truck.physics.prevSpin).toEqual(truck.physics.spin);
  } finally {
    physics.dispose();
  }
});
