import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, Group, Vector3 } from 'three';
import { beforeAll, expect, it, vi } from 'vitest';
import { HANGARS, HANGAR_FRONT, LAYOUT_SCALE, hangarBayAt } from '../../world/fortSableLayout.js';
import { Camera } from '../Camera.js';
import { PhysicsWorld } from '../PhysicsWorld.js';

const exteriorBounds = new Box3(new Vector3(-1.3, 0, -2.5), new Vector3(1.3, 3.2, 2.5));
const nearClipBounds = exteriorBounds.clone().expandByScalar(0.25);
const makeTruck = () => ({ object: new Group(), exteriorBounds });
const localEye = (rig, truck) => truck.object.worldToLocal(rig.camera.position.clone());
const zoomIn = (rig) => rig.onWheel({ deltaY: -10_000, deltaMode: 0, preventDefault() {} });

beforeAll(async () => RAPIER.init());

it.each([0, Math.PI / 2])('keeps the exterior camera outside at full zoom (heading %s)', (heading) => {
  const truck = makeTruck();
  truck.object.position.y = 10;
  truck.object.rotation.y = heading;
  const rig = new Camera(new EventTarget());
  try {
    rig.follow(truck, 1 / 60, true);
    const far = rig.camera.position.distanceTo(rig.look);
    zoomIn(rig);
    rig.pitch = 0;
    rig.follow(truck, 1 / 60, true);
    expect(nearClipBounds.containsPoint(localEye(rig, truck))).toBe(false);
    expect(localEye(rig, truck).z).toBeLessThan(nearClipBounds.min.z);
    expect(rig.camera.position.distanceTo(rig.look)).toBeLessThan(far);

    // Interpolation across the nose and tail must not take the rendered eye through the truck.
    rig.chaseYaw = Math.PI;
    for (let frame = 0; frame < 60; frame += 1) {
      rig.follow(truck, 1 / 60);
      expect(nearClipBounds.containsPoint(localEye(rig, truck))).toBe(false);
    }
    expect(localEye(rig, truck).z).toBeGreaterThan(nearClipBounds.max.z);
  } finally {
    rig.dispose();
  }
});

it.each(HANGARS)('keeps the zoomed eye out of the truck and wall in $id', ({ z }) => {
  const physics = new PhysicsWorld(RAPIER);
  const rig = new Camera(new EventTarget());
  try {
    const truck = makeTruck();
    truck.object.position.set(HANGAR_FRONT.x - 7.5, 6, z * LAYOUT_SCALE);
    const bay = hangarBayAt(truck.object.position.x, truck.object.position.z);
    expect(bay).toBeDefined();
    truck.object.rotation.y = Math.PI / 2;
    const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    truck.physics = { physics, body };
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.375, 5, 9.5)
        .setTranslation(truck.object.position.x - 3.3, 9, truck.object.position.z),
    );
    physics.step();

    rig.follow(truck, 1 / 60, true);
    zoomIn(rig);
    rig.pitch = 0;
    rig.follow(truck, 1 / 60, true);
    expect(nearClipBounds.containsPoint(localEye(rig, truck))).toBe(false);
    expect(rig.pointInSolid(rig.cameraPhysics(truck), rig.camera.position)).toBe(false);
    expect(hangarBayAt(rig.camera.position.x, rig.camera.position.z)).toBe(bay);
  } finally {
    rig.dispose();
    physics.dispose();
  }
});

it('leaves cockpit zoom and camera placement to the cabin view', () => {
  const truck = makeTruck();
  truck.cabinView = { update: vi.fn() };
  const rig = new Camera(new EventTarget());
  try {
    rig.setDisplayMode('cockpit');
    rig.onCabinZoom = vi.fn();
    zoomIn(rig);
    rig.follow(truck, 1 / 60, true);
    expect(rig.onCabinZoom).toHaveBeenCalledWith(-10_000);
    expect(truck.cabinView.update).toHaveBeenCalledWith(rig, 1 / 60, true);
  } finally {
    rig.dispose();
  }
});
