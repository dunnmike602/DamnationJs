import { readFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { AdditiveBlending, Box3, BoxGeometry, Group, Mesh, PerspectiveCamera, Raycaster, Texture, Triangle, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it, vi } from 'vitest';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { loadGlb } from '../../core/glbCache.js';
import { FIXED_DT, PhysicsWorld } from '../../core/PhysicsWorld.js';
import { WorldProbe, truckIsInWorkbenchGarage } from '../../core/WorldProbe.js';
import { initializeSableTerrain } from '../../environment/sableTerrainData.js';
import { Terrain } from '../../environment/Terrain.js';
import { Player } from '../../player/Player.js';
import { terrainBounds } from '../fortSable.js';
import { buildFortSableBlockout, loadFortSableModels } from '../fortSableBlockout.js';
import { BASE_OFFSET, COMPOUND, HANGARS, HANGAR_FRONT, LAYOUT_SCALE, PLACEMENTS, hangarBayAt } from '../fortSableLayout.js';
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
  for (const file of ['hanger1.glb', 'switch1.glb', 'pumps1.glb', 'tyre1.glb', 'bench1.glb', 'gen1.glb', 'cutter1.glb']) {
    const folder = file === 'tyre1.glb' || file === 'bench1.glb' || file === 'gen1.glb' || file === 'cutter1.glb' ? 'equipment' : 'FortSable';
    const bytes = await readFile(new URL(`../../../public/models/${folder}/${file}`, import.meta.url));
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

it('places the firing-range switch on the copied Design Mode transform', () =>
  withFort((fort, physics) => {
    physics.step();
    const pedestal = fort.getObjectByName('range-switch');
    const p = pedestal.getWorldPosition(new Vector3());
    expect(p.x).toBeCloseTo(7.156230788701467 + BASE_OFFSET.x, 6);
    expect(p.y).toBeCloseTo(4.896713321975352, 6);
    expect(p.z).toBeCloseTo(-29.141892644990964 + BASE_OFFSET.z, 6);
    expect(pedestal.scale.x).toBeCloseTo(0.43043233818238275, 6);
    expect(pedestal.scale.y).toBeCloseTo(0.4267087632853471, 6);
    expect(pedestal.scale.z).toBeCloseTo(0.5421337244702037, 6);
    expect(pedestal.quaternion.x).toBeCloseTo(-0.00038157181717019136, 6);
    expect(pedestal.quaternion.y).toBeCloseTo(0.7224673298566187, 6);
    expect(pedestal.quaternion.z).toBeCloseTo(0.00039871455327910503, 6);
    expect(pedestal.quaternion.w).toBeCloseTo(0.6914048399595575, 6);
    expect(pedestal.castShadow).toBe(false);
    expect(pedestal.receiveShadow).toBe(false);
    expect(pedestal.parent.name).toBe('fort-sable-blockout');
    expect(pedestal.userData.rangeSwitch).toBe(true);

    const bounds = new Box3().setFromObject(pedestal);
    expect(bounds.min.x).toBeCloseTo(6.945074384741003 + BASE_OFFSET.x, 5);
    expect(bounds.min.y).toBeCloseTo(4.897646116622162, 5);
    expect(bounds.min.z).toBeCloseTo(-29.34901967800052 + BASE_OFFSET.z, 5);
    expect(bounds.max.x).toBeCloseTo(7.36237499357097 + BASE_OFFSET.x, 5);
    expect(bounds.max.y).toBeCloseTo(5.708250346919611, 5);
    expect(bounds.max.z).toBeCloseTo(-28.934406147244506 + BASE_OFFSET.z, 5);

    const body = pedestal.getObjectByName('model004');
    expect(body.material.type).toBe('MeshStandardMaterial');
    expect(body.material.name).toBe('model');
    expect(body.material.color.getHexString()).toBe('000000');
    expect(body.material.emissive.getHexString()).toBe('ffffff');
    expect(body.material.emissiveIntensity).toBe(1);
    expect(body.material.roughness).toBe(1);
    expect(body.material.metalness).toBe(0);
    expect(body.material.side).toBe(2);
    expect(body.material.emissiveMap).toBeTruthy();
    expect(body.castShadow).toBe(false);
    expect(body.receiveShadow).toBe(false);
    pedestal.getObjectByName('BUTTON_1').traverse((part) => {
      if (!part.isMesh) return;
      expect(part.material.type).toBe('MeshBasicMaterial');
      expect(part.material.color.getHexString()).toBe('ff1a1a');
    });
    pedestal.getObjectByName('BUTTON_2').traverse((part) => {
      if (!part.isMesh) return;
      expect(part.material.type).toBe('MeshBasicMaterial');
      expect(part.material.color.getHexString()).toBe('1a6bff');
    });
    expect(pedestal.getObjectByName('BUTTON_1').userData.rangeButton).toBe('reset');
    expect(pedestal.getObjectByName('BUTTON_2').userData.rangeButton).toBe('start');

    // Match the switch collider by its bounds centre. The west range wall overlaps this pose.
    let switchCollider = null;
    physics.world.forEachCollider((collider) => {
      const at = collider.translation();
      if (
        Math.abs(at.x - (7.153724689155986 + BASE_OFFSET.x)) < 1e-4
        && Math.abs(at.y - 5.302948231770886) < 1e-4
        && Math.abs(at.z - (-29.141712912622513 + BASE_OFFSET.z)) < 1e-4
      ) switchCollider = collider;
    });
    expect(switchCollider).toBeTruthy();
    const half = switchCollider.halfExtents();
    expect(half.x * 2).toBeCloseTo(0.4173006088299678, 5);
    expect(half.y * 2).toBeCloseTo(0.8106042302974492, 5);
    expect(half.z * 2).toBeCloseTo(0.41461353075601437, 5);
  }));

it('repeats the first hangar’s switch positions, wall clearance and button bindings at each bay', () =>
  withFort((fort, physics) => {
    physics.step();
    const suffixes = ['-switch', '-switch-b'];
    for (const { id, z } of HANGARS) {
      const zShift = (z - HANGARS[0].z) * LAYOUT_SCALE;
      for (const suffix of suffixes) {
        const pedestal = fort.getObjectByName(`${id}${suffix}`);
        const p = pedestal.getWorldPosition(new Vector3());
        const record = PLACEMENTS.find((entry) => entry.id === `${id}${suffix}`);
        const placed = suffix === '-switch'
          ? {
            origin: [-59.84659092100633, 5.689777304238349, 2.0888310589371817],
            quaternion: [0, 0.7071067811865475, 0, 0.7071067811865476],
            min: [-60.0483234983608, 5.690932763470503, 1.8901908497554647],
            max: [-59.64531924994161, 6.501096714029273, 2.2876102582345474],
          }
          : {
            origin: [-60.26454174462785, 5.36286264691225, 1.7489714009895612],
            quaternion: [0, -0.7071067811865476, 0, 0.7071067811865475],
            min: [-60.465813415692566, 5.364018106144404, 1.5501922016921956],
            max: [-60.06280916727338, 6.174182056703174, 1.9476116101712782],
          };
        expect(p.x).toBeCloseTo(placed.origin[0] + BASE_OFFSET.x, 6);
        expect(p.y).toBeCloseTo(placed.origin[1], 6);
        expect(p.z).toBeCloseTo(placed.origin[2] + zShift + BASE_OFFSET.z, 6);
        expect(pedestal.scale.x).toBeCloseTo(0.4304323381823827, 6);
        expect(pedestal.scale.y).toBeCloseTo(0.4267087632853471, 6);
        expect(pedestal.scale.z).toBeCloseTo(0.5421337244702037, 6);
        expect(pedestal.castShadow).toBe(false);
        expect(pedestal.receiveShadow).toBe(false);
        expect(pedestal.parent.name).toBe('fort-sable-blockout');
        expect(pedestal.quaternion.x).toBeCloseTo(placed.quaternion[0], 6);
        expect(pedestal.quaternion.y).toBeCloseTo(placed.quaternion[1], 6);
        expect(pedestal.quaternion.z).toBeCloseTo(placed.quaternion[2], 6);
        expect(pedestal.quaternion.w).toBeCloseTo(placed.quaternion[3], 6);
        const bounds = new Box3().setFromObject(pedestal, true);
        expect(bounds.min.x).toBeCloseTo(placed.min[0] + BASE_OFFSET.x, 5);
        expect(bounds.min.y).toBeCloseTo(placed.min[1], 5);
        expect(bounds.min.z).toBeCloseTo(placed.min[2] + zShift + BASE_OFFSET.z, 5);
        expect(bounds.max.x).toBeCloseTo(placed.max[0] + BASE_OFFSET.x, 5);
        expect(bounds.max.y).toBeCloseTo(placed.max[1], 5);
        expect(bounds.max.z).toBeCloseTo(placed.max[2] + zShift + BASE_OFFSET.z, 5);
        const body = pedestal.getObjectByName('model004');
        expect(body.material.type).toBe('MeshStandardMaterial');
        expect(body.material.name).toBe('model');
        expect(body.material.color.getHexString()).toBe('000000');
        expect(body.material.emissive.getHexString()).toBe('ffffff');
        expect(body.material.emissiveIntensity).toBe(1);
        expect(body.material.roughness).toBe(1);
        expect(body.material.metalness).toBe(0);
        expect(body.material.side).toBe(2);
        expect(body.material.emissiveMap).toBeTruthy();
        expect(body.castShadow).toBe(false);
        expect(body.receiveShadow).toBe(false);
        pedestal.getObjectByName('BUTTON_1').traverse((part) => {
          if (!part.isMesh) return;
          expect(part.material.type).toBe('MeshBasicMaterial');
          expect(part.material.color.getHexString()).toBe('ff1a1a');
        });
        pedestal.getObjectByName('BUTTON_2').traverse((part) => {
          if (!part.isMesh) return;
          expect(part.material.type).toBe('MeshBasicMaterial');
          expect(part.material.color.getHexString()).toBe('1a6bff');
        });
        expect(pedestal.getObjectByName('BUTTON_1').userData.hangarButton).toEqual({ id, next: 'closed' });
        expect(pedestal.getObjectByName('BUTTON_2').userData.hangarButton).toEqual({ id, next: 'open' });

        const rayY = placed.max[1] + 0.4;
        const hit = physics.world.castRay(
          new RAPIER.Ray({ x: p.x, y: rayY, z: p.z }, { x: 0, y: -1, z: 0 }),
          1, true,
        );
        expect(hit).not.toBeNull();
        const at = hit.collider.translation();
        expect(rayY - hit.timeOfImpact).toBeCloseTo(placed.max[1], 2);
        expect(at.x).toBeCloseTo(record.position.x, 5);
        expect(at.y).toBeCloseTo(record.position.y, 5);
        expect(at.z).toBeCloseTo(record.position.z, 4);
      }
    }
  }));

it('puts five tyres in piles of three and two on the left side of hangar 1', () =>
  withFort((fort, physics) => {
    physics.step();
    const bayBounds = new Box3().setFromObject(fort.getObjectByName('hangar'), true);
    const tyres = Array.from({ length: 5 }, (_, index) => fort.getObjectByName(`hangar-tyre-${index + 1}`));
    for (const tyre of tyres) {
      expect(tyre).toBeDefined();
      for (const axis of tyre.scale.toArray()) expect(axis).toBeCloseTo(3.5840358409223514, 10);
      expect(tyre.rotation.x).toBeCloseTo(0, 10);
      expect(tyre.rotation.y).toBeCloseTo(0, 10);
      expect(tyre.rotation.z).toBeCloseTo(Math.PI / 2, 6);
    }
    const boxes = tyres.map((tyre) => new Box3().setFromObject(tyre, true));
    for (const bounds of boxes) {
      const size = bounds.getSize(new Vector3());
      expect(size.x).toBeCloseTo(1.838872543757928, 3);
      expect(size.y).toBeCloseTo(0.4519029463404891, 3);
      expect(size.z).toBeCloseTo(1.168077596530602, 3);
    }
    const piles = [boxes.slice(0, 3), boxes.slice(3, 5)];
    expect(bayBounds.max.x - piles[0][0].max.x).toBeCloseTo(2, 3);
    for (const pile of piles) {
      const bottom = pile[0];
      const center = bottom.getCenter(new Vector3());
      expect(bottom.min.y).toBeCloseTo(COMPOUND.elevation, 3);
      expect(center.z).toBeGreaterThan(bayBounds.getCenter(new Vector3()).z);
      expect(bottom.max.z).toBeLessThan(4.583 + BASE_OFFSET.z);
      for (let index = 1; index < pile.length; index += 1) {
        expect(pile[index].min.y).toBeCloseTo(pile[index - 1].max.y, 4);
        expect(pile[index].getCenter(new Vector3()).x).toBeCloseTo(center.x, 4);
        expect(pile[index].getCenter(new Vector3()).z).toBeCloseTo(center.z, 4);
      }
      const top = pile.at(-1);
      const hit = physics.world.castRay(
        new RAPIER.Ray({ x: center.x, y: top.max.y + 1, z: center.z }, { x: 0, y: -1, z: 0 }),
        top.max.y + 1,
        true,
      );
      expect(hit).not.toBeNull();
      expect(top.max.y + 1 - hit.timeOfImpact).toBeCloseTo(top.max.y, 2);
    }
    expect(piles[0][0].min.x - piles[1][0].max.x).toBeCloseTo(0.3, 3);
    for (const id of ['hangar-02', 'hangar-03']) {
      expect(fort.getObjectByName(`${id}-tyre-1`)).toBeUndefined();
    }

    const switchBounds = new Box3().setFromObject(fort.getObjectByName('hangar-switch-b'), true);
    for (const bounds of boxes) expect(bounds.intersectsBox(switchBounds)).toBe(false);
    const pumps = new Box3().setFromObject(fort.getObjectByName('hangar-pumps'), true);
    for (const bounds of boxes) expect(bounds.intersectsBox(pumps)).toBe(false);
  }));

it('makes the tyres movable and pickable, and moves a tyre when the player walks into it', () =>
  withFort(async (fort, physics) => {
    await initializeSableTerrain();
    const terrain = new Terrain(physics, terrainBounds());
    const player = new Player(physics);
    try {
      const layout = PLACEMENTS.filter((record) => record.id.startsWith('hangar-tyre-'));
      expect(layout).toHaveLength(5);
      for (const record of layout) {
        expect(record.movable, record.id).toBe(true);
        expect(record.pickable, record.id).toBe(true);
      }
      for (const record of PLACEMENTS) {
        if (record.id.startsWith('hangar-tyre-')) continue;
        expect(record.pickable, record.id).not.toBe(true);
      }
      const tyre = fort.getObjectByName('hangar-tyre-4');
      let pickable = false;
      let movable = false;
      tyre.traverse((part) => {
        if (!part.isMesh) return;
        pickable ||= part.userData.pickable === true;
        movable ||= part.userData.movable === true;
      });
      expect(pickable).toBe(true);
      expect(movable).toBe(true);

      const settledBefore = [];
      physics.world.forEachRigidBody((body) => {
        const entry = materialRegistry.bodies.get(body.handle);
        if (entry?.tags?.has('pickable')) settledBefore.push({ handle: body.handle, ...body.translation() });
      });
      expect(settledBefore).toHaveLength(5);
      for (let frame = 0; frame < 300; frame += 1) physics.step();
      for (const initial of settledBefore) {
        const current = physics.world.getRigidBody(initial.handle).translation();
        expect(Math.hypot(current.x - initial.x, current.y - initial.y, current.z - initial.z), 'The tyre stack stays in place before contact').toBeLessThan(0.02);
      }
      const before = new Box3().setFromObject(tyre, true).getCenter(new Vector3());
      // Walk along the wall, toward the entrance, so that the wall does not stop the tyre.
      player.spawnAt({ x: before.x - 1.5, z: before.z, yaw: Math.PI / 2 });
      const move = { activeDevice: 'gamepad', moveX: 0, moveY: 1, down: () => false };
      for (let frame = 0; frame < 150; frame += 1) {
        player.step(FIXED_DT, move);
        physics.step();
        for (const item of fort.userData.movables) item.sync();
      }
      fort.updateMatrixWorld(true);
      const after = new Box3().setFromObject(tyre, true).getCenter(new Vector3());
      expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.15);
    } finally {
      terrain.mesh.geometry.dispose();
      terrain.mesh.material.dispose();
    }
  }));

it('gives each generator the size and transform copied from Design Mode', () =>
  withFort((fort, physics) => {
    physics.step();
    const scale = [2.2635396234878935, 3.041836702557628, 2.627199604842616];
    const size = [2.2049786933803652, 4.546399658205587, 4.987764667270227];
    for (const [id, x] of [
      ['generator', -4.498775439947847],
      ['generator-02', -8.998775439947847],
      ['generator-03', 0.001224560052153],
    ]) {
      const generator = fort.getObjectByName(id);
      expect(generator, id).toBeDefined();
      generator.updateWorldMatrix(true, true);
      const position = generator.getWorldPosition(new Vector3());
      expect(position.x, id).toBeCloseTo(x + BASE_OFFSET.x, 10);
      expect(position.y, id).toBeCloseTo(3.6700000000000004, 10);
      expect(position.z, id).toBeCloseTo(65.55119952137328 + BASE_OFFSET.z, 10);
      expect(generator.scale.x, id).toBeCloseTo(scale[0], 10);
      expect(generator.scale.y, id).toBeCloseTo(scale[1], 10);
      expect(generator.scale.z, id).toBeCloseTo(scale[2], 10);
      expect(generator.quaternion.angleTo(generator.quaternion.clone().identity()), id).toBeLessThan(1e-10);

      const bounds = new Box3().setFromObject(generator);
      const boundsSize = bounds.getSize(new Vector3());
      expect(boundsSize.x, id).toBeCloseTo(size[0], 6);
      expect(boundsSize.y, id).toBeCloseTo(size[1], 6);
      expect(boundsSize.z, id).toBeCloseTo(size[2], 6);
      expect(bounds.min.y, id).toBeCloseTo(3.6700000000000004, 6);
      expect(bounds.max.y, id).toBeCloseTo(8.216399658205587, 6);

      generator.traverse((part) => {
        if (!part.isMesh) return;
        expect(part.castShadow, id).toBe(false);
        expect(part.receiveShadow, id).toBe(false);
        expect(part.material.name, id).toBe('model');
      });

      const center = bounds.getCenter(new Vector3());
      const hit = physics.world.castRay(
        new RAPIER.Ray({ x: center.x, y: bounds.max.y + 1, z: center.z }, { x: 0, y: -1, z: 0 }),
        8,
        true,
      );
      expect(hit, id).not.toBeNull();
      expect(bounds.max.y + 1 - hit.timeOfImpact, id).toBeCloseTo(bounds.max.y, 4);
    }

    const copied = new Box3().setFromObject(fort.getObjectByName('generator-02'));
    expect(copied.min.x).toBeCloseTo(-10.101901529662204 + BASE_OFFSET.x, 6);
    expect(copied.min.z).toBeCloseTo(63.05659325691596 + BASE_OFFSET.z, 6);
    expect(copied.max.x).toBeCloseTo(-7.896922836281838 + BASE_OFFSET.x, 6);
    expect(copied.max.z).toBeCloseTo(68.04435792418619 + BASE_OFFSET.z, 6);
    expect(PLACEMENTS.filter((record) => record.model === 'models/equipment/gen1.glb')).toHaveLength(3);
  }));

it('places the workbench in hangar 1 with the transform copied from Design Mode', () =>
  withFort((fort, physics) => {
    physics.step();
    const bench = fort.getObjectByName('hangar-workbench');
    expect(bench).toBeDefined();
    bench.updateWorldMatrix(true, true);
    const expected = [
      -1.29971338138714, 0.010684182648387486, 0.039325506939962826, 0,
      0.008908048503387774, 1.0782430437210198, 0.0014688742224817683, 0,
      -0.030229946789177026, 0.0016114092628590716, -0.9995416718062895, 0,
      -67.09217714885963 + BASE_OFFSET.x, 4.038649167178431, 3.730038969392714 + BASE_OFFSET.z, 1,
    ];
    bench.matrixWorld.elements.forEach((value, index) => {
      expect(value, `matrix element ${index}`).toBeCloseTo(expected[index], 10);
    });
    const position = bench.getWorldPosition(new Vector3());
    expect(position.x).toBeCloseTo(-67.09217714885963 + BASE_OFFSET.x, 10);
    expect(position.y).toBeCloseTo(4.038649167178431, 10);
    expect(position.z).toBeCloseTo(3.730038969392714 + BASE_OFFSET.z, 10);
    expect(bench.scale.x).toBeCloseTo(1.3003520757901463, 10);
    expect(bench.scale.y).toBeCloseTo(1.0782808410856557, 10);
    expect(bench.scale.z).toBeCloseTo(1, 10);

    const modelBounds = new Box3();
    bench.traverse((part) => {
      if (part.isMesh && !part.name.endsWith('_BEAM')) modelBounds.expandByObject(part);
    });
    const bounds = modelBounds;
    expect(bounds.min.x).toBeCloseTo(-68.34331719478047 + BASE_OFFSET.x, 6);
    expect(bounds.min.y).toBeCloseTo(4.0277403452600415, 6);
    expect(bounds.min.z).toBeCloseTo(3.2320431061000585 + BASE_OFFSET.z, 6);
    expect(bounds.max.x).toBeCloseTo(-65.82703436882522 + BASE_OFFSET.x, 6);
    expect(bounds.max.y).toBeCloseTo(5.765213789604068, 6);
    expect(bounds.max.z).toBeCloseTo(4.228429051363752 + BASE_OFFSET.z, 6);

    const bay = new Box3().setFromObject(fort.getObjectByName('hangar'), true);
    expect(bounds.min.x).toBeGreaterThan(bay.min.x);
    expect(bounds.max.x).toBeLessThan(bay.max.x);
    expect(bounds.min.z).toBeGreaterThan(bay.min.z);
    expect(bounds.max.z).toBeLessThan(bay.max.z);
    for (const id of ['hangar-02', 'hangar-03']) {
      expect(fort.getObjectByName(`${id}-workbench`)).toBeUndefined();
    }
    expect(PLACEMENTS.filter((record) => record.model === 'models/equipment/bench1.glb')).toHaveLength(1);

    const materials = new Set();
    bench.traverse((part) => {
      if (!part.isMesh || part.name.endsWith('_BEAM')) return;
      expect(part.castShadow).toBe(false);
      expect(part.receiveShadow).toBe(false);
      materials.add(part.material.name);
    });
    expect(materials).toEqual(new Set(['model.001', 'Material.002']));
    expect(bench.getObjectByName('tripo_part_7')).toBeDefined();

    const center = new Box3().setFromObject(bench, true).getCenter(new Vector3());
    const hit = physics.world.castRay(
      new RAPIER.Ray({ x: center.x, y: bounds.max.y + 1, z: center.z }, { x: 0, y: -1, z: 0 }),
      4,
      true,
    );
    expect(hit).not.toBeNull();
    const surface = bounds.max.y + 1 - hit.timeOfImpact;
    expect(surface).toBeGreaterThan(COMPOUND.elevation + 0.5);
    expect(surface).toBeLessThanOrEqual(bounds.max.y + 0.01);
  }));

it('places the cutter in hangar 1 with the transform copied from Design Mode', () =>
  withFort((fort, physics) => {
    physics.step();
    const cutter = fort.getObjectByName('hangar-cutter');
    expect(cutter).toBeDefined();
    expect(PLACEMENTS.filter((record) => record.model === 'models/equipment/cutter1.glb')).toHaveLength(1);
    cutter.updateWorldMatrix(true, true);
    const expected = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      -65.18424861458685 + BASE_OFFSET.x, 4, -12.296296793888311 + BASE_OFFSET.z, 1,
    ];
    cutter.matrixWorld.elements.forEach((value, index) => {
      expect(value, `matrix element ${index}`).toBeCloseTo(expected[index], 10);
    });

    const bounds = new Box3().setFromObject(cutter, true);
    expect(bounds.min.x).toBeCloseTo(-65.7930772188082 + BASE_OFFSET.x, 6);
    expect(bounds.min.y).toBeCloseTo(4, 6);
    expect(bounds.min.z).toBeCloseTo(-12.729037392805319 + BASE_OFFSET.z, 6);
    expect(bounds.max.x).toBeCloseTo(-64.57423149374868 + BASE_OFFSET.x, 6);
    expect(bounds.max.y).toBeCloseTo(5.90046489238739, 6);
    expect(bounds.max.z).toBeCloseTo(-11.862912643621664 + BASE_OFFSET.z, 6);

    const bay = new Box3().setFromObject(fort.getObjectByName('hangar'), true);
    expect(bounds.min.x).toBeGreaterThan(bay.min.x);
    expect(bounds.max.x).toBeLessThan(bay.max.x);
    expect(bounds.min.z).toBeGreaterThan(bay.min.z);
    expect(bounds.max.z).toBeLessThan(bay.max.z);

    const materials = new Set();
    cutter.traverse((part) => {
      if (!part.isMesh) return;
      expect(part.castShadow).toBe(false);
      expect(part.receiveShadow).toBe(false);
      materials.add(part.material.name);
    });
    expect(materials).toEqual(new Set(['model']));
    expect(cutter.visible).toBe(true);

    const center = bounds.getCenter(new Vector3());
    const hit = physics.world.castRay(
      new RAPIER.Ray({ x: center.x, y: bounds.max.y + 1, z: center.z }, { x: 0, y: -1, z: 0 }),
      4,
      true,
    );
    expect(hit).not.toBeNull();
    const surface = bounds.max.y + 1 - hit.timeOfImpact;
    expect(surface).toBeGreaterThan(COMPOUND.elevation + 0.5);
    expect(surface).toBeLessThanOrEqual(bounds.max.y + 0.01);
  }));

