import * as THREE from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';
import { terrainBounds } from '../world/fortSable.js';
import { CHASSIS, SPAWN, WHEEL_LAYOUT, WHEELS } from './Suspension.js';
import { isDummyHandle, swingDummy } from '../world/dummyTargets.js';
import { noteRangeHit } from '../world/fortSableRange.js';
import {
  getMovableSize,
  isMovableHandle,
  isTruckMovableHandle,
  knockMovable,
  unlockMovable,
} from '../world/movable.js';
import {
  PLAYER_GROUPS, TRUCK_GROUPS, TRUCK_PLAYER_HULL_GROUPS, isTerrainCollider, WorldTag,
} from '../world/CollisionProtocol.js';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';

/** Keep the chassis inside the terrain, clear of the invisible edge walls. */
const WORLD_EDGE_INSET = 8;
/** Yaw rate (rad/s) above which edge contact is treated as a runaway spin. */
const EDGE_SPIN_YAW = 2.8;

const MPH_TO_MPS = 0.44704;
export const FLAT_MAX = 55 * MPH_TO_MPS;
export const MAX_STEER_ANGLE = 0.32;
export const DRIVE_THROTTLE_DEADZONE = 0.05;
const REVERSE_MAX = 20 * MPH_TO_MPS;
const GRADE_EFFECT = 3.2;
const DRIVE_SHARE = 4.4;
const CLIMB_POWER = 1.45;
const DIRECTION_BRAKE_SPEED = 3;
const TRACTION_ASSIST_SPEED = 6;
const MAX_TRACTION_TRANSFER = 1.8;
const TIP_LIMIT = 1.55;
/** Chassis up.y below this: start killing roll (two-wheel tip). */
const ROLL_SUPPORT = 0.94;
/** Max roll rate (rad/s) before hard clamp. */
const ROLL_RATE_LIMIT = 1.05;

/**
 * Auto gearbox / differential torque multiply.
 * Mild low-gear help on grades without making flat launch twitchy.
 * @param {number} speed
 * @param {number} climb
 */
function autoGearRatio(speed, climb) {
  const abs = Math.abs(speed);
  let ratio = 1;
  if (climb > 0.06) {
    if (abs < 3) ratio = 1.55;
    else if (abs < 8) ratio = 1.28;
    else if (abs < 16) ratio = 1.12;
    ratio *= 1 + Math.min(0.35, climb * 1.6);
  } else if (abs < 2) {
    ratio = 1.12;
  }
  return ratio;
}
const OVERTURN = 0.62;
const MOVABLE_SLOW = 0.8;
const MOVABLE_DRAG = 0.99;
const IMPACT_SPEED = 2.2;
const IMPACT_COOLDOWN = 0.28;
const STILL_SPEED = 0.05;
const STILL_ANGULAR_SPEED = 0.05;
const MAX_REST_JITTER_SPEED = 0.25;
const MAX_REST_JITTER_ANGULAR_SPEED = 0.15;
const RECOVERY_BUMP = 0.12;

function sameVector(a, b) {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function yawRotation(yaw = 0) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

function chassisCollider(RAPIER, chassis, radius) {
  const { halfWidth, halfHeight, halfLength, centerOffsetY, density, friction } = chassis;
  const belly = -halfHeight + Math.min(radius * 0.28, halfHeight * 0.35);
  const rise = Math.min(radius * 0.45, halfHeight * 0.5);
  const inset = Math.min(radius * 1.6, halfLength * 0.26);
  const vertices = [];
  // Keep tyre height and bumper reach. Give the underbody more clearance over
  // crests and bevel both overhangs so they do not lever the wheels off the ground.
  for (const x of [-halfWidth, halfWidth]) {
    for (const end of [-1, 1]) {
      vertices.push(
        x, halfHeight, end * halfLength,
        x, belly + rise, end * halfLength,
        x, belly, end * (halfLength - inset),
      );
    }
  }
  const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(vertices))
    ?? RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight, halfLength);
  return hull
    .setTranslation(0, centerOffsetY, 0)
    .setMass(8 * halfWidth * halfHeight * halfLength * density)
    .setFriction(friction)
    .setRestitution(0.02)
    .setCollisionGroups(TRUCK_GROUPS);
}

