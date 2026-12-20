import * as THREE from 'three';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { bindDesignObject } from '../development/design-mode/SceneBindings.js';

const SWING_SPEED = 4.2;
const SWING_ANGLE = Math.PI / 2;

const dummyByHandle = new Map();
const dummyList = [];

export function isDummyHandle(handle) {
  return dummyByHandle.has(handle);
}

/** @returns {boolean} true when this call newly knocks the dummy down. */
export function swingDummy(bodyOrHandle, dirX = 0, dirZ = -1) {
  const handle = typeof bodyOrHandle === 'number' ? bodyOrHandle : bodyOrHandle?.handle;
  const target = dummyByHandle.get(handle);
  if (!target || target.down) return false;
  const flat = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / flat;
  const nz = dirZ / flat;
  // Fall along the hit direction (front hit → fall back, rear hit → fall forward).
  // Axis = up × fallDir so positive angle tips +Y into the impact direction.
  target.axis.set(nz, 0, -nx);
  if (target.axis.lengthSq() < 1e-6) target.axis.set(1, 0, 0);
  target.axis.normalize();
  target.swinging = true;
  target.down = true;
  target.angle = 0;
  disableDummyCollider(target);
  return true;
}

export function allDummiesDown() {
  return dummyList.length > 0 && dummyList.every((target) => target.down);
}

function disableDummyCollider(target) {
  if (!target.physicsBody) return;
  const count = target.physicsBody.numColliders();
  for (let i = 0; i < count; i += 1) {
    target.physicsBody.collider(i).setEnabled(false);
  }
}

/**
 * BASE stays on the fort fixed body. BODY gets its own non-movable collider
 * and swings back on any hit (truck or bullet).
 */
export function bindDummyTarget(group, object, addFixedCollider) {
  const base = namedPart(object, 'BASE');
  const bodyPart = namedPart(object, 'BODY');
  if (!base || !bodyPart) return;

  shineTarget(base);
  shineTarget(bodyPart);

  const baseHit = partBounds(base);
  addFixedCollider({
    position: { x: baseHit.center.x, y: baseHit.center.y, z: baseHit.center.z },
    size: {
      x: Math.max(baseHit.size.x, 0.15),
      y: Math.max(baseHit.size.y, 0.1),
      z: Math.max(baseHit.size.z, 0.15),
    },
    rotationY: 0,
  });

  bodyPart.updateWorldMatrix(true, true);
  const bodyHit = partBounds(bodyPart);
  const hingePoint = new THREE.Vector3(
    bodyHit.center.x,
    Math.min(bodyHit.center.y - bodyHit.size.y * 0.45, baseHit.center.y + baseHit.size.y * 0.5),
    bodyHit.center.z,
  );

  const hinge = new THREE.Group();
  hinge.name = `${object.name}-hinge`;
  hinge.position.copy(hingePoint);
  group.add(hinge);
  hinge.attach(bodyPart);

  const { RAPIER, world } = group.userData.physics;
  const physicsBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(bodyHit.center.x, bodyHit.center.y, bodyHit.center.z),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(
      Math.max(bodyHit.size.x, 0.2) / 2,
      Math.max(bodyHit.size.y, 0.3) / 2,
      Math.max(bodyHit.size.z, 0.2) / 2,
    )
      .setFriction(0.4)
      .setRestitution(0),
    physicsBody,
  );

  const target = {
    hinge,
    rest: hinge.quaternion.clone(),
    axis: new THREE.Vector3(1, 0, 0),
    angle: 0,
    swinging: false,
    down: false,
    physicsBody,
    scratch: new THREE.Quaternion(),
  };
  if (import.meta.env.DEV) bindDesignObject(hinge, {
    id: `${object.name}-body`,
    name: `${object.name}: hinged body`,
    type: 'Range target',
    asset: object.userData.designAsset,
    rigidBody: physicsBody,
    afterTransform() {
      target.scratch.setFromAxisAngle(target.axis, -target.angle);
      target.rest.copy(hinge.quaternion).multiply(target.scratch);
    },
  });
  dummyByHandle.set(physicsBody.handle, target);
  dummyList.push(target);
  // Range targets use the metal hit sound (ricochet1).
  materialRegistry.registerBody(physicsBody.handle, 'metal', ['movable']);
}

