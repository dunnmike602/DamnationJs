import * as THREE from 'three';
import {
  computeFreeFlightCeiling,
  createFortSableFlightGrid,
  FlyerPathFollower,
} from '../ai/flyerNavigation.js';
import { loadGlb } from '../core/glbCache.js';
import { terrainHeight } from '../environment/terrainHeight.js';
import { Membership, PLAYER_GROUPS } from './CollisionProtocol.js';
import {
  BASE_OFFSET,
  COMPOUND,
  HANGAR_BAYS,
  HANGAR_FRONT,
  LAYOUT_SCALE,
  PARADE_AT,
  PLACEMENTS,
} from './fortSableLayout.js';

const DRONE_URL = `${import.meta.env.BASE_URL}models/Enemies/drone1.glb`;
/** Target wingspan in metres for the placed drone. */
const TARGET_WIDTH = 2.2;
/** Flight height above the ground while on patrol (metres). */
export const DRONE_ALTITUDE = 10;
const ALTITUDE_MIN = DRONE_ALTITUDE;
const ALTITUDE_MAX = DRONE_ALTITUDE;
/** Hard speed ceiling for every drone (m/s). */
export const DRONE_MAX_SPEED = 12;
/** Cruise speed used for this Fort Sable simulation (m/s). */
export const DRONE_PATROL_SPEED = 4;
/** Vertical climb / descent rate for takeoff and landing (m/s). */
export const TAKEOFF_SPEED = 2;
/** How quickly the climb and the first departure gain speed (m/s²). */
const CLIMB_ACCEL = 1.4;
const LAUNCH_ACCEL = 2.4;
/** Climb and descent are integrated in slices no longer than one physics step. */
const MOTION_STEP = 1 / 60;
/** How long each drone patrols before returning to its pad (seconds). */
export const PATROL_DURATION = 120;
/** Laps of the parade square before the drone returns to its pad. */
export const PARADE_SQUARE_LAPS = 1;
/** Metres outside the parade slab so the square flies around the ground. */
const PARADE_SQUARE_OUTSET = 8;
/** Hold on the pad before the first spin-up (seconds). */
export const START_DWELL = 2;
/** Props spin on the pad before vertical takeoff (seconds). */
export const SPIN_UP_TIME = 2;
const LOS_RANGE = 140;
const LOS_INTERVAL = 0.35;
const PASS_COOLDOWN = 8;
/** Height above the player when the drone passes overhead. */
const PASS_HEAD_CLEARANCE = 3.2;
/** How far past the player the flyby continues, as a fraction of the approach distance. */
const PASS_OVERSHOOT = 0.55;
/** Sample step used to convert path progress into metres. */
const PATH_SAMPLE = 0.002;
/** Horizontal distance at which the approach switches to a vertical landing. */
const LAND_ALIGN_M = 0.6;
/** Collision radius for Rapier building probes and drone–drone hits (metres). */
export const DRONE_HIT_RADIUS = 1.0;
/** Centre-to-centre distance that counts as a mid-air collision. */
const DRONE_COLLIDE_DIST = DRONE_HIT_RADIUS * 2;
/** Fall rate after a building or drone strike (m/s). */
const CRASH_FALL_SPEED = 8;
/** How close to a patrol sample before advancing along the figure-8. */
const PATROL_ARRIVE_M = 3.5;
/** Prop spin rate while `started` (rad/s). */
const PROP_SPIN_SPEED = 42;

/** @type {import('@dimforge/rapier3d-compat').Ball | null} */
let _droneBall = null;

const PARADE_CENTER_X = PARADE_AT.x * LAYOUT_SCALE + BASE_OFFSET.x;
const PARADE_CENTER_Z = PARADE_AT.z * LAYOUT_SCALE + BASE_OFFSET.z;
const _eye = new THREE.Vector3();
const _target = new THREE.Vector3();
const _direction = new THREE.Vector3();
const _look = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _raycaster = new THREE.Raycaster();
const _matrix = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _origin = new THREE.Vector3();

/**
 * Square around the scaled parade ground, starting at the south-west corner.
 * @returns {{ x: number, z: number }[]}
 */
