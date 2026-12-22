import * as THREE from 'three';
import { MeshBasicMaterial } from 'three';
import { audioMixer } from '../audio/AudioMixer.js';
import { bindDesignObject } from '../development/design-mode/SceneBindings.js';
import { addModelSurfaceCollider } from './hangarCollision.js';

/** Seconds for a full open or close slide. */
export const HANGAR_DOOR_DURATION = 6;

const SLIDE_SOUND_URL = `${import.meta.env.BASE_URL}sounds/Effects/slidinghanger.mp3`;
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _world = new THREE.Vector3();

/** @type {AudioBuffer | null} */
let slideBuffer = null;
/** Door slab stays solid until the leaves are nearly clear of the opening. */
const DOOR_CLEAR_T = 0.88;

/** @typedef {{ t: number, state: 'open' | 'closed', from: number | null, to: number | null, age: number }} DoorPose */
/** @typedef {{ part: THREE.Object3D, closed: THREE.Vector3, open: THREE.Vector3, collider: object | null }} DoorLeaf */
/** @typedef {{ pose: DoorPose, collider: { setEnabled: (on: boolean) => void } | null, leaves: DoorLeaf[] }} DoorBay */
/** @type {WeakMap<THREE.Object3D, { bays: Map<string, DoorBay>, buttons: THREE.Object3D[], revision: number }>} */
const systems = new WeakMap();

/** @returns {DoorPose} */
function closedPose() {
  return { t: 0, state: 'closed', from: null, to: null, age: 0 };
}

function systemFor(root) {
  let system = systems.get(root);
  if (!system) {
    system = { bays: new Map(), buttons: [], revision: 0 };
    systems.set(root, system);
  }
  return system;
}

function bayFor(system, id) {
  let bay = system.bays.get(id);
  if (!bay) {
    bay = { pose: closedPose(), collider: null, leaves: [] };
    system.bays.set(id, bay);
  }
  return bay;
}

/**
 * Load the hangar door slide clip (effects bus).
 * @param {(message: string) => void | Promise<void>} [report]
 */
export async function loadHangarDoorSound(report = async () => {}) {
  if (slideBuffer) return slideBuffer;
  await report('Loading sound: slidinghanger.mp3');
  try {
    slideBuffer = await audioMixer.decodeUrl(SLIDE_SOUND_URL);
  } catch (error) {
    console.warn('Hangar door sound failed to load.', error);
    slideBuffer = null;
  }
  return slideBuffer;
}

/** Paint switch buttons and register their target bay for mouse and controller picking. */
export function bindHangarSwitch(root, object, id) {
  object.userData.hangarSwitch = id;
  const system = systemFor(root);
  const close = object.getObjectByName('BUTTON_1');
  const open = object.getObjectByName('BUTTON_2');
  if (close && !open) {
    close.userData.hangarButton = { id, toggle: true };
    paintButton(close, 0xff1a1a);
    system.buttons.push(close);
  } else {
    for (const [part, hex, next] of [
      [close, 0xff1a1a, 'closed'],
      [open, 0x1a6bff, 'open'],
    ]) {
      if (!part) continue;
      part.userData.hangarButton = { id, next };
      paintButton(part, hex);
      system.buttons.push(part);
    }
  }
  system.revision += 1;
}

/** Keep the door slab solid until its own pair of leaves clears the opening. */
export function setHangarDoorCollider(root, id, collider) {
  const bay = bayFor(systemFor(root), id);
  bay.collider = collider;
  applyPose(bay);
}

/** The two leaves move apart along world Z, as on the original hangar. */
export function bindHangarDoors(root, object, id) {
  const system = systemFor(root);
  const bay = bayFor(system, id);
  const left = object.getObjectByName('DOOR_1_LEFT');
  const right = object.getObjectByName('DOOR_1_RIGHT');
  bay.leaves = [left && prepareSlideDoor(left, 1), right && prepareSlideDoor(right, -1)].filter(Boolean);
  const { physics, body } = root.userData;
  addModelSurfaceCollider(physics, body, object, new Set(bay.leaves.map(({ part }) => part)));
  for (const leaf of bay.leaves) leaf.collider = addModelSurfaceCollider(physics, body, leaf.part);
  if (import.meta.env.DEV) for (const { part, closed, open, collider } of bay.leaves) {
    bindDesignObject(part, {
      id: `${id}/${part.name}`, type: 'Sliding door leaf', exactOnly: true,
      colliders: collider ? [collider] : [],
      afterTransform(_delta, edit) {
        const offset = part.position.clone().sub(edit.position);
        closed.add(offset);
        open.add(offset);
      },
    });
  }
  applyPose(bay);
  system.revision += 1;
}