export class VehiclePhysics {
  constructor(physics, spec = {}) {
    const { RAPIER, world } = physics;
    const chassis = spec.chassis ?? CHASSIS;
    const spawn = spec.spawn ?? SPAWN;
    const layout = spec.layout ?? WHEEL_LAYOUT;
    const radius = spec.radius ?? WHEELS.radius;
    const restLength = spec.restLength ?? WHEELS.restLength;

    this.physics = physics;
    this.layout = layout;
    this.radius = radius;
    this.restLength = restLength;
    this.spawn = spawn;
    this.speed = 0;
    this.handbrake = false;
    this.braking = false;
    this.steer = 0;
    this.prevSteer = 0;
    this.cruise = null;
    this.suspension = layout.map(() => restLength);
    this.spin = layout.map(() => 0);
    this.wheelSteer = layout.map(() => 0);
    this.prevSuspension = [...this.suspension];
    this.prevSpin = [...this.spin];
    this.prevWheelSteer = [...this.wheelSteer];

    this.prevPos = new THREE.Vector3(spawn.x, spawn.y, spawn.z);
    this.currPos = this.prevPos.clone();
    this.prevQuat = new THREE.Quaternion();
    this.currQuat = new THREE.Quaternion();
    this.stopPosition = this.prevPos.clone();
    this.stopRotation = this.prevQuat.clone();
    this.previousStepDt = 0;
    this.restMotion = null;
    this.gradeQuat = new THREE.Quaternion();
    this.forward = new THREE.Vector3();
    this.rightAxis = new THREE.Vector3();
    this.upAxis = new THREE.Vector3(0, 1, 0);
    this.uprightQuat = new THREE.Quaternion();
    this.movableTouching = new Set();
    this.movableSeen = new Set();
    this.solidTouching = new Set();
    this.solidSeen = new Set();
    this.impactCool = 0;
    this.onSolidImpact = null;

    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setRotation(yawRotation(spawn.yaw))
        .setLinearDamping(chassis.linearDamping)
        .setAngularDamping(chassis.angularDamping)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    this.body.setDominanceGroup(1);

    this.chassis = world.createCollider(chassisCollider(RAPIER, chassis, radius), this.body);
    const playerHull = spec.playerHull ?? chassis;
    this.playerHull = world.createCollider(
      RAPIER.ColliderDesc.cuboid(playerHull.halfWidth, playerHull.halfHeight, playerHull.halfLength)
        .setTranslation(playerHull.centerOffsetX ?? 0, playerHull.centerOffsetY, playerHull.centerOffsetZ ?? 0)
        .setCollisionGroups(TRUCK_PLAYER_HULL_GROUPS)
        .setSolverGroups(0)
        .setDensity(0),
      this.body,
    );

    this.vehicle = world.createVehicleController(this.body);
    this.vehicle.indexUpAxis = 1;
    this.vehicle.setIndexForwardAxis = 2;

    const direction = { x: 0, y: -1, z: 0 };
    const axle = { x: -1, y: 0, z: 0 };
    this.layout.forEach((point, index) => {
      this.vehicle.addWheel(point, direction, axle, restLength, radius);
      this.vehicle.setWheelSuspensionStiffness(index, WHEELS.stiffness);
      this.vehicle.setWheelSuspensionCompression(index, WHEELS.compression);
      this.vehicle.setWheelSuspensionRelaxation(index, WHEELS.relaxation);
      this.vehicle.setWheelMaxSuspensionTravel(index, WHEELS.maxTravel);
      this.vehicle.setWheelMaxSuspensionForce(index, WHEELS.maxForce);
      this.vehicle.setWheelFrictionSlip(index, WHEELS.frictionSlip);
      this.vehicle.setWheelSideFrictionStiffness(index, WHEELS.sideFriction);
    });
  }

  driveForce(target, climb, along) {
    const mass = this.body.mass();
    const drag = this.body.linearDamping() * mass * target;
    const rolling = mass * 0.28;
    const urgency = (target - along) / Math.max(target, 1);
    const grade = mass * 9.81 * Math.max(climb, 0);
    const total = drag + rolling + grade + mass * 4.6 * urgency;
    return (Math.max(total, 0) / DRIVE_SHARE) * autoGearRatio(along, climb);
  }

  nosePitch() {
    const rotation = this.body.rotation();
    this.gradeQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    this.forward.set(0, 0, 1).applyQuaternion(this.gradeQuat);
    return this.forward.y;
  }

  get flipped() {
    const q = this.currQuat;
    const up = 1 - 2 * (q.x * q.x + q.z * q.z);
    return up < 0.32;
  }