export function paradeSquareCorners() {
  const cx = PARADE_AT.x * LAYOUT_SCALE + BASE_OFFSET.x;
  const cz = PARADE_AT.z * LAYOUT_SCALE + BASE_OFFSET.z;
  const halfW = (PARADE_AT.width * LAYOUT_SCALE) * 0.5 + PARADE_SQUARE_OUTSET;
  const halfD = (PARADE_AT.depth * LAYOUT_SCALE) * 0.5 + PARADE_SQUARE_OUTSET;
  return [
    { x: cx - halfW, z: cz - halfD },
    { x: cx + halfW, z: cz - halfD },
    { x: cx + halfW, z: cz + halfD },
    { x: cx - halfW, z: cz + halfD },
  ];
}

function paradeSquareSides() {
  const corners = paradeSquareCorners();
  return corners.map((corner, index) => {
    const next = corners[(index + 1) % corners.length];
    return {
      from: corner,
      to: next,
      length: Math.hypot(next.x - corner.x, next.z - corner.z),
    };
  });
}

/**
 * Square circuit around the parade ground.
 * Progress is 0 to 1 for one lap, starting at the south-west corner.
 * Height stays at DRONE_ALTITUDE AGL.
 */
export function patrolPose(progress, phase = 0) {
  const t = ((progress + phase) % 1 + 1) % 1;
  const sides = paradeSquareSides();
  const perimeter = sides.reduce((sum, side) => sum + side.length, 0);
  let remaining = t * perimeter;
  let side = sides[0];
  for (const candidate of sides) {
    side = candidate;
    if (remaining <= candidate.length) break;
    remaining -= candidate.length;
  }
  const span = side.length || 1;
  const u = Math.min(1, remaining / span);
  const x = side.from.x + (side.to.x - side.from.x) * u;
  const z = side.from.z + (side.to.z - side.from.z) * u;
  const ground = terrainHeight(x, z);
  return {
    x,
    y: ground + ALTITUDE_MIN,
    z,
    tangentX: side.to.x - side.from.x,
    tangentZ: side.to.z - side.from.z,
    progress: t,
  };
}

function findEye(root) {
  let eye = null;
  root.traverse((object) => {
    if (eye) return;
    if (object.name?.toLowerCase() === 'eye') eye = object;
  });
  return eye;
}

/** Cache PROP_1 / PROP_2 mesh nodes for spin updates. */
function findProps(root) {
  let prop1 = null;
  let prop2 = null;
  root.traverse((object) => {
    if (object.name === 'PROP_1') prop1 = object;
    else if (object.name === 'PROP_2') prop2 = object;
  });
  return { prop1, prop2 };
}

function approach(current, target, maxDelta) {
  if (current < target) return Math.min(target, current + maxDelta);
  return Math.max(target, current - maxDelta);
}

/** Spin props when the drone is started; local Z is the shaft after the GLB's 90° X tilt. */
function updateProps(drone, dt) {
  if (!drone?.started) {
    drone.propRate = 0;
    return;
  }
  if (!(dt > 0)) return;
  const spinUp = PROP_SPIN_SPEED / Math.max(SPIN_UP_TIME, 0.1);
  drone.propRate = approach(drone.propRate ?? 0, PROP_SPIN_SPEED, spinUp * dt);
  const step = drone.propRate * dt;
  if (drone.prop1) drone.prop1.rotateZ(step);
  if (drone.prop2) drone.prop2.rotateZ(-step);
}

