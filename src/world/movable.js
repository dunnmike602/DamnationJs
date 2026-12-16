import * as THREE from 'three';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import {
  MOVABLE_FALLEN_GROUPS,
  MOVABLE_GROUPS,
  TRUCK_GROUPS,
  WorldTag,
} from './CollisionProtocol.js';
import { addColliderOutline, updateColliderOutline } from './colliderOutline.js';

export { TRUCK_GROUPS };
const MOVABLE_MASS = 120;
const TIP_SPEED = 5;
const UNIT = new THREE.Vector3(1, 1, 1);
const movableHandles = new Set();
const movableSize = new Map();
const knocked = new Set();
const released = new Set();
/** Spawn pose per movable body (for New Game reset of persistent props). */
const movableInitial = new Map();
/** Bodies that were unlocked, knocked, or otherwise moved since creation. */
const disturbed = new Set();
const tipAxis = new THREE.Vector3();
const tipDelta = new THREE.Quaternion();
const tipCurrent = new THREE.Quaternion();
const tipNext = new THREE.Quaternion();
const tipUp = new THREE.Vector3();

export function holdMovables(world) {
  const saved = [];
  world.bodies.forEach((body) => {
    if (!isMovableHandle(body.handle)) return;
    const lin = body.linvel();
    const lx = lin.x;
    const ly = lin.y;
    const lz = lin.z;
    const ang = body.angvel();
    saved.push({
      body,
      lin: { x: lx, y: ly, z: lz },
      ang: { x: ang.x, y: ang.y, z: ang.z },
    });
  });
  return () => {
    for (const item of saved) {
      item.body.setLinvel(item.lin, true);
      item.body.setAngvel(item.ang, true);
    }
  };
}

export function isMovableHandle(handle) {
  return movableHandles.has(handle);
}

/**
 * @param {number} handle
 * @returns {{ x: number, y: number, z: number } | undefined}
 */
export function getMovableSize(handle) {
  return movableSize.get(handle);
}

