import * as THREE from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';
import { terrainBounds } from '../world/fortSable.js';
import { PLAYER_GROUPS } from '../world/CollisionProtocol.js';
import { isPickableHandle, pushPickable } from '../world/movable.js';
import { findClearSpawnXZ } from '../world/clearSpawn.js';
import { Combatant } from '../combat/index.js';
import { downAction } from '../input/KeyBindingsRuntime.js';
import { createMoveTurnState, stepMoveTurn } from './moveTurn.js';

/** Stay inside the heightfield, clear of the invisible edge walls. */
const WORLD_EDGE_INSET = 8;

// Eye height until an avatar exists. Six feet.
export const PLAYER_HEIGHT = 6 * 0.3048;

const RADIUS = 0.28;
const GROUND_CLEARANCE = 0.04;
const SPAWN_CLEARANCE = 0.2;
const MPH = 0.44704;
const WALK = 5 * MPH;
const RUN = 25 * MPH;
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
/** Right-stick look already includes sensitivity × dt in Input — do not scale again. */
const STICK_LOOK_SPEED = 1;
const PITCH_LIMIT = 1.05;
const HALF_HEIGHT = (PLAYER_HEIGHT - RADIUS * 2) / 2;
/** Planar move accel toward walk/run target (higher = snappier). */
const MOVE_RESPONSE = 9;
const TURN_RESPONSE = 14;
/** Keyboard turn rate on foot (rad/s) when not using mouse look. */
const TURN = 2.8;

export class Player {
  constructor(physics) {
    this.physics = physics;
    /** Display name on maps / HUD. Default until the player chooses one. */
    this.name = 'Soldier';
    this.active = false;
    this.running = false;
    /** Walk / run chosen by Toggle Walk / Run. Hold-sprint does not change this. */
    this.paceRun = false;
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
    /** Position before the latest physics step, blended for the camera. */
    this.prevX = 0;
    this.prevY = 0;
    this.prevZ = 0;
    /** Fraction of the next physics step already elapsed. */
    this.renderAlpha = 1;
    this.combatant = new Combatant('Player', { kind: 'player' });
    /** Smoothed forward factor (−1…1). */
    this.moveBlend = 0;
    /** Smoothed strafe factor (−1…1), pad omnidirectional move. */
    this.strafeBlend = 0;
    /** Smoothed turn factor (−1…1). */
    this.turnBlend = 0;
    /** Scale of the pad walk speed. The aim point lowers it while it is over an interactable. */
    this.padMoveScale = 1;
    /** State of the turn toward the movement direction (see moveTurn.js). */
    this.moveTurn = createMoveTurnState();
  }

  get selectedWeapon() {
    return this.combatant.selectedWeapon;
  }

  get weapons() {
    return this.combatant.weapons;
  }

  /**
   * Place the player at a world pose (new game apron spawn, etc.).
   * @param {{ x: number, z: number, yaw?: number, y?: number }} pose
   */
  spawnAt(pose) {
    const { RAPIER, world } = this.physics;
    this.yaw = Number.isFinite(pose.yaw) ? pose.yaw : 0;
    this.pitch = 0;
    this.fall = 0;
    this.grounded = true;
    this.running = false;
    this.paceRun = false;
    this.moveBlend = 0;
    this.strafeBlend = 0;
    this.turnBlend = 0;
    this.padMoveScale = 1;
    this.moveTurn = createMoveTurnState();

    const x = pose.x;
    const z = pose.z;
    const y = Number.isFinite(pose.y)
      ? pose.y
      : terrainHeight(x, z) + HALF_HEIGHT + RADIUS + SPAWN_CLEARANCE;
    this.place.set(x, y, z);
    const next = { x, y, z };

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
      this.controller = world.createCharacterController(GROUND_CLEARANCE);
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
    this.prevX = next.x;
    this.prevY = next.y;
    this.prevZ = next.z;
    this.renderAlpha = 1;
  }