export function syncDummyTargets(dt = 1 / 60) {
  for (const target of dummyList) {
    if (!target.swinging) continue;
    target.angle = Math.min(SWING_ANGLE, target.angle + SWING_SPEED * dt);
    target.scratch.setFromAxisAngle(target.axis, target.angle);
    target.hinge.quaternion.copy(target.rest).multiply(target.scratch);
    if (target.angle >= SWING_ANGLE - 1e-3) target.swinging = false;
  }
}

/** Stand every dummy back up and restore BODY colliders. */
export function resetDummyTargets() {
  for (const target of dummyList) {
    target.swinging = false;
    target.down = false;
    target.angle = 0;
    target.hinge.quaternion.copy(target.rest);
    enableDummyCollider(target);
  }
}

/**
 * State of every dummy for a save file, in bind order.
 * Each row is [down, angle, swinging, axisX, axisZ].
 * @returns {number[][]}
 */
export function snapshotDummyTargets() {
  return dummyList.map((target) => [
    target.down ? 1 : 0,
    target.angle,
    target.swinging ? 1 : 0,
    target.axis.x,
    target.axis.z,
  ]);
}

/**
 * Put the dummies back as saved. A dummy that is down keeps its collider off.
 * Rows in excess of the dummies in the world are ignored.
 * @param {number[][] | null} rows
 * @returns {boolean} True when the rows were applied.
 */
export function restoreDummyTargets(rows) {
  if (!Array.isArray(rows)) return false;
  dummyList.forEach((target, index) => {
    const row = rows[index];
    if (!row) {
      standDummyUp(target);
      return;
    }
    const [down, angle, swinging, axisX, axisZ] = row;
    if (!down) {
      standDummyUp(target);
      return;
    }
    target.down = true;
    target.angle = Math.min(SWING_ANGLE, Math.max(0, angle));
    target.swinging = swinging === 1 && target.angle < SWING_ANGLE - 1e-3;
    target.axis.set(axisX, 0, axisZ);
    if (target.axis.lengthSq() < 1e-6) target.axis.set(1, 0, 0);
    target.axis.normalize();
    target.scratch.setFromAxisAngle(target.axis, target.angle);
    target.hinge.quaternion.copy(target.rest).multiply(target.scratch);
    disableDummyCollider(target);
  });
  return true;
}

function standDummyUp(target) {
  target.swinging = false;
  target.down = false;
  target.angle = 0;
  target.hinge.quaternion.copy(target.rest);
  enableDummyCollider(target);
}

function enableDummyCollider(target) {
  if (!target.physicsBody) return;
  const count = target.physicsBody.numColliders();
  for (let i = 0; i < count; i += 1) {
    target.physicsBody.collider(i).setEnabled(true);
  }
}

/** Brighten the silhouette so it reads against desert sand. */
function shineTarget(part) {
  part.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const list = Array.isArray(child.material) ? child.material : [child.material];
    const next = list.map((material) => {
      const copy = material.clone();
      if (copy.color) copy.color.offsetHSL(0.02, 0.06, 0.18);
      if ('roughness' in copy) copy.roughness = Math.min(copy.roughness ?? 1, 0.34);
      if ('metalness' in copy) copy.metalness = Math.max(copy.metalness ?? 0, 0.12);
      if ('emissive' in copy && copy.color) {
        copy.emissive = copy.color.clone().multiplyScalar(0.2);
        copy.emissiveIntensity = 0.45;
      }
      return copy;
    });
    child.material = Array.isArray(child.material) ? next : next[0];
  });
}

function namedPart(root, name) {
  let found = null;
  root.traverse((child) => {
    if (!found && child.name === name) found = child;
  });
  return found;
}

function partBounds(part) {
  part.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(part);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  return { size, center };
}