function prepareDrone(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const scale = TARGET_WIDTH / Math.max(size.x, size.z, 0.001);
  scene.scale.setScalar(scale);
  scene.updateMatrixWorld(true);
  const fitted = new THREE.Box3().setFromObject(scene);
  const center = fitted.getCenter(new THREE.Vector3());
  scene.position.sub(center);
  scene.position.y -= fitted.min.y;
  scene.traverse((object) => {
    // Spinning props invalidate mesh AABBs; culling pops the drone in/out at range.
    object.frustumCulled = false;
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return findEye(scene);
}

function setFacing(root, tangentX, tangentZ, blend = 1) {
  // Model nose faces the opposite of Three's default look axis — yaw 180° onto the path.
  _look.set(-tangentX, 0, -tangentZ);
  if (_look.lengthSq() < 1e-6) return;
  _look.normalize();
  _origin.set(0, 0, 0);
  _matrix.lookAt(_origin, _look, _up);
  _quat.setFromRotationMatrix(_matrix);
  root.quaternion.slerp(_quat, blend);
}

/**
 * True when a ray from the eye reaches the focus before any other solid mesh.
 */
export function hasLineOfSight(eyeObject, target, obstacles = []) {
  if (!eyeObject || !target) return false;
  eyeObject.getWorldPosition(_eye);
  _target.set(target.x, target.y + 1.4, target.z);
  _direction.subVectors(_target, _eye);
  const distance = _direction.length();
  if (distance < 1 || distance > LOS_RANGE) return false;
  _direction.multiplyScalar(1 / distance);
  _raycaster.set(_eye, _direction);
  _raycaster.far = distance - 0.4;
  _raycaster.near = 0.2;

  const hits = _raycaster.intersectObjects(obstacles, true);
  if (!hits.length) return true;
  const first = hits[0];
  const targetObject = target.object;
  if (targetObject) {
    let object = first.object;
    while (object) {
      if (object === targetObject || object.name === 'hellhound' || object.userData?.isTruck) {
        return true;
      }
      object = object.parent;
    }
  }
  return first.distance >= distance - 0.6;
}

/** @deprecated Prefer hasLineOfSight. */
export function hasTruckLineOfSight(eyeObject, truckObject, obstacles = []) {
  if (!truckObject) return false;
  return hasLineOfSight(
    eyeObject,
    {
      x: truckObject.position.x,
      y: truckObject.position.y,
      z: truckObject.position.z,
      object: truckObject,
    },
    obstacles,
  );
}

/**
 * Parade touchdown pad facing hangar 1 (west apron).
 * @param {number} [padIndex]
 */
export function landingPad(padIndex = 0) {
  const paradeWest = PARADE_CENTER_X - (PARADE_AT.width * LAYOUT_SCALE) * 0.4;
  const x = Math.min(paradeWest, HANGAR_FRONT.x + 18);
  const z = HANGAR_FRONT.z + (padIndex === 0 ? 0 : 10);
  const groundY = terrainHeight(x, z);
  return {
    x,
    z,
    groundY,
    hoverY: groundY + ALTITUDE_MIN,
  };
}

function createDroneState(root, eye, phase, padIndex = 0) {
  const maxSpeed = DRONE_MAX_SPEED;
  const speed = DRONE_PATROL_SPEED;
  const takeoffSpeed = TAKEOFF_SPEED;
  const { prop1, prop2 } = findProps(root);
  const pad = landingPad(padIndex);
  root.userData.maxSpeed = maxSpeed;
  root.userData.speed = speed;
  root.userData.takeoffSpeed = takeoffSpeed;
  root.userData.enemy = true;
  return {
    root,
    eye,
    prop1,
    prop2,
    phase,
    padIndex,
    progress: phase,
    mode: 'grounded',
    /** When true, PROP_1 / PROP_2 spin. */
    started: false,
    /** Current commanded speed in m/s (clamped by maxSpeed when moving). */
    speed,
    /** Absolute maximum speed in m/s for this drone. */
    maxSpeed,
    /** Vertical takeoff / landing speed in m/s. */
    takeoffSpeed,
    passDistance: 0,
    patrolTimer: 0,
    groundTimer: 0,
    spinTimer: 0,
    flightCount: 0,
    cooldown: phase * 2,
    losTimer: phase * LOS_INTERVAL,
    resume: null,
    land: pad,
    nav: null,
    navArrived: false,
    patrolGoal: null,
    passPhase: null,
    squareStep: 0,
    squareLaps: 0,
    climbSpeed: 0,
    launchSpeed: null,
    propRate: 0,
  };
}

function cappedSpeed(drone) {
  const maxSpeed = Number.isFinite(drone.maxSpeed) ? drone.maxSpeed : DRONE_MAX_SPEED;
  const speed = Number.isFinite(drone.speed) ? drone.speed : DRONE_PATROL_SPEED;
  return Math.min(Math.max(0, speed), Math.max(0, maxSpeed));
}

/** True when a Rapier collider is a BUILDING solid (player collision protocol). */
export function isBuildingCollider(collider) {
  if (!collider?.collisionGroups) return false;
  const membership = (collider.collisionGroups() >>> 16) & 0xffff;
  return (membership & Membership.BUILDING) !== 0;
}

function droneBall(RAPIER) {
  if (!_droneBall) _droneBall = new RAPIER.Ball(DRONE_HIT_RADIUS);
  return _droneBall;
}

/**
 * Cast a drone-sized ball from `from` along a unit direction for `distance` metres.
 * @returns {{ toi: number, collider: object } | null}
 */
export function probeBuildingDirection(from, dirX, dirY, dirZ, distance, physics) {
  const world = physics?.world;
  const RAPIER = physics?.RAPIER;
  if (!world || !RAPIER || !from || !(distance > 0)) return null;
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len < 1e-6) return null;
  const dir = { x: dirX / len, y: dirY / len, z: dirZ / len };
  // Rapier: (pos, rot, vel, shape, targetDistance, maxToi, stopAtPenetration, …).
  // Missing maxToi used to coerce `true` → 1 and shove the building predicate into
  // filterExcludeRigidBody, so ground/heightfield hits during low passes counted as crashes.
  const hit = world.castShape(
    { x: from.x, y: from.y, z: from.z },
    { x: 0, y: 0, z: 0, w: 1 },
    dir,
    droneBall(RAPIER),
    0,
    distance + 0.02,
    true,
    RAPIER.QueryFilterFlags?.EXCLUDE_SENSORS,
    PLAYER_GROUPS,
    undefined,
    undefined,
    (collider) => isBuildingCollider(collider),
  );
  if (!hit?.collider || !isBuildingCollider(hit.collider)) return null;
  const toi = hit.time_of_impact ?? hit.timeOfImpact ?? 0;
  if (!(toi >= 0) || toi > distance + 0.05) return null;
  return { toi, collider: hit.collider };
}

/**
 * Cast a drone-sized ball from `from` toward `to` against building colliders.
 * @returns {{ toi: number, collider: object } | null}
 */
export function probeBuildingHit(from, to, physics) {
  if (!from || !to) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-5) return null;
  return probeBuildingDirection(from, dx, dy, dz, dist, physics);
}

