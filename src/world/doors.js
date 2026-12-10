import * as THREE from 'three';

// A door segment in a model is named DOOR_1, DOOR_2, and so on.
// Each placed object keeps a list of those doors and the state of each one.
// A door that is not given its own setting starts unlocked and closed.
// Open swings the segment 90 degrees about its top edge. Any other state lays it back.

export const DoorState = {
  LockedClosed: 'locked-closed',
  UnlockedClosed: 'unlocked-closed',
  Open: 'open',
};

export const DEFAULT_DOOR_STATE = DoorState.UnlockedClosed;

const DOOR_NAME = /^DOOR_(\d+)$/;
const HINGE_AXIS = new THREE.Vector3(0, 0, 1);
const OPEN_ANGLE = Math.PI / 2;
const HINGE_SPEED = OPEN_ANGLE / 0.55;

export function isDoorName(name) {
  return DOOR_NAME.test(name);
}

function doorState(state) {
  if (state === DoorState.LockedClosed || state === DoorState.UnlockedClosed || state === DoorState.Open) {
    return state;
  }
  return DEFAULT_DOOR_STATE;
}

function doorOrder(id) {
  return Number(id.slice(5));
}

// declared is the object's own list, { id, state }. Names found on the model
// are included even when the list does not mention them.
export function resolveDoors(declared = [], foundNames = []) {
  const states = new Map();
  for (const door of declared) {
    if (!door || !isDoorName(door.id)) continue;
    states.set(door.id, doorState(door.state));
  }
  const ids = new Set([...states.keys(), ...foundNames.filter(isDoorName)]);
  return [...ids]
    .sort((a, b) => doorOrder(a) - doorOrder(b))
    .map((id) => ({ id, state: states.get(id) ?? DEFAULT_DOOR_STATE }));
}

export function applyDoorProtocol(object, declared = []) {
  const segments = [];
  object.traverse((child) => {
    if (child !== object && isDoorName(child.name)) segments.push(child);
  });
  const doors = resolveDoors(declared, segments.map((segment) => segment.name));
  const byId = new Map(doors.map((door) => [door.id, door]));
  for (const segment of segments) {
    segment.userData.door = byId.get(segment.name);
    segment.userData.doorClosed = segment.quaternion.clone();
    syncDoorPose(segment);
  }
  object.userData.doors = doors;
  return doors;
}

export function setDoorState(object, id, state, animate = false) {
  const door = object.userData.doors?.find((entry) => entry.id === id);
  if (!door) return false;
  door.state = doorState(state);
  object.traverse((child) => {
    if (child === object || child.name !== id) return;
    if (animate) child.userData.doorAnimate = true;
    else syncDoorPose(child);
  });
  return true;
}

export function setDoorStates(object, state, animate = false) {
  for (const door of object.userData.doors ?? []) setDoorState(object, door.id, state, animate);
}

export function updateDoors(object, dt) {
  if (!object) return;
  object.traverse((child) => {
    if (!child.userData?.doorAnimate || !child.userData.doorClosed) return;
    const target = hingeTarget(child);
    let angle = child.userData.doorAngle ?? target;
    const gap = target - angle;
    if (Math.abs(gap) <= 0.01) {
      child.userData.doorAngle = target;
      child.userData.doorAnimate = false;
      applyHinge(child, target);
      return;
    }
    angle += Math.sign(gap) * Math.min(Math.abs(gap), HINGE_SPEED * dt);
    child.userData.doorAngle = angle;
    applyHinge(child, angle);
  });
}

export function doorsAnimating(object) {
  let busy = false;
  object?.traverse((child) => {
    if (child.userData?.doorAnimate) busy = true;
  });
  return busy;
}

function hingeTarget(segment) {
  const door = segment.userData.door;
  if (!door || door.state !== DoorState.Open) return 0;
  return (Math.sign(segment.position.x) || 1) * OPEN_ANGLE;
}

function applyHinge(segment, angle) {
  segment.quaternion.copy(segment.userData.doorClosed);
  if (Math.abs(angle) > 1e-4) segment.rotateOnAxis(HINGE_AXIS, angle);
}

function syncDoorPose(segment) {
  const closed = segment.userData.doorClosed;
  const door = segment.userData.door;
  if (!closed || !door) return;
  const angle = hingeTarget(segment);
  segment.userData.doorAngle = angle;
  segment.userData.doorAnimate = false;
  applyHinge(segment, angle);
}