export function knockMovable(body, dirX, dirZ) {
  const size = movableSize.get(body.handle);
  if (!size) return;
  unlockMovable(body);
  const rotation = body.rotation();
  const qx = rotation.x;
  const qy = rotation.y;
  const qz = rotation.z;
  const qw = rotation.w;
  const upright = 1 - 2 * (qx * qx + qz * qz);
  const height = Math.max(size.y, 0.5);
  const depth = Math.max(Math.min(size.x, size.z), 0.05);
  const balance = height / Math.hypot(height, depth);
  if (upright < balance * 0.92) {
    if (!knocked.has(body.handle) || released.has(body.handle)) return;
    released.add(body.handle);
    const half = height * 0.5;
    body.setAngvel({ x: dirZ * TIP_SPEED, y: 0, z: -dirX * TIP_SPEED }, true);
    body.setLinvel({ x: dirX * TIP_SPEED * half, y: 0, z: dirZ * TIP_SPEED * half }, true);
    const count = body.numColliders();
    for (let index = 0; index < count; index += 1) {
      const collider = body.collider(index);
      collider.setCollisionGroups(MOVABLE_FALLEN_GROUPS);
      collider.setSolverGroups(MOVABLE_FALLEN_GROUPS);
    }
    return;
  }
  knocked.add(body.handle);
  tipCurrent.set(qx, qy, qz, qw);
  tipAxis.set(dirZ, 0, -dirX);
  tipDelta.setFromAxisAngle(tipAxis, TIP_SPEED / 60);
  tipNext.copy(tipDelta).multiply(tipCurrent);
  tipUp.set(0, 1, 0).applyQuaternion(tipCurrent);
  const translation = body.translation();
  const bottomX = translation.x - tipUp.x * height * 0.5;
  const bottomY = translation.y - tipUp.y * height * 0.5;
  const bottomZ = translation.z - tipUp.z * height * 0.5;
  tipUp.set(0, 1, 0).applyQuaternion(tipNext);
  const half = height * 0.5;
  body.setRotation({ x: tipNext.x, y: tipNext.y, z: tipNext.z, w: tipNext.w }, true);
  body.setTranslation({
    x: bottomX + tipUp.x * half,
    y: bottomY + tipUp.y * half,
    z: bottomZ + tipUp.z * half,
  }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
}

/**
 * Finish a tip in one shot (bullets). The truck tips across many contact frames.
 */
export function knockMovableFlat(body, dirX, dirZ) {
  if (!movableSize.has(body.handle)) return;
  for (let i = 0; i < 60; i += 1) {
    if (released.has(body.handle)) return;
    knockMovable(body, dirX, dirZ);
  }
}

export function markMovable(object, movable) {
  object.traverse((child) => {
    if (child.isMesh) child.userData.movable = movable;
  });
}

export function ensureMovable(root) {
  root.traverse((child) => {
    if (child.isMesh && typeof child.userData.movable !== 'boolean') {
      child.userData.movable = false;
    }
  });
}

function massFor(size) {
  const volume = Math.max(size.x * size.y * size.z, 0.02);
  return { volume, mass: MOVABLE_MASS };
}

/**
 * Vegetation uses a slim trunk collider so branch AABBs do not tip plants
 * while the truck is still far away. Rocks / metal keep the full box.
 * @param {{ x: number, y: number, z: number }} size
 * @param {string} [materialId]
 */
function colliderHalfExtents(size, materialId = 'vegetation') {
  if (materialId !== 'vegetation') {
    return { x: size.x / 2, y: size.y / 2, z: size.z / 2 };
  }
  const horizMin = Math.min(size.x, size.z);
  const trunk = Math.min(0.26, Math.max(0.09, horizMin * 0.16));
  return { x: trunk, y: size.y / 2, z: trunk };
}

/**
 * @param {{ RAPIER: object, world: object }} physics
 * @param {{ x: number, y: number, z: number }} position
 * @param {{ x: number, y: number, z: number, w: number }} quaternion
 * @param {{ x: number, y: number, z: number }} size
 * @param {string} [materialId]
 * @param {{ locked?: boolean }} [opts]  locked (default true): freeze until truck contact.
 */
export function createMovableBody(physics, position, quaternion, size, materialId = 'vegetation', opts = {}) {
  const { RAPIER, world } = physics;
  const half = colliderHalfExtents(size, materialId);
  const colliderVolume = Math.max(8 * half.x * half.y * half.z, 0.02);
  const { mass } = massFor(size);
  const locked = opts.locked !== false;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w })
      .setLinearDamping(0.8)
      .setAngularDamping(0.55)
      .setCanSleep(true)
      .setCcdEnabled(false),
  );
  if (locked) {
    body.lockTranslations(true, true);
    body.lockRotations(true, true);
  } else {
    disturbed.add(body.handle);
  }
  movableHandles.add(body.handle);
  movableInitial.set(body.handle, {
    px: position.x,
    py: position.y,
    pz: position.z,
    qx: quaternion.x,
    qy: quaternion.y,
    qz: quaternion.z,
    qw: quaternion.w,
  });
  // Knock reach uses the physics footprint, not the visual branch AABB.
  movableSize.set(body.handle, { x: half.x * 2, y: half.y * 2, z: half.z * 2 });
  materialRegistry.registerBody(body.handle, materialId, [WorldTag.MOVABLE]);
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setDensity(mass / colliderVolume)
      .setFriction(0.55)
      .setRestitution(0)
      .setCollisionGroups(MOVABLE_GROUPS)
      .setSolverGroups(MOVABLE_GROUPS),
    body,
  );
  return body;
}

/** Allow physics / knock after the truck actually touches this movable. */
export function unlockMovable(body) {
  if (!body || !isMovableHandle(body.handle)) return;
  disturbed.add(body.handle);
  body.lockTranslations(false, true);
  body.lockRotations(false, true);
}

/**
 * Put every disturbed movable back at its spawn pose and lock it again.
 * Bodies removed by chunk unload are skipped (chunks rebuild fresh on reload).
 * @param {{ getRigidBody: (handle: number) => object | null | undefined }} world
 * @returns {number} Count of bodies restored.
 */