  spawn(truck) {
    const heading = headingOf(truck.object.quaternion);
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const { x, z } = truck.object.position;
    // +X is the truck's left side. Keep the player beyond the door's swing.
    const left = (truck.exitSide?.x ?? 1) + RADIUS + 0.25;
    const forward = truck.exitSide?.z ?? 0.8;
    const clear = findClearSpawnXZ(this.physics, {
      x: x + left * cos + forward * sin,
      z: z - left * sin + forward * cos,
      excludeBody: truck.physics?.body,
      maxRadius: 3,
      step: 0.5,
      accept: (cx, cz) => {
        const dx = cx - x;
        const dz = cz - z;
        return dx * cos - dz * sin >= left - 0.01
          && Math.abs(dx * sin + dz * cos - forward) <= 1.5;
      },
    });
    const { RAPIER, world } = this.physics;
    const truckBody = truck.physics?.body;
    const startY = terrainHeight(clear.x, clear.z) + HALF_HEIGHT + RADIUS + SPAWN_CLEARANCE;
    // The exit camera uses this pose before the character controller starts to step.
    // Use the capsule's contact with the ground, including when the truck is on a slope.
    const ground = world.castShape(
      { x: clear.x, y: startY, z: clear.z },
      { x: 0, y: 0, z: 0, w: 1 },
      { x: 0, y: -1, z: 0 },
      new RAPIER.Capsule(HALF_HEIGHT, RADIUS),
      GROUND_CLEARANCE,
      SPAWN_CLEARANCE,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      PLAYER_GROUPS,
      undefined,
      this.body ?? undefined,
      (collider) => !truckBody || collider.parent()?.handle !== truckBody.handle,
    );
    this.spawnAt({
      ...clear,
      y: startY - (ground?.time_of_impact ?? 0),
      yaw: Math.atan2(x - clear.x, z - clear.z),
    });
  }

  standDown() {
    this.active = false;
    this.collider?.setEnabled(false);
    this.moveBlend = 0;
    this.strafeBlend = 0;
    this.turnBlend = 0;
    this.padMoveScale = 1;
    this.moveTurn = createMoveTurnState();
  }

  /**
   * Scale the walk speed of the controller. The aim point sets a value below one while it is over
   * an interactable, so that the player stops on the target more easily.
   * @param {number} scale  0 to 1.
   */
  setPadMoveScale(scale) {
    this.padMoveScale = Number.isFinite(scale) ? Math.min(1, Math.max(0, scale)) : 1;
  }

