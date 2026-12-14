import * as THREE from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';
import { holdMovables } from '../world/movable.js';
import { PLAYER_GROUPS } from '../world/CollisionProtocol.js';
import { Combatant } from '../combat/index.js';
import { downAction } from '../input/KeyBindingsRuntime.js';

// Eye height until an avatar exists. Six feet.
export const PLAYER_HEIGHT = 6 * 0.3048;

const RADIUS = 0.28;
const MPH = 0.44704;
const WALK = 4 * MPH;
const RUN = 20 * MPH;
const TURN = 1.8;
const GRAVITY = 9.81;
const FALL_GRAVITY = GRAVITY * 1.5;
const STEP = 1;
const JUMP_STAND = 1;
const JUMP_WALK = 1.5;
const JUMP_RUN = 2;
const LAUNCH = {
  [JUMP_STAND]: launchSpeed(JUMP_STAND),
  [JUMP_WALK]: launchSpeed(JUMP_WALK),
  [JUMP_RUN]: launchSpeed(JUMP_RUN),
};
const LOOK_SPEED = 0.005;
const PITCH_LIMIT = 1.05;
const HALF_HEIGHT = (PLAYER_HEIGHT - RADIUS * 2) / 2;

const FORWARD = new THREE.Vector3(0, 0, 1);
const LOCAL_BOX = new THREE.Box3();
const MESH_BOX = new THREE.Box3();
const TRUCK_INVERSE = new THREE.Matrix4();

export class Player {
  constructor(physics) {
    this.physics = physics;
    this.active = false;
    this.running = false;
    this.yaw = 0;
    this.pitch = 0;
    this.fall = 0;
    this.grounded = false;
    this.body = null;
    this.collider = null;
    this.controller = null;
    this.halfHeight = HALF_HEIGHT;
    this.radius = RADIUS;
    this.place = new THREE.Vector3();
    this.combatant = new Combatant('Player', { kind: 'player' });
  }

  get selectedWeapon() {
    return this.combatant.selectedWeapon;
  }

  get weapons() {
    return this.combatant.weapons;
  }

  spawn(truck) {
    const { RAPIER, world } = this.physics;
    const heading = headingOf(truck.object.quaternion);
    // Face the truck from the rear (same heading as the vehicle).
    this.yaw = heading;
    this.pitch = 0;
    this.fall = 0;
    this.grounded = true;
    this.running = false;

    FORWARD.set(0, 0, 1).applyQuaternion(truck.object.quaternion);
    const back = rearExtent(truck) - 2;
    this.place.copy(truck.object.position).addScaledVector(FORWARD, back);
    this.place.y = terrainHeight(this.place.x, this.place.z) + HALF_HEIGHT + RADIUS + 0.2;
    const next = { x: this.place.x, y: this.place.y, z: this.place.z };

    if (!this.body) {
      this.body = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(next.x, next.y, next.z),
      );
      this.collider = world.createCollider(
        RAPIER.ColliderDesc.capsule(HALF_HEIGHT, RADIUS)
          .setCollisionGroups(PLAYER_GROUPS)
          .setFriction(0),
        this.body,
      );
      this.controller = world.createCharacterController(0.04);
      this.controller.setSlideEnabled(true);
      this.controller.enableAutostep(STEP, 0.2, false);
      this.controller.enableSnapToGround(0.4);
      this.controller.setMaxSlopeClimbAngle(Math.PI / 3);
      // Movables tip from the truck / weapons only — not from walking into them.
      this.controller.setApplyImpulsesToDynamicBodies(false);
      this.controller.setCharacterMass(80);
      this.collider.setEnabled(true);
    } else {
      this.body.setTranslation(next, true);
      this.body.setNextKinematicTranslation(next);
      this.collider.setEnabled(true);
    }

    this.active = true;
  }

  standDown() {
    this.active = false;
    this.collider?.setEnabled(false);
  }

  look(dx, dy) {
    if (!this.active) return;
    this.yaw -= dx * LOOK_SPEED;
    this.pitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, this.pitch - dy * LOOK_SPEED));
  }

  levelLook() {
    this.pitch = 0;
  }

  togglePace() {
    this.running = !this.running;
  }

  moving(input) {
    return downAction(input, 'moveForward')
      || downAction(input, 'brake')
      || downAction(input, 'reverse');
  }

  jump(input) {
    if (!this.active || !this.grounded || this.fall > 0) return;
    const height = !this.moving(input) ? JUMP_STAND : this.running ? JUMP_RUN : JUMP_WALK;
    this.fall = LAUNCH[height];
  }

  step(dt, input) {
    if (!this.active || !this.body) return;
    const forward = (downAction(input, 'moveForward') ? 1 : 0)
      - (downAction(input, 'brake') || downAction(input, 'reverse') ? 1 : 0);
    const turn = (downAction(input, 'steerLeft') ? 1 : 0)
      - (downAction(input, 'steerRight') ? 1 : 0);
    this.yaw += turn * TURN * dt;

    const rising = this.fall > 0;
    if (rising) this.controller.disableSnapToGround();
    else this.controller.enableSnapToGround(0.4);
    const gravity = rising ? GRAVITY : FALL_GRAVITY;
    this.fall = Math.max(this.fall - gravity * dt, -30);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const speed = this.running ? RUN : WALK;
    const release = holdMovables(this.physics.world);
    this.controller.computeColliderMovement(
      this.collider,
      { x: sin * forward * speed * dt, y: this.fall * dt, z: cos * forward * speed * dt },
      undefined,
      undefined,
      (other) => other.handle !== this.collider.handle,
    );
    release();
    const movement = this.controller.computedMovement();
    const mx = movement.x;
    const my = movement.y;
    const mz = movement.z;
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.fall < 0) this.fall = 0;
    const pos = this.body.translation();
    this.body.setNextKinematicTranslation({ x: pos.x + mx, y: pos.y + my, z: pos.z + mz });
  }

  eye(target) {
    const pos = this.body.translation();
    target.set(pos.x, pos.y + this.halfHeight + this.radius, pos.z);
    return target;
  }
}

function launchSpeed(height) {
  const dt = 1 / 60;
  let low = 0;
  let high = 30;
  for (let pass = 0; pass < 24; pass += 1) {
    const speed = (low + high) / 2;
    if (riseOf(speed, dt) < height) low = speed;
    else high = speed;
  }
  return (low + high) / 2;
}

function riseOf(speed, dt) {
  let velocity = speed;
  let height = 0;
  let peak = 0;
  for (let step = 0; step < 800; step += 1) {
    velocity = Math.max(velocity - GRAVITY * dt, -30);
    height += velocity * dt;
    if (height > peak) peak = height;
    if (velocity < 0) break;
  }
  return peak;
}

function truckLocalBox(truck) {
  truck.object.updateWorldMatrix(true, true);
  TRUCK_INVERSE.copy(truck.object.matrixWorld).invert();
  LOCAL_BOX.makeEmpty();
  (truck.model || truck.object).traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
    MESH_BOX.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld).applyMatrix4(TRUCK_INVERSE);
    LOCAL_BOX.union(MESH_BOX);
  });
  return LOCAL_BOX;
}

/** Local −Z of the body (rear face). */
function rearExtent(truck) {
  const box = truckLocalBox(truck);
  return box.isEmpty() ? -2.5 : box.min.z;
}

function headingOf(quaternion) {
  const fx = 2 * (quaternion.w * quaternion.y + quaternion.z * quaternion.x);
  const fz = 1 - 2 * (quaternion.x * quaternion.x + quaternion.y * quaternion.y);
  return Math.atan2(fx, fz);
}
