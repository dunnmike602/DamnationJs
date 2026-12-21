import RAPIER from '@dimforge/rapier3d-compat';
import {
  Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3,
} from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { copyDetailsText } from '../CopyDetails.js';
import { commitCollision } from '../DesignCollision.js';
import { DesignModeInput } from '../DesignModeInput.js';
import { ObjectPicker, ObjectSelection } from '../ObjectSelection.js';
import { bindDesignInstances, bindDesignObject } from '../SceneBindings.js';

const rect = { left: 0, top: 0, width: 100, height: 100 };
const center = { clientX: 50, clientY: 50 };
const translation = (x, y, z) => new Matrix4().makeTranslation(x, y, z);
const readMatrix = (mesh, i) => { const matrix = new Matrix4(); mesh.getMatrixAt(i, matrix); return matrix; };
const configuration = (selection) => JSON.parse(copyDetailsText(selection).split('\n\n')[1]);

describe('Design Mode selections and export', () => {
  it('picks the nearest visible component and resolves its placement unless exact selection is requested', () => {
    const scene = new Scene();
    const building = new Group();
    building.name = 'Control Tower';
    const mesh = new Mesh(new BoxGeometry());
    mesh.name = 'Entry';
    building.add(mesh);
    bindDesignObject(building, { id: 'control', asset: 'models/FortSable/control1.glb' });
    const ignored = new Mesh(new BoxGeometry());
    ignored.position.z = 2;
    ignored.userData.designIgnore = true;
    const hidden = new Group().add(new Mesh(new BoxGeometry()));
    hidden.visible = false;
    hidden.position.z = 3;
    scene.add(building, ignored, hidden);
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.z = 5;
    const picker = new ObjectPicker(scene);
    expect(picker.at(center, rect, camera).target).toBe(building);
    expect(picker.at(center, rect, camera, true).target).toBe(mesh);
    expect(picker.at({ clientX: 0, clientY: 0 }, rect, camera)).toBeNull();
    expect(configuration(picker.at(center, rect, camera, true)).asset.reference).toBe('models/FortSable/control1.glb');
  });

  it('updates all parts of one placement and leaves the other instances and parent relationships intact', () => {
    const scene = new Scene();
    const parent = new Group();
    parent.position.set(13, 0, -6);
    scene.add(parent);
    const a = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 2);
    const b = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 2);
    parent.add(a, b);
    a.setMatrixAt(0, translation(1, 0, 0));
    b.setMatrixAt(0, translation(2, 0, 0));
    a.setMatrixAt(1, translation(40, 0, 0));
    const parts = [{ mesh: a, index: 0 }, { mesh: b, index: 0 }];
    bindDesignInstances(parts, { name: 'Stone 1', asset: 'rock.glb', pivot: translation(0, 0, 0) });
    const selection = new ObjectSelection({ object: b, instanceId: 0 });
    const edit = selection.begin();
    expect(selection.attach().getWorldPosition(new Vector3()).toArray()).toEqual([13, 0, -6]);
    selection.applyParts(edit, translation(0, 3, 0));
    expect(readMatrix(a, 0).elements.slice(12, 15)).toEqual([1, 3, 0]);
    expect(readMatrix(b, 0).elements.slice(12, 15)).toEqual([2, 3, 0]);
    expect(readMatrix(a, 1).elements.slice(12, 15)).toEqual([40, 0, 0]);
    expect(configuration(selection).asset.reference).toBe('rock.glb');
    expect(selection.bounds(new Box3()).min.y).toBeCloseTo(2.5);
    selection.detach();
    expect(parent.children).toEqual([a, b]);
  });

  it('reports the exact world matrix and the local transform of a nested mesh', () => {
    const parent = new Group();
    const material = new MeshStandardMaterial({ color: 0x843511, roughness: 0.82 });
    material.name = 'Rusted steel';
    const mesh = new Mesh(new BoxGeometry(1, 2, 3), material);
    parent.name = 'Gate';
    parent.scale.set(2, 3, 4);
    parent.position.set(10, 5, 0);
    mesh.name = 'Door';
    mesh.position.set(1, 2, 3);
    mesh.rotation.y = Math.PI / 3;
    new Scene().add(parent);
    parent.add(mesh);
    const data = configuration(new ObjectSelection({ object: mesh }, true));
    expect(data.local.position).toEqual({ x: 1, y: 2, z: 3 });
    expect(data.local.rotationDegrees.y).toBeCloseTo(60);
    expect(data.world.position).toEqual({ x: 12, y: 11, z: 12 });
    expect(data.world.matrixColumnMajor).toEqual(mesh.matrixWorld.toArray());
    expect(data.materials[0]).toMatchObject({ name: 'Rusted steel', color: '#843511', roughness: 0.82 });
    expect(data.properties.geometryParameters).toMatchObject({ width: 1, height: 2, depth: 3 });
  });

  it('separates the authored placement from the transform after a Design Mode edit', () => {
    const mesh = new Mesh(new BoxGeometry(2, 2, 2));
    mesh.name = 'hangar-pumps';
    mesh.position.set(-72.85, 4, 1.1);
    new Scene().add(mesh);
    bindDesignObject(mesh, {
      id: 'hangar-pumps',
      properties: { id: 'hangar-pumps', position: { x: -72.85, y: 4.95, z: 1.1 }, size: { x: 2, y: 2, z: 2 } },
    });
    mesh.position.set(-72.84963025748729, 4.205712108425712, 3.1082183436103854);
    mesh.scale.set(1.2552588326887695, 1.2047272480901992, 1);
    const data = configuration(new ObjectSelection({ object: mesh }));
    expect(data.world.position).toEqual({ x: -72.84963025748729, y: 4.205712108425712, z: 3.1082183436103854 });
    expect(data.world.scale).toEqual({ x: 1.2552588326887695, y: 1.2047272480901992, z: 1 });
    expect(data.properties.placement).toBeUndefined();
    expect(data.properties.initialPlacement.position).toEqual({ x: -72.85, y: 4.95, z: 1.1 });
    expect(data.currentBounds.center.z).toBeCloseTo(3.1082183436103854);
    expect(data.currentBounds.size.x).toBeCloseTo(2 * 1.2552588326887695);
    expect(copyDetailsText(new ObjectSelection({ object: mesh }))).toContain('Do not use initialPlacement as the current position.');
  });
});