function cruiseAltitudeAt(x, z) {
  return terrainHeight(x, z) + ALTITUDE_MIN;
}

/**
 * Follow the shared flight grid toward a goal; Rapier still handles hard crashes.
 * @returns {boolean} False when the drone crashed on this move.
 */
function followNavGoal(drone, goalX, goalY, goalZ, speedMps, dt, physics, force = false) {
  if (drone.mode === 'crashed' || !drone.nav) return false;
  const pos = drone.root.position;
  drone.nav.setGoal(goalX, goalY, goalZ, { force, from: pos });
  const step = drone.nav.update(pos, speedMps, dt);
  if (!moveDroneTo(drone, step.x, step.y, step.z, physics)) return false;
  if (Math.hypot(step.faceX, step.faceZ) > 1e-5) {
    setFacing(drone.root, step.faceX, step.faceZ, Math.min(1, dt * 3));
  }
  drone.navArrived = step.arrived;
  return true;
}

function beginCrash(drone) {
  if (drone.mode === 'crashed') return;
  drone.mode = 'crashed';
  drone.started = false;
  drone.speed = 0;
  drone.root.userData.speed = 0;
  drone.resume = null;
  drone.land = null;
  drone.passDistance = 0;
}

/** True when two drones overlap enough to knock each other out. */
export function dronesOverlap(a, b) {
  if (!a?.root || !b?.root) return false;
  return a.root.position.distanceTo(b.root.position) < DRONE_COLLIDE_DIST;
}

/**
 * If any two airborne (or overlapping) drones collide, both are knocked out of the sky.
 * Grounded parade pads are far enough apart that parked drones do not trigger this.
 */
