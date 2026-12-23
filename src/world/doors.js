import * as THREE from 'three';

// Door segments: DOOR_1, DOOR_2, … (fort hatches) or DOOR_L / DOOR_R (vehicle).
// The Hellhound left door swings as WHOLE_LEFT_DOOR, which carries the panel and glass.
// Each placed object keeps a list of those doors and the state of each one.
// A door that is not given its own setting starts unlocked and closed.
// Numbered doors swing 90° about local Z (top-edge hatch).
// DOOR_L / DOOR_R swing 90° about a vertical hinge on the outer edge
// (L opens to the left, R to the right).

export const DoorState = {
  LockedClosed: 'locked-closed',
  UnlockedClosed: 'unlocked-closed',
  Open: 'open',
};

export const DEFAULT_DOOR_STATE = DoorState.UnlockedClosed;

const DOOR_NAME = /^DOOR_(\d+|[LR])$/;
const LEFT_DOOR_ASSEMBLY = 'WHOLE_LEFT_DOOR';
const HATCH_AXIS = new THREE.Vector3(0, 0, 1);
const SWING_AXIS = new THREE.Vector3(0, 1, 0);
const OPEN_ANGLE = Math.PI / 2;
const HINGE_SPEED = OPEN_ANGLE / 0.55;

const _box = new THREE.Box3();
const _hingeWorld = new THREE.Vector3();

export function isDoorName(name) {
  return DOOR_NAME.test(name);
}

function doorIdForSegment(name) {
  if (name === LEFT_DOOR_ASSEMBLY) return 'DOOR_L';
  return isDoorName(name) ? name : null;
}

function segmentDoorId(child) {
  if (child.userData?.door?.id) return child.userData.door.id;
  return doorIdForSegment(child.name);
}

/** The panel keeps the name DOOR_L, but WHOLE_LEFT_DOOR is the node that swings. */
function leftPanelHeldByAssembly(object, child) {
  return child.name === 'DOOR_L' && !!object.getObjectByName(LEFT_DOOR_ASSEMBLY);
}

function isSwingDoor(id) {
  return id === 'DOOR_L' || id === 'DOOR_R';
}

function doorState(state) {
  if (state === DoorState.LockedClosed || state === DoorState.UnlockedClosed || state === DoorState.Open) {
    return state;
  }
  return DEFAULT_DOOR_STATE;
}

function doorOrder(id) {
  if (id === 'DOOR_L') return 0;
  if (id === 'DOOR_R') return 1;
  return Number(id.slice(5)) + 10;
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
  const wholeLeft = object.getObjectByName(LEFT_DOOR_ASSEMBLY);
  object.traverse((child) => {
    if (child === object) return;
    // The panel stays named DOOR_L, but the assembly is what swings.
    if (wholeLeft && child.name === 'DOOR_L') {
      child.userData.doorAnimate = false;
      return;
    }
    if (doorIdForSegment(child.name)) segments.push(child);
  });
  const doors = resolveDoors(declared, segments.map((segment) => doorIdForSegment(segment.name)));
  const byId = new Map(doors.map((door) => [door.id, door]));
  for (const segment of segments) {
    const id = doorIdForSegment(segment.name);
    segment.userData.door = byId.get(id);
    if (isSwingDoor(id)) prepareSwingHinge(segment);
    else {
      segment.userData.doorPivot = segment;
      segment.userData.doorClosed = segment.quaternion.clone();
      segment.userData.doorAxis = HATCH_AXIS;
      segment.userData.doorOpenSign = Math.sign(segment.position.x) || 1;
    }
    syncDoorPose(segment);
  }
  object.userData.doors = doors;
  return doors;
}

/** Vertical hinge on the outer edge — L swings left, R swings right. */
function prepareSwingHinge(segment) {
  if (segment.userData.doorPivot) return;

  const parent = segment.parent;
  if (!parent) return;

  const left = (segment.userData.door?.id ?? doorIdForSegment(segment.name)) === 'DOOR_L';
  const override = segment.userData.swingHinge;
  if (override) {
    segment.localToWorld(_hingeWorld.fromArray(override.position));
  } else {
    parent.updateWorldMatrix(true, true);
    _box.setFromObject(segment);
    // Outer edge of the rear doors in world space.
    _hingeWorld.set(
      left ? _box.max.x : _box.min.x,
      (_box.min.y + _box.max.y) * 0.5,
      (_box.min.z + _box.max.z) * 0.5,
    );
  }

  const hinge = new THREE.Group();
  hinge.name = `${segment.userData.door?.id ?? doorIdForSegment(segment.name)}_HINGE`;
  parent.add(hinge);
  hinge.position.copy(_hingeWorld);
  parent.worldToLocal(hinge.position);
  hinge.attach(segment);

  segment.userData.doorPivot = hinge;
  segment.userData.doorClosed = hinge.quaternion.clone();
  segment.userData.doorAxis = SWING_AXIS;
  segment.userData.doorOpenSign = override?.openSign ?? (left ? -1 : 1);
}

export function setDoorState(object, id, state, animate = false) {
  const door = object.userData.doors?.find((entry) => entry.id === id);
  if (!door) return false;
  door.state = doorState(state);
  object.traverse((child) => {
    if (child === object || leftPanelHeldByAssembly(object, child) || segmentDoorId(child) !== id) return;
    if (!animate) {
      syncDoorPose(child);
      return;
    }
    const data = child.userData;
    const duration = data.swingHinge?.duration;
    if (duration > 0) {
      const from = data.doorAngle ?? 0;
      const to = hingeTarget(child);
      if (from === to) {
        syncDoorPose(child);
        return;
      }
      data.doorMotion = { from, to, elapsed: 0, duration: duration * Math.abs(to - from) / OPEN_ANGLE };
    }
    data.doorAnimate = true;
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
    const motion = child.userData.doorMotion;
    if (motion) {
      motion.elapsed += dt;
      if (motion.elapsed >= motion.duration) {
        syncDoorPose(child);
      } else {
        const t = motion.elapsed / motion.duration;
        const angle = THREE.MathUtils.lerp(motion.from, motion.to, t * t * (3 - 2 * t));
        child.userData.doorAngle = angle;
        applyHinge(child, angle);
      }
      return;
    }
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
    // A panel with no hinge pose cannot finish, so it must not hold the leave sequence.
    if (child.userData?.doorAnimate && child.userData.doorClosed) busy = true;
  });
  return busy;
}

function hingeTarget(segment) {
  const door = segment.userData.door;
  if (!door || door.state !== DoorState.Open) return 0;
  return (segment.userData.doorOpenSign || 1) * OPEN_ANGLE;
}

function applyHinge(segment, angle) {
  const pivot = segment.userData.doorPivot || segment;
  const closed = segment.userData.doorClosed;
  const axis = segment.userData.doorAxis || HATCH_AXIS;
  if (!closed) return;
  pivot.quaternion.copy(closed);
  if (Math.abs(angle) > 1e-4) pivot.rotateOnAxis(axis, angle);
}

function syncDoorPose(segment) {
  const closed = segment.userData.doorClosed;
  const door = segment.userData.door;
  if (!closed || !door) return;
  const angle = hingeTarget(segment);
  segment.userData.doorAngle = angle;
  segment.userData.doorAnimate = false;
  delete segment.userData.doorMotion;
  applyHinge(segment, angle);
}
