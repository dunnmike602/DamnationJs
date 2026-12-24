import * as THREE from 'three';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import {
  MOVABLE_FALLEN_GROUPS,
  MOVABLE_GROUPS,
  PICKABLE_GROUPS,
  TRUCK_GROUPS,
  WorldTag,
} from './CollisionProtocol.js';
import { addColliderOutline, removeColliderOutline, updateColliderOutline } from './colliderOutline.js';
import { bindDesignInstances, bindDesignObject, designObject } from '../development/design-mode/SceneBindings.js';

export { TRUCK_GROUPS };
const MOVABLE_MASS = 120;
const TIP_SPEED = 5;
const UNIT = new THREE.Vector3(1, 1, 1);
const movableHandles = new Set();
const movableSize = new Map();
const pickableHandles = new Set();
const truckMovableHandles = new Set();
const knocked = new Set();
const released = new Set();
/** Spawn pose per movable body (for New Game reset of persistent props). */
const movableInitial = new Map();
/** Bodies that were unlocked, knocked, or otherwise moved since creation. */
const disturbed = new Set();
/** Stable save id per movable body. It comes from the spawn pose, which is the same every run. */
const movableIds = new Map();
/**
 * Saved state of disturbed movables, keyed by id. It holds bodies that are not in the
 * physics world (their chunk is unloaded) and the state read from a save file.
 * @type {Map<string, SavedMovable>}
 */
const persisted = new Map();
/** Bodies whose visuals must update once, even when the body sleeps. */
const needsSync = new Set();
/** Bodies that wait because the ground under them is away. */
const frozen = new Set();
const FLAG_KNOCKED = 1;
const FLAG_FALLEN = 2;
const tipAxis = new THREE.Vector3();
const tipDelta = new THREE.Quaternion();
const tipCurrent = new THREE.Quaternion();
const tipNext = new THREE.Quaternion();
const tipUp = new THREE.Vector3();

/**
 * Remove every record of a movable body that is about to leave the physics world.
 * @param {number} handle
 */
export function forgetMovable(handle) {
  movableHandles.delete(handle);
  movableSize.delete(handle);
  pickableHandles.delete(handle);
  truckMovableHandles.delete(handle);
  movableInitial.delete(handle);
  knocked.delete(handle);
  released.delete(handle);
  disturbed.delete(handle);
  movableIds.delete(handle);
  needsSync.delete(handle);
  frozen.delete(handle);
}

/**
 * @typedef {object} SavedMovable
 * @property {number} px
 * @property {number} py
 * @property {number} pz
 * @property {number} qx
 * @property {number} qy
 * @property {number} qz
 * @property {number} qw
 * @property {boolean} knocked
 * @property {boolean} fallen
 */

/** @param {{ x: number, y: number, z: number }} position */
function movableIdFor(position) {
  return `${Math.round(position.x * 100)}:${Math.round(position.y * 100)}:${Math.round(position.z * 100)}`;
}

/** @returns {SavedMovable} */
function readSaved(body) {
  const translation = body.translation();
  const rotation = body.rotation();
  return {
    px: translation.x,
    py: translation.y,
    pz: translation.z,
    qx: rotation.x,
    qy: rotation.y,
    qz: rotation.z,
    qw: rotation.w,
    knocked: knocked.has(body.handle),
    fallen: released.has(body.handle),
  };
}

/**
 * Put a body at a saved pose and wake it so it settles. The body stays unlocked.
 * @param {any} body
 * @param {SavedMovable} saved
 */