function resolveDroneCollisions(drones) {
  for (let i = 0; i < drones.length; i += 1) {
    for (let j = i + 1; j < drones.length; j += 1) {
      const a = drones[i];
      const b = drones[j];
      if (!dronesOverlap(a, b)) continue;
      // Two wrecks already on the dirt can stay put without re-triggering.
      if (a.mode === 'crashed' && b.mode === 'crashed') continue;
      beginCrash(a);
      beginCrash(b);
    }
  }
}

/**
 * Move the drone to a world point. A building strike knocks it down and stops it.
 * @returns {boolean} False when the drone crashed on this move.
 */
function moveDroneTo(drone, x, y, z, physics) {
  if (drone.mode === 'crashed') return false;
  const from = drone.root.position;
  const hit = probeBuildingHit(from, { x, y, z }, physics);
  if (hit) {
    const dx = x - from.x;
    const dy = y - from.y;
    const dz = z - from.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const stop = Math.max(0, hit.toi - 0.05);
    from.x += (dx / dist) * stop;
    from.y += (dy / dist) * stop;
    from.z += (dz / dist) * stop;
    beginCrash(drone);
    return false;
  }
  from.set(x, y, z);
  return true;
}

function updateCrashed(drone, dt) {
  const pos = drone.root.position;
  const ground = terrainHeight(pos.x, pos.z);
  if (pos.y > ground + 0.05) {
    pos.y = Math.max(ground, pos.y - CRASH_FALL_SPEED * dt);
  } else {
    pos.y = ground;
  }
  drone.speed = 0;
  drone.root.userData.speed = 0;
}

/** Metres of figure-8 path corresponding to one unit of progress at `progress`. */
export function patrolMetresPerProgress(progress) {
  const a = patrolPose(progress, 0);
  const b = patrolPose(progress + PATH_SAMPLE, 0);
  return Math.hypot(b.x - a.x, b.z - a.z) / PATH_SAMPLE;
}

/**
 * Park every drone on its pad, props off — used when a new campaign starts.
 * @param {THREE.Group | null | undefined} group
 */
export function resetFortSableDrones(group) {
  const drones = group?.userData?.drones;
  if (!drones?.length) return;
  for (const drone of drones) {
    const pad = landingPad(drone.padIndex ?? 0);
    drone.mode = 'grounded';
    drone.started = false;
    drone.speed = DRONE_PATROL_SPEED;
    drone.maxSpeed = DRONE_MAX_SPEED;
    drone.takeoffSpeed = TAKEOFF_SPEED;
    drone.passDistance = 0;
    drone.patrolTimer = 0;
    drone.groundTimer = 0;
    drone.spinTimer = 0;
    drone.flightCount = 0;
    drone.cooldown = (drone.phase ?? 0) * 2;
    drone.losTimer = (drone.phase ?? 0) * LOS_INTERVAL;
    drone.resume = null;
    drone.land = pad;
    drone.navArrived = false;
    drone.patrolGoal = null;
    drone.passPhase = null;
    drone.squareStep = 0;
    drone.squareLaps = 0;
    drone.climbSpeed = 0;
    drone.launchSpeed = null;
    drone.propRate = 0;
    drone.progress = drone.phase ?? 0;
    drone.nav?.clear();
    if (drone.root) {
      drone.root.position.set(pad.x, pad.groundY, pad.z);
      drone.root.userData.speed = drone.speed;
      drone.root.userData.maxSpeed = drone.maxSpeed;
      drone.root.userData.takeoffSpeed = drone.takeoffSpeed;
      setFacing(drone.root, 1, 0, 1);
    }
  }
}

/**
 * Load a single drone parked on the parade apron by hangar 1.
 * It spins up, climbs vertically, flies the parade square once, then lands and stays shut down.
 */