  /**
   * @param {number} dx
   * @param {number} dy
   * @param {{ stick?: boolean }} [opts]  Stick deltas are pre-scaled; mouse uses LOOK_SPEED.
   */
  look(dx, dy, opts = {}) {
    if (!this.active) return;
    const speed = opts.stick ? STICK_LOOK_SPEED : LOOK_SPEED;
    this.yaw -= dx * speed;
    this.pitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, this.pitch - dy * speed));
  }

  levelLook() {
    this.pitch = 0;
  }

  togglePace() {
    this.paceRun = !this.paceRun;
    this.running = this.paceRun;
  }

  moving(input) {
    if (input?.activeDevice === 'gamepad') {
      const move = typeof input.getMovement === 'function'
        ? input.getMovement()
        : { x: input.moveX, y: input.moveY };
      const mx = Number.isFinite(move.x) ? move.x : 0;
      const my = Number.isFinite(move.y) ? move.y : 0;
      if (Math.hypot(mx, my) > 0.08) return true;
    }
    return downAction(input, 'footForward')
      || downAction(input, 'footBackward')
      || downAction(input, 'footLeft')
      || downAction(input, 'footRight');
  }

  jump(input) {
    if (!this.active || !this.grounded || this.fall > 0) return;
    const height = !this.moving(input) ? JUMP_STAND : this.running ? JUMP_RUN : JUMP_WALK;
    this.fall = LAUNCH[height];
  }

  step(dt, input) {
    if (!this.active || !this.body) return;

    let targetForward = (downAction(input, 'footForward') ? 1 : 0)
      - (downAction(input, 'footBackward') ? 1 : 0);
    // On foot, A/D strafe (mouse / right stick look). Vehicle still uses A/D as steer.
    // Strafe sign matches screen-right (A left / D right). Truck steer is unchanged.
    let targetStrafe = (downAction(input, 'footLeft') ? 1 : 0)
      - (downAction(input, 'footRight') ? 1 : 0);
    let targetTurn = 0;

    // Pad: left stick walks; right stick looks. No UI free-cursor on this stick.
    if (input?.activeDevice === 'gamepad') {
      const stickY = Number.isFinite(input.moveY) ? input.moveY : 0;
      const stickX = Number.isFinite(input.moveX) ? input.moveX : 0;
      targetTurn = 0;
      targetStrafe = 0;
      targetForward = Math.max(-1, Math.min(1, stickY)) * this.padMoveScale;
      // Strafe is positive to the left (A key); the stick is positive to the right.
      targetStrafe = Math.max(-1, Math.min(1, -stickX)) * this.padMoveScale;
      this.running = this.paceRun || !!input.sprintHeld;
    }

    // The camera turns toward the direction of movement (forward, back, left and right).
    const toward = stepMoveTurn(this.moveTurn, targetForward, targetStrafe, dt);
    this.yaw += toward.yawDelta;
    targetForward = toward.forward;
    targetStrafe = toward.strafe;

    const moveBlend = 1 - Math.exp(-MOVE_RESPONSE * dt);
    const turnBlend = 1 - Math.exp(-TURN_RESPONSE * dt);
    this.moveBlend += (targetForward - this.moveBlend) * moveBlend;
    this.strafeBlend += (targetStrafe - this.strafeBlend) * moveBlend;
    this.turnBlend += (targetTurn - this.turnBlend) * turnBlend;
    if (Math.abs(this.moveBlend) < 0.001) this.moveBlend = 0;
    if (Math.abs(this.strafeBlend) < 0.001) this.strafeBlend = 0;
    if (Math.abs(this.turnBlend) < 0.001) this.turnBlend = 0;

    this.yaw += this.turnBlend * TURN * dt;

    const before = this.body.translation();
    this.prevX = before.x;
    this.prevY = before.y;
    this.prevZ = before.z;

    const rising = this.fall > 0;
    if (rising) this.controller.disableSnapToGround();
    else this.controller.enableSnapToGround(0.4);
    const gravity = rising ? GRAVITY : FALL_GRAVITY;
    this.fall = Math.max(this.fall - gravity * dt, -30);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const speed = this.running ? RUN : WALK;
    this.controller.computeColliderMovement(
      this.collider,
      {
        x: (sin * this.moveBlend + cos * this.strafeBlend) * speed * dt,
        y: this.fall * dt,
        z: (cos * this.moveBlend - sin * this.strafeBlend) * speed * dt,
      },
      undefined,
      undefined,
      (other) => other.handle !== this.collider.handle,
    );
    this.pushPickables(dt, {
      x: (sin * this.moveBlend + cos * this.strafeBlend) * speed * dt,
      z: (cos * this.moveBlend - sin * this.strafeBlend) * speed * dt,
    });
    const movement = this.controller.computedMovement();
    const mx = movement.x;
    const my = movement.y;
    const mz = movement.z;
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.fall < 0) this.fall = 0;
    const pos = this.body.translation();
    const bounds = terrainBounds();
    const nextX = Math.min(
      bounds.maxX - WORLD_EDGE_INSET,
      Math.max(bounds.minX + WORLD_EDGE_INSET, pos.x + mx),
    );
    const nextZ = Math.min(
      bounds.maxZ - WORLD_EDGE_INSET,
      Math.max(bounds.minZ + WORLD_EDGE_INSET, pos.z + mz),
    );
    this.body.setNextKinematicTranslation({ x: nextX, y: pos.y + my, z: nextZ });
  }

  /**
   * Move each PICKABLE object that the player walks into.
   * The push follows the horizontal direction of the player's intended movement.
   */
  pushPickables(dt, desired) {
    const count = this.controller.numComputedCollisions?.() ?? 0;
    const speed = Math.hypot(desired.x, desired.z) / dt;
    if (!count || speed < 0.05) return;
    const pushed = new Set();
    for (let index = 0; index < count; index += 1) {
      const collision = this.controller.computedCollision(index);
      const body = collision?.collider?.parent();
      if (!body || pushed.has(body.handle) || !isPickableHandle(body.handle)) continue;
      const normal = collision.normal1;
      // normal1 points out of the obstacle toward the player. Push away from the player.
      const dirX = -normal.x;
      const dirZ = -normal.z;
      const horizontal = Math.hypot(dirX, dirZ);
      if (horizontal < 0.3) continue;
      const into = (desired.x * dirX + desired.z * dirZ) / (Math.hypot(desired.x, desired.z) * horizontal);
      if (into <= 0.1) continue;
      pushed.add(body.handle);
      pushPickable(body, dirX, dirZ, speed * into);
    }
  }

  eye(target) {
    const pos = this.body.translation();
    const alpha = Number.isFinite(this.renderAlpha) ? Math.min(1, Math.max(0, this.renderAlpha)) : 1;
    const x = this.prevX + (pos.x - this.prevX) * alpha;
    const y = this.prevY + (pos.y - this.prevY) * alpha;
    const z = this.prevZ + (pos.z - this.prevZ) * alpha;
    target.set(x, y + this.halfHeight + this.radius, z);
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

function headingOf(quaternion) {
  const fx = 2 * (quaternion.w * quaternion.y + quaternion.z * quaternion.x);
  const fz = 1 - 2 * (quaternion.x * quaternion.x + quaternion.y * quaternion.y);
  return Math.atan2(fx, fz);
}
