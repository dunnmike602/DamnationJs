import { readFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, BoxGeometry, Group, Mesh, Raycaster, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, it, vi } from 'vitest';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { loadGlb } from '../../core/glbCache.js';
import { PhysicsWorld } from '../../core/PhysicsWorld.js';
import { designColliderOutline, designObject } from '../../development/design-mode/SceneBindings.js';
import { setColliderOutlinesVisible } from '../colliderOutline.js';
import { buildFortSableBlockout, loadFortSableModels, MESH_COLLIDER_INSET } from '../fortSableBlockout.js';
import { BASE_OFFSET, COMPOUND, PLACEMENTS } from '../fortSableLayout.js';

vi.mock('../../core/glbCache.js', () => ({ loadGlb: vi.fn() }));
vi.mock('../hangarDoors.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadHangarDoorSound: async () => {},
}));

async function loadFacilityAsset(file) {
  const loader = new GLTFLoader().register(() => ({
    name: 'node-test-texture',
    async loadTexture() { return new Texture(); },
  }));
  const url = new URL(`../../../public/models/FortSable/${file}`, import.meta.url);
  return loader.parseAsync(Uint8Array.from(await readFile(url)).buffer, '');
}

async function buildTestFort(file, check) {
  const asset = await loadFacilityAsset(file);
  vi.mocked(loadGlb).mockImplementation(async (path) => path.endsWith(`/${file}`)
    ? asset : { scene: new Group().add(new Mesh(new BoxGeometry(4, 2, 0.2))) });

  await RAPIER.init();
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const physics = new PhysicsWorld(RAPIER);
  try {
    const fort = buildFortSableBlockout(physics);
    await loadFortSableModels(fort);
    fort.updateMatrixWorld(true);
    physics.step();
    check(fort, physics);
  } finally {
    setColliderOutlinesVisible(false);
    physics.dispose();
    materialRegistry.clearBodies();
    vi.unstubAllGlobals();
  }
}

it('lowers the helipad and its wreck by 2 m and keeps deck collision inside the visible surface', async () => {
  await buildTestFort('pad1.glb', (fort, physics) => {
    const pad = fort.getObjectByName('helipad');
    const bounds = new Box3().setFromObject(pad);
    const originalBaseY = COMPOUND.elevation - 5.96;
    expect(bounds.min.y).toBeCloseTo(originalBaseY - 2, 5);
    const { position, size } = PLACEMENTS.find(({ id }) => id === 'chopper');
    const originalWreckBaseY = originalBaseY + 8.964 + size.x * 0.28 - size.y / 2;
    expect(position.y - size.y / 2).toBeCloseTo(originalWreckBaseY - 2, 5);

    const deck = pad.getObjectByName('meshes0003');
    const deckBounds = new Box3().setFromObject(deck, true);
    const padColliders = designObject(pad).colliders;
    const handles = new Set(padColliders.map(({ handle }) => handle));
    const down = new Vector3(0, -1, 0);
    const from = (x, z) => new Vector3(x, bounds.max.y + 2, z);
    const cast = (origin) => physics.world.castRay(
      new RAPIER.Ray(origin, down), origin.y - COMPOUND.elevation, true,
      undefined, undefined, undefined, undefined, (collider) => handles.has(collider.handle),
    );
    const center = deckBounds.getCenter(new Vector3());
    for (const [dx, dz] of [[0, 0], [8, 0], [-8, 0], [0, -9], [0, 9]]) {
      const origin = from(center.x + dx, center.z + dz);
      const [surface] = new Raycaster(origin, down).intersectObject(deck);
      const hit = cast(origin);
      expect(hit.collider.shapeType()).toBe(RAPIER.ShapeType.TriMesh);
      expect(origin.y - hit.timeOfImpact).toBeCloseTo(surface.point.y, 4);
    }

    // These points are inside the old box, but outside the scanned slab.
    for (const z of [deckBounds.min.z + 0.5, deckBounds.max.z - 0.5]) {
      expect(cast(from(center.x, z))).toBeNull();
    }

    const collider = padColliders.find((part) => part.shapeType() === RAPIER.ShapeType.TriMesh);
    const outline = designColliderOutline(collider);
    setColliderOutlinesVisible(true);
    const outlineBounds = new Box3().setFromObject(outline.line, true);
    expect(outlineBounds.min.x).toBeCloseTo(deckBounds.min.x, 4);
    expect(outlineBounds.max.z).toBeCloseTo(deckBounds.max.z, 4);
  });
});

it('rotates the mess by 90 degrees and lowers its base and collider by 1 m', async () => {
  await buildTestFort('mess1.glb', (fort, physics) => {
    const mess = fort.getObjectByName('mess');
    const bounds = new Box3().setFromObject(mess, true);
    const centre = bounds.getCenter(new Vector3());
    expect(centre.x).toBeCloseTo(-41.6 + BASE_OFFSET.x, 5);
    expect(centre.y).toBeCloseTo(5.5, 5);
    expect(centre.z).toBeCloseTo(69.6 + BASE_OFFSET.z, 5);
    expect(bounds.min.y).toBeCloseTo(COMPOUND.elevation - 1, 5);
    expect(bounds.max.y - bounds.min.y).toBeCloseTo(5, 5);
    expect(mess.rotation.y).toBeCloseTo(Math.PI / 2, 5);
    const { size } = PLACEMENTS.find(({ id }) => id === 'mess');
    expect(bounds.max.x - bounds.min.x).toBeCloseTo(size.z, 5);
    expect(bounds.max.z - bounds.min.z).toBeCloseTo(size.x, 5);
    expect(mess.scale.x).toBe(mess.scale.y);
    expect(mess.scale.z).toBe(mess.scale.y);

    const [collider] = designObject(mess).colliders;
    expect(collider.translation().y).toBeCloseTo(centre.y, 5);
    const ray = new RAPIER.Ray({ x: -52 + BASE_OFFSET.x, y: 5.5, z: 69.6 + BASE_OFFSET.z }, { x: 1, y: 0, z: 0 });
    const hit = physics.world.castRay(ray, 9, true,
      undefined, undefined, undefined, undefined, (part) => part.handle === collider.handle);
    expect(hit.timeOfImpact - 52).toBeCloseTo(
      -41.6 - (bounds.max.x - bounds.min.x) * (MESH_COLLIDER_INSET / 2),
      4,
    );
  });
});