export async function loadFortSableDrones() {
  const group = new THREE.Group();
  group.name = 'fort-sable-drones';
  const gltf = await loadGlb(DRONE_URL);
  const navGrid = createFortSableFlightGrid(COMPOUND, PLACEMENTS, {
    margin: 40,
    cellSize: 4,
    inflate: DRONE_HIT_RADIUS + 0.4,
    hangarBays: HANGAR_BAYS,
  });
  const freeFlightCeiling = computeFreeFlightCeiling(PLACEMENTS, COMPOUND.elevation);
  group.userData.navGrid = navGrid;
  group.userData.freeFlightCeiling = freeFlightCeiling;
  const root = gltf.scene.clone(true);
  root.name = 'drone1';
  const eye = prepareDrone(root) ?? root;
  const pad = landingPad(0);
  root.position.set(pad.x, pad.groundY, pad.z);
  // Nose into the parade (east), away from hangar 1.
  setFacing(root, 1, 0, 1);
  group.add(root);
  const state = createDroneState(root, eye, 0, 0);
  state.nav = new FlyerPathFollower(navGrid, {
    arriveDist: 2.4,
    verticalSpeed: Math.max(TAKEOFF_SPEED * 2.5, 8),
    freeFlightCeiling,
    cruiseY: cruiseAltitudeAt,
  });
  group.userData.drones = [state];
  return group;
}

/**
 * Straight flyby: approach the player, pass over their head, then continue past.
 * amount is normalised distance along the pass in [0, 1].
 */
export function passOffset(amount) {
  const t = THREE.MathUtils.clamp(amount, 0, 1);
  // Peak overhead clearance near the middle of the pass.
  const overhead = Math.sin(Math.PI * t);
  return { along: t, overhead };
}

function verticalSpeed(drone) {
  const takeoff = Number.isFinite(drone.takeoffSpeed) ? drone.takeoffSpeed : TAKEOFF_SPEED;
  return Math.min(Math.max(0, takeoff), cappedSpeed(drone) || takeoff);
}

function beginLanding(drone) {
  const pad = landingPad(drone.padIndex ?? 0);
  drone.mode = 'landApproach';
  drone.land = pad;
  drone.started = true;
  drone.resume = null;
  drone.passDistance = 0;
  drone.patrolGoal = null;
  drone.nav?.clear();
}

function updateLandApproach(drone, dt, speedMps, physics) {
  const pad = drone.land ?? landingPad(drone.padIndex ?? 0);
  drone.land = pad;
  const pos = drone.root.position;
  const horiz = Math.hypot(pad.x - pos.x, pad.z - pos.z);
  if (horiz <= LAND_ALIGN_M) {
    if (!moveDroneTo(drone, pad.x, pos.y, pad.z, physics)) return;
    drone.mode = 'landing';
    drone.nav?.clear();
    return;
  }
  const hover = Math.max(pos.y, pad.hoverY);
  followNavGoal(drone, pad.x, hover, pad.z, speedMps, dt, physics);
}

/**
 * Walk a frame's climb or descent in short slices.
 * The drone still covers the whole frame, and a long frame cannot skip the ease-in.
 * @param {number} dt
 * @param {(stepDt: number) => boolean} visit  Return false to stop early.
 */
function forEachMotionStep(dt, visit) {
  let remaining = Math.max(dt, 0);
  while (remaining > 1e-8) {
    const stepDt = Math.min(remaining, MOTION_STEP);
    remaining -= stepDt;
    if (visit(stepDt) === false) return;
  }
}

function updateLanding(drone, dt, physics) {
  forEachMotionStep(dt, (stepDt) => {
    if (drone.mode !== 'landing') return false;
    const pad = drone.land ?? landingPad(drone.padIndex ?? 0);
    const pos = drone.root.position;
    const rate = verticalSpeed(drone);
    const nextY = Math.max(pad.groundY, pos.y - rate * stepDt);
    if (!moveDroneTo(drone, pad.x, nextY, pad.z, physics)) return false;
    if (drone.root.position.y <= pad.groundY + 0.05) {
      drone.root.position.y = pad.groundY;
      drone.mode = 'grounded';
      drone.started = false;
      drone.groundTimer = 0;
      drone.spinTimer = 0;
      return false;
    }
    return true;
  });
}

function updateGrounded(drone, dt) {
  const pad = drone.land ?? landingPad(drone.padIndex ?? 0);
  drone.land = pad;
  drone.root.position.set(pad.x, pad.groundY, pad.z);
  drone.started = false;
  if ((drone.flightCount ?? 0) > 0) return;
  drone.groundTimer += dt;
  if (drone.groundTimer >= START_DWELL) {
    drone.mode = 'spinUp';
    drone.started = true;
    drone.spinTimer = 0;
  }
}

