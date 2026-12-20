import { Box3, BoxGeometry, Group, Mesh, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { copyDetailsText } from '../CopyDetails.js';
import { GlbPlacement, readLocalGlb } from '../GlbPlacement.js';
import { ObjectSelection } from '../ObjectSelection.js';

function glb(overrides = {}, name = 'test.GLb') {
  const positions = new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]);
  const manifest = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: positions.byteLength }],
    bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [2, 2, 0] }],
    ...overrides,
  };
  const raw = new TextEncoder().encode(JSON.stringify(manifest));
  const jsonLength = Math.ceil(raw.length / 4) * 4;
  const bytes = new ArrayBuffer(28 + jsonLength + positions.byteLength);
  const header = new DataView(bytes);
  for (const [offset, value] of [[0, 0x46546c67], [4, 2], [8, bytes.byteLength], [12, jsonLength],
    [16, 0x4e4f534a], [20 + jsonLength, positions.byteLength], [24 + jsonLength, 0x004e4942]]) {
    header.setUint32(offset, value, true);
  }
  const text = new Uint8Array(bytes, 20, jsonLength);
  text.fill(32);
  text.set(raw);
  new Float32Array(bytes, 28 + jsonLength).set(positions);
  return new File([bytes], name);
}

it('loads a local GLB, places its base on the surface, and exports its local filename', async () => {
  const scene = new Scene();
  const importer = new GlbPlacement(scene);
  try {
    const preview = await importer.load(glb());
    expect(preview.object.visible).toBe(false);
    expect(preview.object.userData.designIgnore).toBe(true);
    expect(importer.place(null)).toBeNull();
    const point = new Vector3(12, 4, -15);
    importer.showAt(point);
    expect(preview.object.visible).toBe(true);
    const object = importer.place(point);
    importer.cancel();
    expect(scene.children).toEqual([object]);
    const bounds = new Box3().setFromObject(object);
    expect(bounds.min.y).toBe(4);
    expect(bounds.getCenter(new Vector3()).x).toBe(12);
    expect(object.userData.designIgnore).toBeUndefined();
    const config = JSON.parse(copyDetailsText(new ObjectSelection({ object })).split('\n\n')[1]);
    expect(config.asset.reference).toBe('test.GLb');
    expect(config.properties.placement).toMatchObject({ source: 'Local file', sessionOnly: true });
  } finally { importer.dispose(); }
  expect(scene.children).toHaveLength(0);
});

it('rejects invalid files and external resources', async () => {
  await expect(readLocalGlb(glb({}, 'test.gltf'))).rejects.toThrow('Select a .glb');
  await expect(readLocalGlb(new File(['not a GLB'], 'invalid.glb'))).rejects.toThrow('valid glTF 2.0');
  await expect(readLocalGlb(glb({ images: [{ uri: 'texture.png' }] }))).rejects.toThrow('embedded');
});

it('does not insert a model that finishes loading after cancellation or replacement', async () => {
  const scene = new Scene();
  const olderScene = new Group().add(new Mesh(new BoxGeometry()));
  const newerScene = new Group().add(new Mesh(new BoxGeometry()));
  const oldDispose = vi.spyOn(olderScene.children[0].geometry, 'dispose');
  const newDispose = vi.spyOn(newerScene.children[0].geometry, 'dispose');
  let resolveOlder;
  const neverYet = new Promise((resolve) => { resolveOlder = resolve; });
  const read = vi.fn().mockReturnValueOnce(neverYet).mockResolvedValueOnce({ scene: newerScene, scenes: [newerScene] });
  const importer = new GlbPlacement(scene, read);
  const oldLoad = importer.load({ name: 'older.glb' });
  const newLoad = await importer.load({ name: 'newer.glb' });
  resolveOlder({ scene: olderScene, scenes: [olderScene] });
  expect(await oldLoad).toBeNull();
  expect(scene.children).toEqual([newLoad.object]);
  expect(oldDispose).toHaveBeenCalledOnce();
  importer.cancel();
  expect(scene.children).toHaveLength(0);
  expect(newDispose).toHaveBeenCalledOnce();
});

it('releases the complete imported asset after deleting its root, including previously deleted parts', async () => {
  const scene = new Scene();
  const mesh = new Mesh(new BoxGeometry());
  const other = new Mesh(mesh.geometry, mesh.material);
  const model = new Group().add(mesh, other);
  const dispose = vi.spyOn(mesh.geometry, 'dispose');
  const importer = new GlbPlacement(scene, async () => ({ scene: model, scenes: [model] }));
  await importer.load({ name: 'model.glb' });
  importer.place(new Vector3());
  expect(importer.remove(mesh)).toBe(true);
  expect(model.children).toEqual([other]);
  expect(dispose).not.toHaveBeenCalled();
  expect(importer.remove(model)).toBe(true);
  expect(scene.children).toHaveLength(0);
  expect(importer.placed.size).toBe(0);
  expect(dispose).toHaveBeenCalledOnce();
});