it('aims each workbench light and cone from its lamp to its end point', () =>
  withFort((fort) => {
    const bench = fort.getObjectByName('hangar-workbench');
    bench.updateWorldMatrix(true, true);
    for (const [name, endName] of [['LIGHT_1', 'LIGHT_END_1'], ['LIGHT_2', 'LIGHT_END_2']]) {
      const lamp = bench.getObjectByName(name);
      const end = bench.getObjectByName(endName);
      expect(end, endName).toBeDefined();
      const light = lamp.getObjectByName(`${name}-light`);
      expect(light, name).toBeDefined();
      expect(light.isSpotLight).toBe(true);
      expect(light.intensity).toBeGreaterThan(0);
      expect(light.castShadow).toBe(false);

      const source = light.getWorldPosition(new Vector3());
      const lampPosition = lamp.getWorldPosition(new Vector3());
      const endPosition = end.getWorldPosition(new Vector3());
      expect(source.distanceTo(lampPosition)).toBeLessThan(1e-6);

      const target = light.target.getWorldPosition(new Vector3());
      expect(target.distanceTo(endPosition), `${name} spotlight target`).toBeLessThan(1e-6);
      const direction = endPosition.clone().sub(source).normalize();
      const beamLength = source.distanceTo(endPosition);
      expect(light.distance, `${name} light reaches its end point`).toBeGreaterThan(beamLength);
      const floorDistance = (source.y - COMPOUND.elevation) / -direction.y;
      expect(light.distance, `${name} light stops before the floor`).toBeLessThan(floorDistance);
      expect(light.distance, `${name} light stops before the floor below the lamp`).toBeLessThan(source.y - COMPOUND.elevation);

      const cone = lamp.getObjectByName(`${name}_BEAM`);
      expect(cone, `${name} cone`).toBeDefined();
      expect(cone.isMesh).toBe(true);
      expect(cone.material.transparent).toBe(true);
      expect(cone.material.blending).toBe(AdditiveBlending);
      expect(cone.raycast()).toBeUndefined();
      cone.updateWorldMatrix(true, false);
      const axis = new Vector3(0, -1, 0).transformDirection(cone.matrixWorld);
      expect(axis.distanceTo(direction), `${name} cone direction`).toBeLessThan(1e-6);

      const length = cone.geometry.parameters.height;
      const start = cone.localToWorld(new Vector3(0, 0, 0));
      const stop = cone.localToWorld(new Vector3(0, -length, 0));
      expect(start.distanceTo(lampPosition), `${name} cone start`).toBeLessThan(1e-6);
      expect(stop.distanceTo(endPosition), `${name} cone end`).toBeLessThan(1e-6);
      expect(cone.geometry.parameters.radiusTop).toBeLessThan(cone.geometry.parameters.radiusBottom);
      const scale = cone.getWorldScale(new Vector3());
      expect(scale.x).toBeCloseTo(1, 5);
      expect(scale.y).toBeCloseTo(1, 5);
      expect(scale.z).toBeCloseTo(1, 5);
    }
  }));