function updateSpinUp(drone, dt) {
  const pad = drone.land ?? landingPad(drone.padIndex ?? 0);
  drone.root.position.set(pad.x, pad.groundY, pad.z);
  drone.started = true;
  drone.spinTimer = (drone.spinTimer ?? 0) + dt;
  if (drone.spinTimer >= SPIN_UP_TIME) {
    drone.mode = 'takeoff';
  }
}

function updateTakeoff(drone, dt, physics) {
  drone.started = true;
  forEachMotionStep(dt, (stepDt) => {
    if (drone.mode !== 'takeoff') return false;
    const pad = drone.land ?? landingPad(drone.padIndex ?? 0);
    const pos = drone.root.position;
    const cruise = verticalSpeed(drone);
    // Ease off the pad, hold the climb, then slow into the hover.
    const remaining = Math.max(0, pad.hoverY - pos.y);
    const brake = Math.sqrt(2 * CLIMB_ACCEL * remaining);
    const desired = remaining <= 0.001 ? 0 : Math.min(cruise, brake);
    drone.climbSpeed = approach(drone.climbSpeed ?? 0, desired, CLIMB_ACCEL * stepDt);
    let nextY = pos.y + drone.climbSpeed * stepDt;
    if (nextY >= pad.hoverY - 0.01 || (remaining < 0.05 && drone.climbSpeed < 0.05)) {
      nextY = pad.hoverY;
      drone.climbSpeed = 0;
    }
    // Vertical only — no lateral drift during climb.
    if (!moveDroneTo(drone, pad.x, nextY, pad.z, physics)) return false;
    if (drone.root.position.y >= pad.hoverY - 0.01) {
      drone.root.position.y = pad.hoverY;
      drone.mode = 'patrol';
      drone.progress = 0;
      drone.squareStep = 0;
      drone.squareLaps = 0;
      drone.patrolTimer = 0;
      drone.groundTimer = 0;
      drone.spinTimer = 0;
      drone.climbSpeed = 0;
      drone.launchSpeed = 0;
      drone.flightCount = (drone.flightCount ?? 0) + 1;
      drone.cooldown = PASS_COOLDOWN;
      return false;
    }
    return true;
  });
}

/**
 * Advance the drone patrol, landings, and overhead pass reactions.
 * @param {THREE.Group} group
 * @param {number} dt
 * @param {{
 *   truck?: object,
 *   focus?: {x:number,y?:number,z:number},
 *   playerActive?: boolean,
 *   obstacles?: THREE.Object3D[],
 *   physics?: { world: object, RAPIER: object },
 * }} context
 */