  step(dt, input) {
    this.stopPosition.copy(this.prevPos);
    this.stopRotation.copy(this.prevQuat);
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.prevSteer = this.steer;
    this.copyWheelFrame();

    const speed = this.vehicle.currentVehicleSpeed();
    this.speed = speed;
    const gear = input.gear === 'P' || input.gear === 'R' || input.gear === 'N' || input.gear === 'D'
      ? input.gear
      : 'N';
    // Park uses the existing rear-wheel park-brake path.
    const parked = gear === 'P' || !!input.handbrake;
    this.handbrake = parked;
    const powered = input.engine !== false;
    const inDrive = gear === 'D';
    const inReverse = gear === 'R';
    const inNeutral = gear === 'N';

    const speedFactor = Math.max(0.2, Math.min(1, Number(input.loadSpeedFactor) || 1));
    const accelFactor = Math.max(0.2, Math.min(1, Number(input.loadAccelFactor) || 1));
    const brakeFactor = Math.max(0.35, Math.min(1, Number(input.loadBrakeFactor) || 1));
    const flatMax = FLAT_MAX * speedFactor;
    const reverseMax = REVERSE_MAX * Math.max(0.35, Math.min(1, 0.55 + 0.45 * speedFactor));

    const analogSteer = typeof input.steer === 'number' && Number.isFinite(input.steer);
    const steerInput = analogSteer
      ? Math.max(-1, Math.min(1, input.steer))
      : (input.right ? 1 : 0) - (input.left ? 1 : 0);
    // A parked truck can retain a small measured speed. At rest, allow the full steering angle.
    const steeringSpeed = this.isStationary() ? 0 : speed;
    const speedScale = 1 - Math.min(Math.abs(steeringSpeed) / (flatMax / 0.62), 0.62);
    const targetSteer = -steerInput * MAX_STEER_ANGLE * speedScale;
    this.steer += (targetSteer - this.steer) * (1 - Math.exp(-5.5 * dt));

    const pitch = this.nosePitch();
    // Use the commanded direction for grade compensation, even during rollback.
    const climbing = pitch;
    const reverseClimb = -pitch;
    const desired = Math.min(flatMax * 1.9, Math.max(3.8, flatMax * (1 - GRADE_EFFECT * climbing)));
    const reverseLimit = Math.min(reverseMax, Math.max(2.4, reverseMax * (1 - GRADE_EFFECT * reverseClimb)));
    const descending = climbing < -0.02;

    const throttleAmt = typeof input.throttle === 'number' && Number.isFinite(input.throttle)
      ? Math.max(0, Math.min(1, input.throttle))
      : (input.accelerate ? 1 : 0);
    const brakeAmt = typeof input.brakeAxis === 'number' && Number.isFinite(input.brakeAxis)
      ? Math.max(0, Math.min(1, input.brakeAxis))
      : (input.brake ? 1 : 0);
    const accelerating = throttleAmt > DRIVE_THROTTLE_DEADZONE;
    const reversePower = !!input.reverse && !accelerating;
    const brakingHard = brakeAmt > 0.05;
    // At low speeds let the engine counter rollback. At higher speeds use the
    // service brakes first, with enough force to slow the truck on a slope.
    const directionBrake = powered && ((inReverse && reversePower && speed > DIRECTION_BRAKE_SPEED)
      || (inDrive && accelerating && speed < -DIRECTION_BRAKE_SPEED));
    this.braking = !parked && (brakingHard || directionBrake);

    let drive = 0;
    let overspeed = 0;
    const cruising = this.cruise != null && powered && !parked && !this.braking && !inNeutral;
    if (cruising) {
      const target = this.cruise;
      const gap = target - speed;
      if (gap > 0.2) {
        const ahead = target >= 0;
        const climb = ahead ? pitch : reverseClimb;
        const along = ahead ? Math.max(speed, 0) : Math.max(-speed, 0);
        drive = this.driveForce(Math.max(Math.abs(target), 1), climb, along);
        if (climb > 0) drive *= CLIMB_POWER;
        if (!ahead) drive = -drive;
      } else if (gap < -0.35) {
        overspeed = Math.min(-gap * 18, 58);
      }
    } else if (powered && inDrive && !parked && !this.braking && accelerating && speed < desired) {
      drive = this.driveForce(desired, climbing, Math.max(speed, 0)) * throttleAmt * accelFactor;
      if (climbing > 0) drive *= CLIMB_POWER;
    } else if (powered && inReverse && !parked && !this.braking && reversePower && speed > -reverseLimit) {
      drive = -this.driveForce(reverseLimit, reverseClimb, Math.max(-speed, 0)) * accelFactor;
      if (reverseClimb > 0) drive *= CLIMB_POWER;
    }

    if (!cruising && powered && inDrive && accelerating && !descending && speed > desired + 0.35) {
      overspeed = Math.min((speed - desired) * 18, 58);
    }
    if (inReverse && -speed > reverseMax + 0.35) {
      overspeed = Math.max(overspeed, Math.min((-speed - reverseMax) * 18, 58));
    }

    // Engaged D/R: transmission hold — stop opposite roll and settle to zero when coasting out.
    let gearHold = 0;
    const gearEngaged = inDrive || inReverse;
    const gearThrottle = inDrive ? accelerating : reversePower;
    if (gearEngaged && !parked && !gearThrottle && !brakingHard) {
      const wrongWay = inDrive ? speed < -0.12 : speed > 0.12;
      const settling = Math.abs(speed) < 0.55;
      if (wrongWay) gearHold = 62;
      else if (settling) gearHold = 48;
    }

    // Use stronger front drive on steep ground. At low speed, redirect some
    // torque from hanging wheels to the wheels that still have grip.
    const climbingHard = Math.abs(pitch) > 0.08;
    const frontDrive = climbingHard ? 0.7 : 0.4;
    let tractionTransfer = 1;
    if (drive !== 0 && Math.abs(speed) < TRACTION_ASSIST_SPEED) {
      let totalWeight = 0;
      let supportedWeight = 0;
      for (let index = 0; index < this.layout.length; index += 1) {
        const weight = index < 2 ? frontDrive : 1;
        totalWeight += weight;
        if (this.vehicle.wheelIsInContact(index)) supportedWeight += weight;
      }
      if (supportedWeight > 0) {
        const scale = Math.min(MAX_TRACTION_TRANSFER, totalWeight / supportedWeight);
        tractionTransfer += (scale - 1) * (1 - Math.abs(speed) / TRACTION_ASSIST_SPEED);
      }
    }

    for (let index = 0; index < this.layout.length; index += 1) {
      const rear = index >= 2;
      const transfer = tractionTransfer > 1 && this.vehicle.wheelIsInContact(index) ? tractionTransfer : 1;
      this.vehicle.setWheelEngineForce(index, drive * (rear ? 1 : frontDrive) * transfer);
      this.vehicle.setWheelSteering(index, index < 2 ? this.steer : 0);

      let brake = overspeed;
      if (parked && rear) brake = Math.max(brake, 90);
      else if (gearHold > 0) brake = Math.max(brake, gearHold);
      else if (this.braking) {
        brake = Math.max(brake, 58 * (directionBrake ? 1 : Math.max(brakeAmt, 0.35)) * brakeFactor);
      }
      this.vehicle.setWheelBrake(index, brake);
      this.vehicle.setWheelFrictionSlip(
        index,
        parked && rear ? WHEELS.handbrakeSlip : WHEELS.frictionSlip,
      );
    }

    this.vehicle.updateVehicle(
      dt,
      undefined,
      undefined,
      (collider) => {
        const groups = collider.collisionGroups();
        if (groups === PLAYER_GROUPS || groups === TRUCK_PLAYER_HULL_GROUPS) return false;
        const parent = collider.parent();
        if (!parent) return true;
        if (parent.handle === this.body.handle) return false;
        if (isMovableHandle(parent.handle)) return false;
        const entry = materialRegistry.bodies.get(parent.handle);
        if (entry?.tags?.has(WorldTag.RIDABLE)) return false;
        return true;
      },
    );
    const before = this.body.linvel();
    const preX = before.x;
    const preY = before.y;
    const preZ = before.z;
    const beforePose = this.body.translation();
    const preTy = beforePose.y;
    this.physics.step();
    this.absorbMovableHits(preX, preY, preZ, preTy);
    this.detectSolidImpacts(dt, Math.hypot(preX, preZ));
    this.dampenDrivePitch();
    this.dampenSideRoll();
    this.keepUpright();
    this.containInWorld();
    // Engaged gear at rest: kill residual creep without fighting active throttle.
    if (gearEngaged && !parked && !gearThrottle && !brakingHard) {
      const afterSpeed = this.vehicle.currentVehicleSpeed();
      if (Math.abs(afterSpeed) < 0.35) {
        const v = this.body.linvel();
        this.body.setLinvel({ x: 0, y: v.y, z: 0 }, true);
        this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
    this.readChassis();
    this.updateRestMotion(dt);
    this.readWheels();
  }

  updateRestMotion(dt) {
    const span = dt + this.previousStepDt;
    const hasTwoSteps = this.previousStepDt > 0;
    this.previousStepDt = dt;
    this.restMotion = null;
    // Grounded suspension can oscillate from one step to the next without
    // carrying the truck anywhere. Check net chassis motion across both steps.
    if (!hasTwoSteps
      || this.currPos.distanceToSquared(this.stopPosition) > (STILL_SPEED * span) ** 2
      || this.currQuat.angleTo(this.stopRotation) > STILL_ANGULAR_SPEED * span) return;

    const frontSupported = this.layout.some((_, i) => i < 2 && this.vehicle.wheelIsInContact(i));
    const rearSupported = this.layout.some((_, i) => i >= 2 && this.vehicle.wheelIsInContact(i));
    if (!frontSupported || !rearSupported) return;

    const linear = this.body.linvel();
    const angular = this.body.angvel();
    if (Math.hypot(linear.x, linear.y, linear.z) <= MAX_REST_JITTER_SPEED
      && Math.hypot(angular.x, angular.y, angular.z) <= MAX_REST_JITTER_ANGULAR_SPEED) {
      this.restMotion = { linear, angular };
    }
  }

  isStationary() {
    const linear = this.body.linvel();
    const angular = this.body.angvel();
    if (Math.hypot(linear.x, linear.y, linear.z) <= STILL_SPEED
      && Math.hypot(angular.x, angular.y, angular.z) <= STILL_ANGULAR_SPEED) return true;

    // An impulse between steps invalidates an otherwise settled sample.
    return !!this.restMotion
      && sameVector(linear, this.restMotion.linear)
      && sameVector(angular, this.restMotion.angular)
      && sameVector(this.body.translation(), this.currPos);
  }

  /**
   * Soft world fence: stay on the heightfield and clear of edge walls.
   * Stops centre-axis spin / dead input when jammed into the skirt barrier.
   */
  containInWorld() {
    const bounds = terrainBounds();
    const minX = bounds.minX + WORLD_EDGE_INSET;
    const maxX = bounds.maxX - WORLD_EDGE_INSET;
    const minZ = bounds.minZ + WORLD_EDGE_INSET;
    const maxZ = bounds.maxZ - WORLD_EDGE_INSET;
    const pose = this.body.translation();
    let x = pose.x;
    let z = pose.z;
    let hitEdge = false;
    if (x < minX) {
      x = minX;
      hitEdge = true;
    } else if (x > maxX) {
      x = maxX;
      hitEdge = true;
    }
    if (z < minZ) {
      z = minZ;
      hitEdge = true;
    } else if (z > maxZ) {
      z = maxZ;
      hitEdge = true;
    }

    const ang = this.body.angvel();
    const spinning = Math.abs(ang.y) > EDGE_SPIN_YAW;
    if (!hitEdge && !spinning) return;

    if (hitEdge) {
      this.body.setTranslation({ x, y: pose.y, z }, true);
      const vel = this.body.linvel();
      let vx = vel.x;
      let vz = vel.z;
      if (x <= minX && vx < 0) vx = 0;
      if (x >= maxX && vx > 0) vx = 0;
      if (z <= minZ && vz < 0) vz = 0;
      if (z >= maxZ && vz > 0) vz = 0;
      this.body.setLinvel({ x: vx, y: Math.min(vel.y, 0), z: vz }, true);
    }

    if (hitEdge || spinning) {
      this.body.setAngvel({
        x: ang.x * 0.15,
        y: ang.y * (spinning ? 0.12 : 0.35),
        z: ang.z * 0.15,
      }, true);
      this.steer *= 0.5;
    }
  }

  /**
   * Soften throttle/brake wheelie without locking the chassis against the ground.
   */
  dampenDrivePitch() {
    const rotation = this.body.rotation();
    this.gradeQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    this.rightAxis.set(1, 0, 0).applyQuaternion(this.gradeQuat);
    this.forward.set(0, 0, 1).applyQuaternion(this.gradeQuat);
    const grade = Math.abs(this.forward.y);
    if (grade > 0.2) return;
    const ang = this.body.angvel();
    const pitchRate = ang.x * this.rightAxis.x + ang.y * this.rightAxis.y + ang.z * this.rightAxis.z;
    if (Math.abs(pitchRate) < 0.35) return;
    const kill = pitchRate * 0.35;
    this.body.setAngvel({
      x: ang.x - this.rightAxis.x * kill,
      y: ang.y - this.rightAxis.y * kill,
      z: ang.z - this.rightAxis.z * kill,
    }, true);
  }

  /**
   * Resist rolling onto two wheels on road banks / dune shoulders.
   */
  dampenSideRoll() {
    const rotation = this.body.rotation();
    this.gradeQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    this.upAxis.set(0, 1, 0);
    this.forward.set(0, 1, 0).applyQuaternion(this.gradeQuat);
    const upY = this.forward.y;
    if (upY >= ROLL_SUPPORT) return;
    this.forward.set(0, 0, 1).applyQuaternion(this.gradeQuat);
    const ang = this.body.angvel();
    const rollRate = ang.x * this.forward.x + ang.y * this.forward.y + ang.z * this.forward.z;
    const lean = Math.max(0, ROLL_SUPPORT - upY);
    const kill = rollRate * (0.4 + lean * 1.8);
    let ax = ang.x - this.forward.x * kill;
    let ay = ang.y - this.forward.y * kill;
    let az = ang.z - this.forward.z * kill;
    const nextRoll = ax * this.forward.x + ay * this.forward.y + az * this.forward.z;
    if (Math.abs(nextRoll) > ROLL_RATE_LIMIT) {
      const scale = ROLL_RATE_LIMIT / Math.abs(nextRoll);
      const keep = nextRoll * scale;
      const trim = nextRoll - keep;
      ax -= this.forward.x * trim;
      ay -= this.forward.y * trim;
      az -= this.forward.z * trim;
    }
    this.body.setAngvel({ x: ax, y: ay, z: az }, true);
  }

  detectSolidImpacts(dt, speed) {
    this.impactCool = Math.max(0, this.impactCool - dt);
    const { RAPIER } = this.physics;
    const seen = this.solidSeen;
    seen.clear();
    let fresh = false;
    this.physics.world.contactPairsWith(this.chassis, (other) => {
      if (isTerrainCollider(other, RAPIER)) return;
      const parent = other.parent();
      if (parent && isDummyHandle(parent.handle)) return;
      if (parent) {
        const classified = materialRegistry.classify(parent);
        // Road / pad slabs under the truck must not spam crash SFX.
        if (classified.materialId === 'tarmac') return;
        // Soft plants tip via absorbMovableHits; skip their crash SFX.
        if (isMovableHandle(parent.handle) && classified.materialId === 'vegetation') return;
      }
      const key = other.handle;
      if (!this.solidTouching.has(key)) fresh = true;
      seen.add(key);
    });
    const hold = this.solidTouching;
    this.solidTouching = seen;
    this.solidSeen = hold;
    if (!fresh || speed < IMPACT_SPEED || this.impactCool > 0) return;
    this.impactCool = IMPACT_COOLDOWN;
    this.onSolidImpact?.();
  }

  absorbMovableHits(preX, preY, preZ, preTy) {
    const seen = this.movableSeen;
    seen.clear();
    const freshBodies = [];
    const touching = [];
    const dummyHits = [];
    this.physics.world.contactPairsWith(this.chassis, (other) => {
      const parent = other.parent();
      if (!parent) return;
      if (isDummyHandle(parent.handle)) {
        dummyHits.push(parent);
        return;
      }
      if (!isMovableHandle(parent.handle)) return;
      if (!this.movableTouching.has(parent.handle)) freshBodies.push(parent);
      if (!seen.has(parent.handle)) touching.push(parent);
      seen.add(parent.handle);
    });

    const rotation = this.body.rotation();
    this.gradeQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    this.forward.set(0, 0, 1).applyQuaternion(this.gradeQuat);
    const flat = Math.hypot(this.forward.x, this.forward.z) || 1;
    const nx = this.forward.x / flat;
    const nz = this.forward.z / flat;
    const travel = Math.hypot(preX, preZ);
    const dirX = travel > 0.4 ? preX / travel : nx;
    const dirZ = travel > 0.4 ? preZ / travel : nz;
    for (const body of dummyHits) {
      if (swingDummy(body, dirX, dirZ)) noteRangeHit();
    }

    const hold = this.movableTouching;
    this.movableTouching = seen;
    this.movableSeen = hold;
    if (!seen.size) return;

    const truckPos = this.body.translation();
    for (const body of touching) {
      const plant = body.translation();
      const size = getMovableSize(body.handle);
      const mat = materialRegistry.classify(body).materialId;
      // Scripted tip is for plants and metal fence panels. Rocks use the physics response.
      const tipPlant = mat === 'vegetation';
      const tipPanel = mat === 'metal';
      // Footprint radius + truck half-length margin (contact already required).
      // Long fence panels use the tighter reach: the wide reach tipped a panel from
      // several metres away, like a distant cactus fall.
      let reach = size
        ? Math.max(size.x, size.z) * 0.5 + 2.6
        : 2.8;
      if (tipPanel) {
        reach = size
          ? Math.max(size.x, size.z) * 0.35 + 1.35
          : 2.2;
      }
      const dx = plant.x - truckPos.x;
      const dz = plant.z - truckPos.z;
      if (freshBodies.includes(body) && isTruckMovableHandle(body.handle)) unlockMovable(body);
      if (!isTruckMovableHandle(body.handle)) continue;
      if (!(tipPlant || tipPanel) || (dx * dx + dz * dz) > reach * reach) continue;
      knockMovable(body, dirX, dirZ);
    }
    const fresh = freshBodies.length;
    const preAlong = preX * nx + preZ * nz;
    const keep = fresh > 0
      ? Math.pow(MOVABLE_SLOW, Math.min(fresh, 3))
      : MOVABLE_DRAG;
    const along = preAlong * keep;
    const vx = preX - preAlong * nx + along * nx;
    const vz = preZ - preAlong * nz + along * nz;
    this.body.setLinvel({ x: vx, y: Math.min(preY, 0), z: vz }, true);
    const ang = this.body.angvel();
    this.body.setAngvel({ x: ang.x * 0.25, y: ang.y, z: ang.z * 0.25 }, true);
    const pose = this.body.translation();
    const px = pose.x;
    const pz = pose.z;
    if (pose.y > preTy + 0.02) {
      this.body.setTranslation({ x: px, y: preTy, z: pz }, true);
    }
  }

  keepUpright() {
    const rotation = this.body.rotation();
    this.gradeQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
    this.forward.set(0, 1, 0).applyQuaternion(this.gradeQuat);
    const ang = this.body.angvel();
    this.upAxis.set(0, 1, 0);
    if (this.forward.y < OVERTURN) {
      this.forward.set(0, 0, 1).applyQuaternion(this.gradeQuat);
      const yaw = Math.atan2(this.forward.x, this.forward.z);
      this.uprightQuat.setFromAxisAngle(this.upAxis, yaw);
      this.gradeQuat.slerp(this.uprightQuat, 0.55);
      this.body.setRotation({
        x: this.gradeQuat.x,
        y: this.gradeQuat.y,
        z: this.gradeQuat.z,
        w: this.gradeQuat.w,
      }, true);
      this.body.setAngvel({ x: ang.x * 0.15, y: ang.y * 0.5, z: ang.z * 0.15 }, true);
      return;
    }
    if (this.forward.y > 0.9) return;
    const planar = Math.hypot(ang.x, ang.z);
    if (planar > TIP_LIMIT) {
      const scale = TIP_LIMIT / planar;
      this.body.setAngvel({ x: ang.x * scale, y: ang.y, z: ang.z * scale }, true);
    }
  }

  readChassis() {
    const translation = this.body.translation();
    this.currPos.set(translation.x, translation.y, translation.z);
    const rotation = this.body.rotation();
    this.currQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
  }

  readWheels() {
    for (let index = 0; index < this.layout.length; index += 1) {
      this.suspension[index] = this.vehicle.wheelSuspensionLength(index) ?? this.restLength;
      this.spin[index] = this.vehicle.wheelRotation(index) ?? 0;
      this.wheelSteer[index] = this.vehicle.wheelSteering(index) ?? 0;
    }
  }

  copyWheelFrame() {
    for (let index = 0; index < this.layout.length; index += 1) {
      this.prevSuspension[index] = this.suspension[index];
      this.prevSpin[index] = this.spin[index];
      this.prevWheelSteer[index] = this.wheelSteer[index];
    }
  }

  snapInterpolation() {
    this.readChassis();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.previousStepDt = 0;
    this.restMotion = null;
    this.prevSteer = this.steer;
    this.readWheels();
    this.copyWheelFrame();
  }

  applyTransform(object, alpha) {
    object.position.lerpVectors(this.prevPos, this.currPos, alpha);
    object.quaternion.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
  }

  place(position, rotation) {
    this.body.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
    this.body.setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.speed = 0;
    this.snapInterpolation();
  }

  /**
   * Chassis body Y so the current suspension lengths put the wheels on the terrain.
   * @param {number} x
   * @param {number} z
   */
  chassisYOnTerrain(x, z) {
    const ground = terrainHeight(x, z);
    const n = this.layout.length || 1;
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      const connY = this.layout[i].y;
      const susp = Number.isFinite(this.suspension[i]) ? this.suspension[i] : this.restLength;
      sum += ground - connY + susp + this.radius;
    }
    return sum / n;
  }

  /**
   * Teleport onto the ground at rest — no elevated drop-in.
   * @param {number} x
   * @param {number} z
   * @param {number} [yaw]
   */
  placeOnGround(x, z, yaw = 0) {
    const half = Number.isFinite(yaw) ? yaw * 0.5 : 0;
    const y = this.chassisYOnTerrain(x, z);
    this.place(
      { x, y, z },
      { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) },
    );
  }

