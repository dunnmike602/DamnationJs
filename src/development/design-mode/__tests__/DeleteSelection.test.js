import RAPIER from '@dimforge/rapier3d-compat';
import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial } from 'three';
import { beforeAll, expect, it, vi } from 'vitest';
import { addColliderOutline, setColliderOutlinesVisible } from '../../../world/colliderOutline.js';
import { syncMovables, trackMovableInstances } from '../../../world/movable.js';
import { deleteSelection } from '../DeleteSelection.js';
import { ObjectSelection } from '../ObjectSelection.js';
import { bindDesignColliderOutline, bindDesignObject, designInstance } from '../SceneBindings.js';

beforeAll(async () => { await RAPIER.init(); });

it('removes a scene object and its own collider without removing the shared body or other objects', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1), body);
    const neighbourCollider = world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1).setTranslation(8, 0, 0), body);
    const selected = new Mesh(new BoxGeometry());
    const other = new Mesh(new BoxGeometry());
    const parent = new Group().add(selected, other);
    setColliderOutlinesVisible(false);
    const outline = addColliderOutline(parent, { position: { x: 0, y: 0, z: 0 }, size: { x: 2, y: 2, z: 2 } });
    bindDesignColliderOutline(collider, outline);
    bindDesignObject(selected, { colliders: [collider] });
    const selection = new ObjectSelection({ object: selected });
    expect(deleteSelection(selection, { world })).toBe(true);
    setColliderOutlinesVisible(true);
    expect(parent.children).toEqual([other]);
    expect(collider.isValid()).toBe(false);
    expect(neighbourCollider.isValid()).toBe(true);
    expect(deleteSelection(selection, { world })).toBe(false);
  } finally {
    setColliderOutlinesVisible(false);
    world.free();
  }
});

it('keeps deleted movable instances absent after gameplay synchronizes their batch', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1), body);
    const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
    const sibling = new Matrix4().makeTranslation(7, 0, 0);
    const group = new Group().add(mesh);
    group.userData.movables = [];
    mesh.setMatrixAt(0, new Matrix4());
    mesh.setMatrixAt(1, sibling);
    trackMovableInstances(group, body, [{ mesh, index: 0, base: new Matrix4(), scratch: new Matrix4() }]);
    const selection = new ObjectSelection({ object: mesh, instanceId: 0 });
    expect(deleteSelection(selection, { world })).toBe(true);
    world.step();
    syncMovables(group);
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    expect(matrix.determinant()).toBe(0);
    mesh.getMatrixAt(1, matrix);
    expect(matrix.elements).toEqual(sibling.elements);
    expect(designInstance(mesh, 0).deleted).toBe(true);
    expect(designInstance(mesh, 1)).toBeUndefined();
    expect(collider.isValid()).toBe(false);
    expect(body.isEnabled()).toBe(false);
    expect(mesh.parent).toBe(group);
  } finally { world.free(); }
});

it('delegates an imported object to its asset owner for removal', () => {
  const object = new Group();
  new Group().add(object);
  const remove = vi.fn((target) => { target.removeFromParent(); return true; });
  expect(deleteSelection(new ObjectSelection({ object }), null, { remove })).toBe(true);
  expect(remove).toHaveBeenCalledWith(object);
  expect(object.parent).toBeNull();
});