/** Snap all bays shut for a new campaign. */
export function resetHangarDoors(root) {
  restoreHangarDoors(root, null);
}

/** @returns {Record<string, DoorPose> | null} */
export function snapshotHangarDoors(root) {
  const system = systems.get(root);
  if (!system?.bays.size) return null;
  return Object.fromEntries([...system.bays].map(([id, { pose }]) => [id, { ...pose }]));
}

/** Restore each saved pose without sound. Bays absent from an old save start closed. */
export function restoreHangarDoors(root, data) {
  const system = systems.get(root);
  if (!system) return;
  for (const [id, bay] of system.bays) {
    const pose = data?.[id];
    bay.pose = pose ? { ...pose, age: pose.to == null ? 0 : pose.age } : closedPose();
    applyPose(bay);
  }
  system.revision += 1;
}

/** @param {'open' | 'closed'} next */
export function setHangarDoors(root, id, next) {
  if (next !== 'open' && next !== 'closed') return false;
  const pose = systems.get(root)?.bays.get(id)?.pose;
  if (!pose || pose.state === next) return false;
  pose.from = pose.t;
  pose.to = next === 'open' ? 1 : 0;
  pose.age = 0;
  pose.state = next;
  if (slideBuffer) audioMixer.playBuffer(slideBuffer, 'effects');
  return true;
}

export function updateHangarDoors(root, dt) {
  const system = systems.get(root);
  if (!system) return;
  for (const bay of system.bays.values()) {
    const { pose } = bay;
    if (pose.to == null) continue;
    pose.age += Math.max(0, dt);
    const u = Math.min(1, pose.age / HANGAR_DOOR_DURATION);
    const from = pose.from ?? pose.t;
    const previous = pose.t;
    // Keep the original six-second slide and smoothstep timing.
    const s = u * u * (3 - 2 * u);
    pose.t = u === 1 ? pose.to : from + (pose.to - from) * s;
    if (u === 1) {
      pose.from = null;
      pose.to = null;
      pose.age = 0;
    }
    if (pose.t !== previous) {
      applyPose(bay);
      system.revision += 1;
    }
  }
}

function applyPose({ pose, leaves, collider }) {
  for (const { part, closed, open, collider: solid } of leaves) {
    part.position.lerpVectors(closed, open, pose.t);
    part.updateWorldMatrix(true, true);
    if (solid && solid.isValid()) {
      const position = part.getWorldPosition(_world);
      // The fixed blockout body is at the world origin.
      solid.setTranslationWrtParent(position);
      solid.setTranslation(position);
    }
  }
  if (!import.meta.env.DEV || collider?.isValid?.() !== false) collider?.setEnabled(pose.t < DOOR_CLEAR_T);
}

/** Invalidates the cached interaction ray when any bay changes. */
export function hangarDoorRevision(root) {
  return systems.get(root)?.revision ?? 0;
}

export function pickHangarButton(raycaster, root) {
  const targets = systems.get(root)?.buttons;
  if (!targets?.length) return null;
  for (const { object } of raycaster.intersectObjects(targets, true)) {
    let node = object;
    let button;
    for (; node && node !== root; node = node.parent) {
      button ??= node.userData.hangarButton;
    }
    if (node === root && button) {
      if (!button.toggle) return button;
      const state = systems.get(root)?.bays.get(button.id)?.pose?.state;
      return { id: button.id, next: state === 'open' ? 'closed' : 'open' };
    }
  }
  return null;
}

/**
 * @param {THREE.Object3D} segment
 * @param {number} sign  −1 = toward switch (−Z), +1 = opposite
 */
function prepareSlideDoor(segment, sign) {
  const parent = segment.parent;
  if (!parent) return;
  segment.updateWorldMatrix(true, true);
  _box.setFromObject(segment);
  _box.getSize(_size);
  // Hangar face runs north–south (world Z) after the door yaw.
  const length = Math.max(_size.z, _size.x, 0.5);

  const openWorld = segment.getWorldPosition(_world);
  openWorld.z += sign * length;
  parent.worldToLocal(openWorld);
  return { part: segment, closed: segment.position.clone(), open: openWorld.clone(), collider: null };
}

function paintButton(part, hex) {
  part.traverse((child) => {
    if (!child.isMesh) return;
    const mat = new MeshBasicMaterial({
      color: hex,
      toneMapped: false,
    });
    // Model clones share their original materials. Do not dispose another switch's material.
    child.material = mat;
  });
}