it('lets the player click the workbench only while the truck is in its hangar', () =>
  withFort((fort) => {
    const bench = fort.getObjectByName('hangar-workbench');
    const benchCenter = new Box3().setFromObject(bench.getObjectByName('model'), true).getCenter(new Vector3());
    const truck = { object: new Group() };
    const camera = new PerspectiveCamera(60, 1.7777777777777777, 0.1, 2000);
    // Look at the workbench from inside the hangar, from the side away from the wall.
    camera.position.set(benchCenter.x, benchCenter.y + 0.6, benchCenter.z - 3);
    camera.lookAt(benchCenter);
    camera.updateMatrixWorld(true);
    const shown = { workshop: false };
    const probe = new WorldProbe({
      getCanvas: () => null,
      cameraRig: { camera },
      truck,
      player: { active: true, body: { translation: () => ({ x: camera.position.x, y: 5, z: camera.position.z }) } },
      world: { blockout: fort },
      hud: { flash() {} },
      input: { activeDevice: 'mouse' },
      padAim: { active: false },
      isPlaying: () => true,
      isLeaving: () => false,
      isBlocked: () => false,
      beginDrive() {},
      prompts: {
        hideEnter() {}, hideReset() {}, hideStart() {}, showReset() {}, showStart() {},
        hideWorkshop() { shown.workshop = false; },
        showWorkshop() { shown.workshop = true; },
      },
    });

    truck.object.position.set(benchCenter.x + 3, 4, benchCenter.z);
    expect(truckIsInWorkbenchGarage(truck, bench)).toBe(true);
    expect(probe.probe(0, 0, { fresh: true })).toBe('workshop');
    probe.activate(0, 0);
    expect(shown.workshop).toBe(true);

    shown.workshop = false;
    truck.object.position.set(0, 4, 0);
    expect(truckIsInWorkbenchGarage(truck, bench)).toBe(false);
    expect(probe.truckInWorkbenchGarage()).toBe(false);
    expect(probe.probe(0, 0, { fresh: true })).not.toBe('workshop');
    probe.activate(0, 0);
    expect(shown.workshop).toBe(false);

    // The truck in another hangar does not enable the workbench.
    const other = fort.getObjectByName('hangar-02').getWorldPosition(new Vector3());
    truck.object.position.set(benchCenter.x + 3, 4, other.z);
    expect(truckIsInWorkbenchGarage(truck, bench)).toBe(false);
    expect(probe.probe(0, 0, { fresh: true })).not.toBe('workshop');
  }));