export function resetMovables(world) {
  if (!world?.getRigidBody) return 0;
  let restored = 0;
  for (const handle of disturbed) {
    const initial = movableInitial.get(handle);
    const body = world.getRigidBody(handle);
    if (!initial || !body) {
      movableInitial.delete(handle);
      continue;
    }
    body.setTranslation({ x: initial.px, y: initial.py, z: initial.pz }, true);
    body.setRotation({ x: initial.qx, y: initial.qy, z: initial.qz, w: initial.qw }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    body.lockTranslations(true, true);
    body.lockRotations(true, true);
    const count = body.numColliders();
    for (let index = 0; index < count; index += 1) {
      const collider = body.collider(index);
      collider.setCollisionGroups(MOVABLE_GROUPS);
      collider.setSolverGroups(MOVABLE_GROUPS);
    }
    knocked.delete(handle);
    released.delete(handle);
    restored += 1;
  }
  disturbed.clear();
  return restored;
}

function readPose(body, targetPosition, targetQuaternion) {
  const translation = body.translation();
  const tx = translation.x;
  const ty = translation.y;
  const tz = translation.z;
  const rotation = body.rotation();
  targetPosition.set(tx, ty, tz);
  targetQuaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
}

export function bindMovable(group, object, spec) {
  markMovable(object, true);
  const quaternion = spec.quaternion ?? new THREE.Quaternion().setFromEuler(
    new THREE.Euler(0, spec.rotationY || 0, 0),
  );
  const body = createMovableBody(
    group.userData.physics,
    spec.position,
    quaternion,
    spec.size,
    spec.materialId || 'vegetation',
  );
  const anchor = new THREE.Group();
  anchor.position.set(spec.position.x, spec.position.y, spec.position.z);
  anchor.quaternion.copy(quaternion);
  group.add(anchor);
  anchor.attach(object);
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const footprint = movableSize.get(body.handle) || spec.size;
  const outline = addColliderOutline(group, {
    position: spec.position,
    size: footprint,
    quaternion,
  });
  group.userData.movables.push({
    sync() {
      readPose(body, position, rotation);
      if (!body.isSleeping()) {
        anchor.position.copy(position);
        anchor.quaternion.copy(rotation);
      }
      updateColliderOutline(outline, position, rotation);
    },
  });
  return body;
}

export function trackMovableInstances(group, body, parts) {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  readPose(body, position, rotation);
  const initialInverse = new THREE.Matrix4().compose(position, rotation, UNIT).invert();
  const current = new THREE.Matrix4();
  const delta = new THREE.Matrix4();
  /** @type {THREE.InstancedMesh[]} */
  const meshes = [];
  const seen = new Set();
  for (const part of parts) {
    if (seen.has(part.mesh)) continue;
    seen.add(part.mesh);
    meshes.push(part.mesh);
  }
  const footprint = movableSize.get(body.handle) || { x: 0.5, y: 1, z: 0.5 };
  const outline = addColliderOutline(group, {
    position: { x: position.x, y: position.y, z: position.z },
    size: footprint,
    quaternion: rotation,
  });
  group.userData.movables.push({
    sync() {
      // Locked sleepers still need outline pose when first shown; skip matrix work only.
      const sleeping = body.isSleeping();
      if (!sleeping) {
        readPose(body, position, rotation);
        current.compose(position, rotation, UNIT);
        delta.copy(current).multiply(initialInverse);
        for (const part of parts) {
          part.mesh.setMatrixAt(part.index, part.scratch.copy(delta).multiply(part.base));
        }
        for (const mesh of meshes) {
          mesh.instanceMatrix.needsUpdate = true;
        }
      } else {
        readPose(body, position, rotation);
      }
      updateColliderOutline(outline, position, rotation);
    },
  });
}

export function syncMovables(group) {
  const list = group?.userData?.movables;
  if (!list) return;
  for (const item of list) item.sync();
}