  halt() {
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.speed = 0;
    this.snapInterpolation();
  }

  toggleCruise() {
    if (this.cruise != null) {
      this.cruise = null;
      return;
    }
    const speed = this.vehicle.currentVehicleSpeed();
    if (Math.abs(speed) < 0.9) return;
    const limit = speed >= 0 ? FLAT_MAX : REVERSE_MAX;
    this.cruise = Math.sign(speed) * Math.min(Math.abs(speed), limit);
  }

  /** Unladen flat top speed (m/s) for HUD / audio helpers. */
  get flatMaxMps() {
    return FLAT_MAX;
  }

  /** Right an overturned truck, or give a stopped, upright truck a small nudge. */
  right(reverse = false) {
    const rotation = this.body.rotation();
    const qx = rotation.x;
    const qy = rotation.y;
    const qz = rotation.z;
    const qw = rotation.w;
    const up = 1 - 2 * (qx * qx + qz * qz);
    this.gradeQuat.set(qx, qy, qz, qw);
    this.forward.set(0, 0, 1).applyQuaternion(this.gradeQuat);
    if (up > 0.55) {
      this.bumpToRecover(reverse);
      return;
    }

    const yaw = Math.hypot(this.forward.x, this.forward.z) > 0.25
      ? Math.atan2(this.forward.x, this.forward.z)
      : Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz));
    this.uprightQuat.setFromAxisAngle(this.upAxis, yaw);
    const translation = this.body.translation();
    const tx = translation.x;
    const ty = translation.y;
    const tz = translation.z;
    const ground = this.chassisYOnTerrain(tx, tz);
    this.body.setTranslation({ x: tx, y: Math.max(ty, ground), z: tz }, true);
    this.body.setRotation({
      x: this.uprightQuat.x,
      y: this.uprightQuat.y,
      z: this.uprightQuat.z,
      w: this.uprightQuat.w,
    }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.snapInterpolation();
  }

  bumpToRecover(reverse) {
    if (!this.isStationary()) return;

    const { world, RAPIER } = this.physics;
    const onWheels = this.previousStepDt > 0
      && this.layout.some((_, i) => this.vehicle.wheelIsInContact(i));
    // A truck can be supported by its chassis even when every wheel is hanging.
    const supported = onWheels || world.castShape(
      this.chassis.translation(),
      this.chassis.rotation(),
      { x: 0, y: -1, z: 0 },
      this.chassis.shape,
      0,
      0.06,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      TRUCK_GROUPS,
      undefined,
      this.body,
    );
    const gravity = -world.gravity.y;
    if (!supported || !(gravity > 0)) return;

    const liftSpeed = Math.sqrt(2 * gravity * RECOVERY_BUMP);
    // Aim for the same short horizontal travel during the hop. The physics
    // solver can stop the nudge against obstacles, without changing the pose directly.
    const pushSpeed = RECOVERY_BUMP * gravity / (2 * liftSpeed);
    const mass = this.body.mass();
    const direction = reverse ? -1 : 1;
    this.forward.setY(0).normalize().multiplyScalar(pushSpeed * mass * direction);
    this.body.applyImpulse({ x: this.forward.x, y: liftSpeed * mass, z: this.forward.z }, true);
  }

  reset() {
    const rotation = yawRotation(this.spawn.yaw);
    this.body.setTranslation({ x: this.spawn.x, y: this.spawn.y, z: this.spawn.z }, true);
    this.body.setRotation(rotation, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.speed = 0;
    this.cruise = null;
    this.snapInterpolation();
  }
}