it('puts a hidden downward light above the centre of each hangar', () =>
  withFort((fort) => {
    for (const { id } of HANGARS) {
      const light = fort.getObjectByName(`${id}-centre-light`);
      expect(light, id).toBeDefined();
      expect(light.isSpotLight).toBe(true);
      expect(light.visible).toBe(true);
      expect(light.intensity).toBeGreaterThan(0);
      expect(light.castShadow).toBe(false);
      expect(light.children).toHaveLength(0);

      const bay = fort.getObjectByName(id);
      const bayBounds = new Box3().setFromObject(bay, true);
      const position = light.getWorldPosition(new Vector3());
      const target = light.target.getWorldPosition(new Vector3());
      expect(position.x).toBeGreaterThan(bayBounds.min.x);
      expect(position.x).toBeLessThan(bayBounds.max.x);
      expect(position.z).toBeGreaterThan(bayBounds.min.z);
      expect(position.z).toBeLessThan(bayBounds.max.z);
      expect(position.y).toBeGreaterThan(COMPOUND.elevation + 4);
      expect(position.y).toBeLessThan(bayBounds.max.y);
      expect(target.x).toBeCloseTo(position.x, 5);
      expect(target.z).toBeCloseTo(position.z, 5);
      expect(target.y).toBeCloseTo(COMPOUND.elevation, 5);
      expect(hangarBayAt(position.x, position.z)).toBeDefined();
    }
  }));

it('places the fuel pumps inside each hangar and blocks movement through them', () =>
  withFort((fort, physics) => {
    physics.step();
    const first = fort.getObjectByName('hangar-pumps');
    first.updateWorldMatrix(true, true);
    const firstOrigin = first.getWorldPosition(new Vector3());
    expect(firstOrigin.x).toBeCloseTo(-72.84963025748729 + BASE_OFFSET.x, 5);
    expect(firstOrigin.y).toBeCloseTo(4.205712108425712, 5);
    expect(firstOrigin.z).toBeCloseTo(3.1082183436103854 + BASE_OFFSET.z, 5);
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
        4.201075827428552, 5,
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
          const origin = new Vector3(HANGAR_FRONT.x + offset, 5.2, z * LAYOUT_SCALE + BASE_OFFSET.z);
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
        const centerZ = z * LAYOUT_SCALE + BASE_OFFSET.z;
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
