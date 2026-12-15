import * as THREE from 'three';
import { MeshBasicMaterial } from 'three';
import { audioMixer } from '../audio/AudioMixer.js';

/** Seconds for a full open or close slide. */
export const HANGAR_DOOR_DURATION = 6;

const SLIDE_SOUND_URL = `${import.meta.env.BASE_URL}sounds/Effects/slidinghanger.mp3`;
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _world = new THREE.Vector3();

/** @type {AudioBuffer | null} */
let slideBuffer = null;
/** @type {THREE.Object3D | null} */
let hangarRoot = null;
/** @type {'open' | 'closed'} */
let hangarDoorState = 'open';
/** @type {number} 0 = closed, 1 = open */
let hangarDoorT = 1;
/** @type {number | null} */
let hangarDoorFrom = null;
/** @type {number | null} */
let hangarDoorTo = null;
/** @type {number} */
let hangarDoorAge = 0;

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

/** Paint and tag hangar switch buttons (foot-only use is enforced in Game). */
export function bindHangarSwitch(object) {
  const red = namedPart(object, 'BUTTON_1');
  const blue = namedPart(object, 'BUTTON_2');
  if (red) {
    red.userData.hangarButton = 'close';
    paintButton(red, 0xff1a1a, 'close');
  }
  if (blue) {
    blue.userData.hangarButton = 'open';
    paintButton(blue, 0x1a6bff, 'open');
  }
  object.userData.hangarSwitch = true;
}

/**
 * Prepare DOOR_1_LEFT / DOOR_1_RIGHT for sliding along the hangar face.
 * Left slides away from the switch (+Z / north); right slides toward the switch (−Z).
 * @param {THREE.Object3D} object
 */
export function bindHangarDoors(object) {
  hangarRoot = object;
  const left = namedPart(object, 'DOOR_1_LEFT');
  const right = namedPart(object, 'DOOR_1_RIGHT');
  // Left slides away from the switch (+Z); right slides toward it (−Z).
  if (left) prepareSlideDoor(left, 1);
  if (right) prepareSlideDoor(right, -1);
  // Keep the authored model pose (closed). Do not offset on bind.
  hangarDoorState = 'closed';
  hangarDoorT = 0;
  hangarDoorFrom = null;
  hangarDoorTo = null;
  hangarDoorAge = 0;
  applyHangarDoorT(0);
  object.userData.hangarDoors = true;
}

/**
 * @param {'open' | 'closed'} next
 * @returns {boolean} True when a transition started.
 */
export function setHangarDoors(next) {
  if (next !== 'open' && next !== 'closed') return false;
  if (hangarDoorState === next && hangarDoorTo == null) return false;
  const target = next === 'open' ? 1 : 0;
  if (hangarDoorTo === target) return false;
  hangarDoorFrom = hangarDoorT;
  hangarDoorTo = target;
  hangarDoorAge = 0;
  hangarDoorState = next;
  playSlideSound();
  return true;
}

export function hangarDoorsOpen() {
  return hangarDoorState === 'open' && hangarDoorTo == null;
}

export function hangarDoorsClosed() {
  return hangarDoorState === 'closed' && hangarDoorTo == null;
}

export function hangarDoorsBusy() {
  return hangarDoorTo != null;
}

/**
 * @param {number} dt
 */
export function updateHangarDoors(dt) {
  if (hangarDoorTo == null || !hangarRoot) return;
  hangarDoorAge += Math.max(0, dt);
  const u = Math.min(1, hangarDoorAge / HANGAR_DOOR_DURATION);
  const from = hangarDoorFrom ?? hangarDoorT;
  const to = hangarDoorTo;
  // Smoothstep for a calmer start/stop without changing total duration.
  const s = u * u * (3 - 2 * u);
  hangarDoorT = from + (to - from) * s;
  applyHangarDoorT(hangarDoorT);
  if (u >= 1) {
    hangarDoorT = to;
    hangarDoorFrom = null;
    hangarDoorTo = null;
    hangarDoorAge = 0;
    applyHangarDoorT(hangarDoorT);
  }
}

/**
 * Pick hangar BUTTON_1 / BUTTON_2 under the ray.
 * @returns {'open'|'close'|null}
 */
export function pickHangarButton(raycaster, root) {
  if (!root) return null;
  const switchRoot = root.getObjectByName('hangar-switch');
  if (!switchRoot) return null;
  const red = namedPart(switchRoot, 'BUTTON_1');
  const blue = namedPart(switchRoot, 'BUTTON_2');
  const targets = [red, blue].filter(Boolean);
  if (!targets.length) return null;
  const hits = raycaster.intersectObjects(targets, true);
  for (const hit of hits) {
    let node = hit.object;
    while (node) {
      if (node.userData.hangarButton) return node.userData.hangarButton;
      if (node.name === 'BUTTON_1') return 'close';
      if (node.name === 'BUTTON_2') return 'open';
      if (node === switchRoot) break;
      node = node.parent;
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
  parent.updateWorldMatrix(true, true);
  segment.updateWorldMatrix(true, true);
  _box.setFromObject(segment);
  _box.getSize(_size);
  // Hangar face runs north–south (world Z) after the door yaw.
  const length = Math.max(_size.z, _size.x, 0.5);

  segment.userData.hangarDoorClosed = segment.position.clone();
  const closedWorld = segment.getWorldPosition(_world);
  const openWorld = closedWorld.clone();
  openWorld.z += sign * length;
  parent.worldToLocal(openWorld);
  segment.userData.hangarDoorOpen = openWorld.clone();
  segment.userData.hangarDoorSign = sign;
  segment.userData.hangarDoorLength = length;
}

/**
 * @param {number} t  0 closed … 1 open
 */
function applyHangarDoorT(t) {
  if (!hangarRoot) return;
  hangarRoot.traverse((child) => {
    const closed = child.userData?.hangarDoorClosed;
    const open = child.userData?.hangarDoorOpen;
    if (!closed || !open) return;
    child.position.lerpVectors(closed, open, t);
  });
}

function playSlideSound() {
  if (!slideBuffer) return;
  audioMixer.playBuffer(slideBuffer, 'effects');
}

function paintButton(part, hex, action) {
  part.traverse((child) => {
    if (!child.isMesh) return;
    const mat = new MeshBasicMaterial({
      color: hex,
      toneMapped: false,
    });
    if (child.material && !Array.isArray(child.material)) child.material.dispose?.();
    child.material = mat;
    child.userData.hangarButton = action;
  });
}

function namedPart(root, name) {
  let found = null;
  root.traverse((child) => {
    if (!found && child.name === name) found = child;
  });
  return found;
}