export function updateFortSableDrones(group, dt, context = {}) {
  const drones = group?.userData?.drones;
  if (!drones?.length) return;
  const physics = context.physics ?? null;

  // Catch overlaps from the previous frame before anyone moves apart.
  resolveDroneCollisions(drones);

  for (const drone of drones) {
    drone.cooldown = Math.max(0, drone.cooldown - dt);
    drone.losTimer -= dt;
    const cruiseSpeed = cappedSpeed(drone);
    let speedMps = cruiseSpeed;
    if (drone.mode === 'patrol' && Number.isFinite(drone.launchSpeed) && drone.launchSpeed < cruiseSpeed) {
      drone.launchSpeed = Math.min(cruiseSpeed, drone.launchSpeed + LAUNCH_ACCEL * Math.max(dt, 0));
      speedMps = drone.launchSpeed;
    } else if (drone.mode !== 'patrol') {
      drone.launchSpeed = null;
    }
    drone.root.userData.speed = drone.speed;
    drone.root.userData.maxSpeed = drone.maxSpeed;
    drone.root.userData.takeoffSpeed = drone.takeoffSpeed ?? TAKEOFF_SPEED;
    updateProps(drone, dt);

    if (drone.mode === 'crashed') {
      updateCrashed(drone, dt);
      continue;
    }
    if (drone.mode === 'landApproach') {
      updateLandApproach(drone, dt, speedMps, physics);
      continue;
    }
    if (drone.mode === 'landing') {
      updateLanding(drone, dt, physics);
      continue;
    }
    if (drone.mode === 'grounded') {
      updateGrounded(drone, dt);
      continue;
    }
    if (drone.mode === 'spinUp') {
      updateSpinUp(drone, dt);
      continue;
    }
    if (drone.mode === 'takeoff') {
      updateTakeoff(drone, dt, physics);
      continue;
    }

    if (drone.mode === 'patrol') {
      drone.patrolTimer = (drone.patrolTimer ?? 0) + dt;
      const corners = paradeSquareCorners();
      const step = drone.squareStep ?? 0;
      const corner = corners[step === 0 ? 0 : step % corners.length];
      const goalY = cruiseAltitudeAt(corner.x, corner.z);
      if (!followNavGoal(drone, corner.x, goalY, corner.z, speedMps, dt, physics)) continue;

      const here = drone.root.position;
      if (
        Math.hypot(here.x - corner.x, here.z - corner.z) <= PATROL_ARRIVE_M
        || drone.navArrived
      ) {
        if (step === 0) {
          drone.squareStep = 1;
        } else if (step < 4) {
          drone.squareStep = step + 1;
        } else {
          drone.squareLaps = (drone.squareLaps ?? 0) + 1;
          if (drone.squareLaps >= PARADE_SQUARE_LAPS) {
            beginLanding(drone);
            continue;
          }
          drone.squareStep = 1;
        }
        drone.patrolGoal = null;
        drone.navArrived = false;
        drone.nav?.clear();
      }
      continue;
    }

    // Overhead pass via nav to the player, then beyond, then resume patrol.
    drone.patrolTimer = (drone.patrolTimer ?? 0) + dt;
    const resume = drone.resume;
    if (!resume) {
      drone.mode = 'patrol';
      continue;
    }

    if (drone.passPhase !== 'depart') {
      if (!followNavGoal(
        drone,
        resume.midX,
        resume.midY,
        resume.midZ,
        speedMps,
        dt,
        physics,
      )) continue;
      const here = drone.root.position;
      if (
        Math.hypot(here.x - resume.midX, here.z - resume.midZ) <= PATROL_ARRIVE_M
        || drone.navArrived
      ) {
        drone.passPhase = 'depart';
        drone.nav?.setGoal(resume.endX, resume.endY, resume.endZ, {
          force: true,
          from: here,
        });
        drone.navArrived = false;
      }
      continue;
    }

    if (!followNavGoal(
      drone,
      resume.endX,
      resume.endY,
      resume.endZ,
      speedMps,
      dt,
      physics,
    )) continue;

    if (drone.navArrived
      || Math.hypot(
        drone.root.position.x - resume.endX,
        drone.root.position.z - resume.endZ,
      ) <= PATROL_ARRIVE_M
    ) {
      drone.passDistance = 0;
      drone.resume = null;
      drone.passPhase = null;
      const at = drone.root.position;
      if (drone.patrolTimer >= PATROL_DURATION) {
        beginLanding(drone);
      } else {
        drone.mode = 'patrol';
        drone.progress = nearestPatrolProgress(at.x, at.z);
        drone.patrolGoal = null;
        drone.cooldown = PASS_COOLDOWN;
        drone.nav?.clear();
      }
    }
  }

  resolveDroneCollisions(drones);
}

function nearestPatrolProgress(x, z) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < 64; i += 1) {
    const pose = patrolPose(i / 64, 0);
    const dist = (pose.x - x) ** 2 + (pose.z - z) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = i / 64;
    }
  }
  return best;
}

/** @deprecated Prefer passOffset. */
export function swoopOffset(amount) {
  return passOffset(amount);
}

/**
 * Minimap / map contacts for active Fort Sable drones.
 * @param {THREE.Group | null | undefined} group
 * @returns {{ id: string, x: number, y: number, z: number, kind: 'enemy' }[]}
 */
export function fortSableDroneContacts(group) {
  const drones = group?.userData?.drones;
  if (!drones?.length) return [];
  return drones.map((drone, index) => ({
    id: drone.root?.name || `fort-sable-drone-${index}`,
    x: drone.root.position.x,
    y: drone.root.position.y,
    z: drone.root.position.z,
    kind: 'enemy',
  }));
}