function applySaved(body, saved) {
  const handle = body.handle;
  disturbed.add(handle);
  body.lockTranslations(false, true);
  body.lockRotations(false, true);
  body.setTranslation({ x: saved.px, y: saved.py, z: saved.pz }, true);
  body.setRotation({ x: saved.qx, y: saved.qy, z: saved.qz, w: saved.qw }, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  if (saved.knocked) knocked.add(handle);
  if (saved.fallen) {
    released.add(handle);
    const count = body.numColliders();
    for (let index = 0; index < count; index += 1) {
      const collider = body.collider(index);
      collider.setCollisionGroups(MOVABLE_FALLEN_GROUPS);
      collider.setSolverGroups(MOVABLE_FALLEN_GROUPS);
    }
  }
  needsSync.add(handle);
}

/**
 * Keep the state of a disturbed movable whose body is about to leave the physics world,
 * so that the body gets the same state when its chunk loads again.
 * Call this before `forgetMovable`.
 * @param {any} body
 */
export function stashMovable(body) {
  if (!body || !disturbed.has(body.handle)) return;
  const id = movableIds.get(body.handle);
  if (id) persisted.set(id, readSaved(body));
}

const round4 = (value) => Math.round(value * 1e4) / 1e4;

/**
 * Every moved world object, for a save file. Rows are
 * [id, px, py, pz, qx, qy, qz, qw, flags] (flags: 1 knocked, 2 fallen).
 * @param {{ getRigidBody: (handle: number) => any }} world
 */
export function snapshotMovables(world) {
  /** @type {Map<string, SavedMovable>} */
  const all = new Map(persisted);
  for (const handle of disturbed) {
    const id = movableIds.get(handle);
    const body = world?.getRigidBody?.(handle);
    if (id && body) all.set(id, readSaved(body));
  }
  const rows = [];
  for (const [id, saved] of all) {
    rows.push([
      id,
      round4(saved.px), round4(saved.py), round4(saved.pz),
      round4(saved.qx), round4(saved.qy), round4(saved.qz), round4(saved.qw),
      (saved.knocked ? FLAG_KNOCKED : 0) | (saved.fallen ? FLAG_FALLEN : 0),
    ]);
  }
  return rows;
}

/**
 * Put the moved world objects back as saved. Objects that are not in the save go back to
 * their spawn pose. Objects in unloaded chunks get their state when the chunk loads.
 * @param {{ getRigidBody: (handle: number) => any }} world
 * @param {Array<[string, number, number, number, number, number, number, number, number]>} rows
 * @returns {number} Count of live bodies that were placed.
 */
export function restoreMovables(world, rows) {
  resetMovables(world);
  for (const row of rows) {
    const [id, px, py, pz, qx, qy, qz, qw, flags] = row;
    persisted.set(id, {
      px, py, pz, qx, qy, qz, qw,
      knocked: (flags & FLAG_KNOCKED) !== 0,
      fallen: (flags & FLAG_FALLEN) !== 0,
    });
  }
  let placed = 0;
  for (const [handle, id] of movableIds) {
    const saved = persisted.get(id);
    const body = world?.getRigidBody?.(handle);
    if (!saved || !body) continue;
    applySaved(body, saved);
    placed += 1;
  }
  return placed;
}

export function isMovableHandle(handle) {
  return movableHandles.has(handle);
}

export function isPickableHandle(handle) {
  return pickableHandles.has(handle);
}

/** True when the truck can move this body. */
export function isTruckMovableHandle(handle) {
  return truckMovableHandles.has(handle);
}

/**
 * Push a pickable body when the player walks into it.
 * @param {any} body
 * @param {number} dirX
 * @param {number} dirZ
 * @param {number} speed
 */
export function pushPickable(body, dirX, dirZ, speed) {
  if (!body || !pickableHandles.has(body.handle)) return;
  const length = Math.hypot(dirX, dirZ);
  if (length < 1e-4 || speed <= 0) return;
  unlockMovable(body);
  const velocity = body.linvel();
  body.setLinvel({
    x: (dirX / length) * speed,
    y: velocity.y,
    z: (dirZ / length) * speed,
  }, true);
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
 * @param {{ locked?: boolean, pickable?: boolean, movable?: boolean }} [opts]
 * locked (default true): freeze until truck contact.
 * pickable: the player can push the body.
 * movable (default true): the truck can move the body.
 */
export function createMovableBody(physics, position, quaternion, size, materialId = 'vegetation', opts = {}) {
  const { RAPIER, world } = physics;
  const half = colliderHalfExtents(size, materialId);
  const colliderVolume = Math.max(8 * half.x * half.y * half.z, 0.02);
  const { mass } = massFor(size);
  const pickable = opts.pickable === true;
  const truckMovable = opts.movable !== false;
  // Pickable bodies that the truck can move stay free, so that a stack can rest on itself.
  const locked = opts.locked !== false && !(pickable && truckMovable);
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
  if (pickable) pickableHandles.add(body.handle);
  if (truckMovable) truckMovableHandles.add(body.handle);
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
  const tags = [];
  if (truckMovable) tags.push(WorldTag.MOVABLE);
  if (pickable) tags.push(WorldTag.PICKABLE);
  materialRegistry.registerBody(body.handle, materialId, tags);
  const groups = pickable ? PICKABLE_GROUPS : MOVABLE_GROUPS;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setDensity(mass / colliderVolume)
      .setFriction(0.55)
      .setRestitution(0)
      .setCollisionGroups(groups)
      .setSolverGroups(groups),
    body,
  );
  const id = movableIdFor(position);
  movableIds.set(body.handle, id);
  const saved = persisted.get(id);
  if (saved) applySaved(body, saved);
  return body;
}

/**
 * Stop movable bodies that have no solid ground under them, so that they do not fall while the
 * ground of their square is away. They continue when the ground is back.
 * @param {{ getRigidBody: (handle: number) => any }} world
 * @param {(x: number, z: number) => boolean} solidAt
 */
export function freezeMovables(world, solidAt) {
  for (const handle of movableHandles) {
    const body = world.getRigidBody(handle);
    if (!body) continue;
    const { x, z } = body.translation();
    const on = solidAt(x, z);
    // Design Mode also disables bodies, for deleted objects. Only wake the ones stopped here.
    if (on && frozen.delete(handle)) body.setEnabled(true);
    else if (!on && body.isEnabled()) {
      frozen.add(handle);
      body.setEnabled(false);
    }
  }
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
    const pickable = pickableHandles.has(handle);
    const free = pickable && truckMovableHandles.has(handle);
    body.lockTranslations(!free, true);
    body.lockRotations(!free, true);
    const groups = pickable ? PICKABLE_GROUPS : MOVABLE_GROUPS;
    const count = body.numColliders();
    for (let index = 0; index < count; index += 1) {
      const collider = body.collider(index);
      collider.setCollisionGroups(groups);
      collider.setSolverGroups(groups);
    }
    knocked.delete(handle);
    released.delete(handle);
    needsSync.add(handle);
    restored += 1;
  }
  disturbed.clear();
  persisted.clear();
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
  markMovable(object, spec.movable !== false);
  object.traverse((child) => {
    if (child.isMesh) child.userData.pickable = spec.pickable === true;
  });
  const quaternion = spec.quaternion ?? new THREE.Quaternion().setFromEuler(
    new THREE.Euler(0, spec.rotationY || 0, 0),
  );
  const body = createMovableBody(
    group.userData.physics,
    spec.position,
    quaternion,
    spec.size,
    spec.materialId || 'vegetation',
    { pickable: spec.pickable === true, movable: spec.movable !== false },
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
  let editor;
  if (import.meta.env.DEV) {
    const data = designObject(object);
    editor = bindDesignObject(anchor, {
      ...data,
      name: object.name || data?.name,
      asset: data?.asset || object.userData.designAsset,
      rigidBody: body,
      afterDelete: () => removeColliderOutline(outline),
    });
    bindDesignObject(object, { redirect: anchor });
  }
  group.userData.movables.push({
    sync() {
      if (import.meta.env.DEV && editor?.deleted) return;
      readPose(body, position, rotation);
      if (needsSync.delete(body.handle) || !body.isSleeping()) {
        anchor.position.copy(position);
        anchor.quaternion.copy(rotation);
      }
      updateColliderOutline(outline, position, rotation);
    },
  });
  return body;
}

export function trackMovableInstances(group, body, parts, design = undefined) {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  readPose(body, position, rotation);
  // The instance matrices are authored at the spawn pose. A restored body may be elsewhere.
  const spawn = movableInitial.get(body.handle);
  const initialInverse = spawn
    ? new THREE.Matrix4().compose(
      new THREE.Vector3(spawn.px, spawn.py, spawn.pz),
      new THREE.Quaternion(spawn.qx, spawn.qy, spawn.qz, spawn.qw),
      UNIT,
    ).invert()
    : new THREE.Matrix4().compose(position, rotation, UNIT).invert();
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
  const editor = import.meta.env.DEV ? bindDesignInstances(parts, {
    ...design,
    asset: design?.asset || parts[0]?.mesh.userData.designAsset,
    rigidBody: body,
    afterDelete: () => removeColliderOutline(outline),
    afterTransform() {
      readPose(body, position, rotation);
      current.compose(position, rotation, UNIT);
      const inverse = delta.copy(current).multiply(initialInverse).invert();
      for (const part of parts) {
        part.mesh.getMatrixAt(part.index, part.base);
        part.base.premultiply(inverse);
      }
    },
  }) : null;
  group.userData.movables.push({
    sync() {
      if (import.meta.env.DEV && editor?.deleted) return;
      // Locked sleepers still need outline pose when first shown; skip matrix work only.
      const sleeping = body.isSleeping() && !needsSync.has(body.handle);
      if (!sleeping) {
        needsSync.delete(body.handle);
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