describe('Design Mode input', () => {
  it('captures the toggle before gameplay, ignores repeat and suppresses held keys until release', () => {
    const host = new EventTarget();
    const input = new DesignModeInput(host);
    const mode = { active: false, canEnter: () => true, toggle() { this.active = !this.active; }, handleKey: vi.fn() };
    input.mode = mode;
    const gameplay = vi.fn();
    host.addEventListener('keydown', gameplay);
    const press = (code, repeat = false, type = 'keydown') => {
      const event = new Event(type, { cancelable: true });
      Object.assign(event, { code, repeat });
      host.dispatchEvent(event);
    };
    press('KeyQ');
    press('Period');
    expect(mode.active).toBe(true);
    press('Period', true);
    press('KeyQ');
    press('Period', false, 'keyup');
    press('Period');
    expect(mode.active).toBe(false);
    press('KeyQ', true);
    expect(gameplay).toHaveBeenCalledTimes(1);
    press('KeyQ', false, 'keyup');
    press('KeyQ');
    expect(gameplay).toHaveBeenCalledTimes(2);
    input.dispose();
  });

  it('uses WASD only from the editor viewport and blocks held keys across mode changes', () => {
    const host = new EventTarget();
    const viewport = { nodeType: 1 };
    const toolbarInput = { nodeType: 1 };
    const input = new DesignModeInput(host);
    const mode = {
      active: false, canEnter: () => true, handleKey: () => false, cancelPointer: vi.fn(),
      overlay: { viewport, root: { contains: () => true } },
      toggle() {
        this.active = !this.active;
        if (this.active) input.suspendHeldKeys({ keys: new Set(['KeyW']) });
        else input.cameraMovement.clear();
      },
    };
    input.mode = mode;
    const gameplay = vi.fn();
    host.addEventListener('keydown', gameplay);
    const send = (code, { repeat = false, type = 'keydown', target = viewport } = {}) => {
      const event = new Event(type, { cancelable: true });
      Object.assign(event, { code, repeat });
      Object.defineProperty(event, 'target', { value: target });
      host.dispatchEvent(event);
    };
    send('KeyW');
    expect(gameplay).toHaveBeenCalledTimes(1);
    send('Period');
    send('Period', { type: 'keyup' });
    send('KeyW', { repeat: true });
    send('KeyA', { target: toolbarInput });
    expect(input.cameraMovement.keys.size).toBe(0);
    send('KeyW', { type: 'keyup' });
    send('KeyW');
    expect(input.cameraMovement.keys.has('KeyW')).toBe(true);
    send('Period');
    send('KeyW', { repeat: true });
    expect(gameplay).toHaveBeenCalledTimes(1);
    expect(input.cameraMovement.keys.size).toBe(0);
    send('KeyW', { type: 'keyup' });
    send('KeyW');
    expect(gameplay).toHaveBeenCalledTimes(2);

    send('Period', { type: 'keyup' });
    send('Period');
    send('KeyD');
    expect(input.cameraMovement.keys.has('KeyD')).toBe(true);
    host.dispatchEvent(new Event('blur'));
    expect(input.cameraMovement.keys.size).toBe(0);
    input.dispose();
  });
});

describe('Design Mode physics links', () => {
  beforeAll(async () => { await RAPIER.init(); });

  it('moves and scales one static collider on a shared body without changing its flags or neighbours', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    try {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const selected = world.createCollider(RAPIER.ColliderDesc.cuboid(1, 2, 3).setFriction(0.7), body);
      const neighbor = world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1).setTranslation(8, 0, 0), body);
      world.step();
      const delta = translation(1, 4, 3).multiply(new Matrix4().makeScale(2, 3, 1));
      commitCollision({ RAPIER, world }, { colliders: [selected] }, delta);
      expect(selected.translation()).toMatchObject({ x: 1, y: 4, z: 3 });
      commitCollision({ RAPIER, world }, { colliders: [selected] }, translation(1, 2, 3));
      expect(selected.translation()).toMatchObject({ x: 2, y: 6, z: 6 });
      world.step();
      expect(selected.translation()).toMatchObject({ x: 2, y: 6, z: 6 });
      expect(selected.shape.halfExtents).toMatchObject({ x: 2, y: 6, z: 3 });
      expect(selected.friction()).toBeCloseTo(0.7);
      expect(neighbor.translation().x).toBe(8);
      expect(neighbor.shape.halfExtents.x).toBe(1);
    } finally { world.free(); }
  });

  it('moves a dynamic body and rotates its colliders with it', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    try {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
      const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 2).setTranslation(2, 0, 0), body);
      const delta = translation(5, 1, 4).multiply(new Matrix4().makeRotationY(Math.PI / 2));
      commitCollision({ RAPIER, world }, { rigidBody: body }, delta);
      expect(body.translation()).toMatchObject({ x: 5, y: 1, z: 4 });
      const { x, y, z } = collider.translation();
      expect([x, y]).toEqual([5, 1]);
      expect(z).toBeCloseTo(2);
      expect(collider.translationWrtParent().x).toBeCloseTo(2);
    } finally { world.free(); }
  });
});
