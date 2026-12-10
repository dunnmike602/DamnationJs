import * as THREE from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';
import { CHASSIS, SPAWN, WHEEL_LAYOUT, WHEELS } from './Suspension.js';
import { isDummyHandle, swingDummy } from '../world/dummyTargets.js';
import { noteRangeHit } from '../world/fortSableRange.js';
import { TRUCK_GROUPS, isMovableHandle, knockMovable } from '../world/movable.js';

const MPH_TO_MPS = 0.44704;
export const FLAT_MAX = 55 * MPH_TO_MPS;
const REVERSE_MAX = 20 * MPH_TO_MPS;
const GRADE_EFFECT = 4.2;
const DRIVE_SHARE = 4.8;
const CLIMB_POWER = 1.2;
const TIP_LIMIT = 2.4;
const OVERTURN = 0.62;
const MOVABLE_SLOW = 0.8;
const MOVABLE_DRAG = 0.99;
const IMPACT_SPEED = 2.2;
const IMPACT_COOLDOWN = 0.28;

function yawRotation(yaw = 0) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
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
    this.restLength = restLength;
    this.spawn = spawn;
    this.speed = 0;
    this.handbrake = false;
    this.braking = false;
    this.steer = 0;
    this.cruise = null;
    this.suspension = layout.map(() => restLength);
    this.spin = layout.map(() => 0);
    this.wheelSteer = layout.map(() => 0);

    this.prevPos = new THREE.Vector3(spawn.x, spawn.y, spawn.z);
    this.currPos = this.prevPos.clone();
    this.prevQuat = new THREE.Quaternion();
    this.currQuat = new THREE.Quaternion();
    this.gradeQuat = new THREE.Quaternion();
    this.forward = new THREE.Vector3();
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

    this.chassis = world.createCollider(
      RAPIER.ColliderDesc.cuboid(chassis.halfWidth, chassis.halfHeight, chassis.halfLength)
        .setTranslation(0, chassis.centerOffsetY, 0)
        .setDensity(chassis.density)
        .setFriction(chassis.friction)
        .setRestitution(0.02)
        .setCollisionGroups(TRUCK_GROUPS),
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
    const rolling = mass * 0.3;
    const urgency = (target - along) / target;
    const grade = mass * 9.81 * climb;
    const total = drag + rolling + grade + mass * 4.5 * urgency;
    return Math.max(total, 0) / DRIVE_SHARE;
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
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);

    const speed = this.vehicle.currentVehicleSpeed();
    this.speed = speed;
    this.handbrake = input.handbrake;
    const powered = input.engine !== false;
    const reverseBrake = powered && input.reverse && !input.accelerate && speed > 1.2 && !input.handbrake;
    this.braking = (input.brake && Math.abs(speed) > 1.1 && !input.handbrake) || reverseBrake;

    const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const speedScale = 1 - Math.min(Math.abs(speed) / (FLAT_MAX / 0.62), 0.62);
    const targetSteer = -steerInput * 0.4 * speedScale;
    this.steer += (targetSteer - this.steer) * (1 - Math.exp(-8 * dt));

    const pitch = this.nosePitch();
    const climbing = speed < -0.4 ? -pitch : pitch;
    const reverseClimb = -pitch;
    const desired = Math.min(FLAT_MAX * 1.9, Math.max(3.5, FLAT_MAX * (1 - GRADE_EFFECT * climbing)));
    const reverseLimit = Math.min(REVERSE_MAX, Math.max(2.2, REVERSE_MAX * (1 - GRADE_EFFECT * reverseClimb)));
    const descending = climbing < -0.02;

    let drive = 0;
    let overspeed = 0;
    const cruising = this.cruise != null && powered && !input.handbrake && !this.braking;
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
    } else if (powered && !input.handbrake && !this.braking && input.accelerate && speed < desired) {
      drive = this.driveForce(desired, climbing, Math.max(speed, 0));
      if (climbing > 0) drive *= CLIMB_POWER;
    } else if (powered && !input.handbrake && !this.braking && input.reverse && !input.accelerate && speed <= 1.2 && speed > -reverseLimit) {
      drive = -this.driveForce(reverseLimit, reverseClimb, Math.max(-speed, 0));
      if (reverseClimb > 0) drive *= CLIMB_POWER;
    }

    if (!cruising && powered && input.accelerate && !descending && speed > desired + 0.35) {
      overspeed = Math.min((speed - desired) * 18, 58);
    }
    if (-speed > REVERSE_MAX + 0.35) {
      overspeed = Math.max(overspeed, Math.min((-speed - REVERSE_MAX) * 18, 58));
    }

    for (let index = 0; index < this.layout.length; index += 1) {
      const rear = index >= 2;
      this.vehicle.setWheelEngineForce(index, drive * (rear ? 1 : 0.4));
      this.vehicle.setWheelSteering(index, index < 2 ? this.steer : 0);

      let brake = overspeed;
      if (input.handbrake && rear) brake = Math.max(brake, 90);
      else if (this.braking) brake = Math.max(brake, 58);
      this.vehicle.setWheelBrake(index, brake);
      this.vehicle.setWheelFrictionSlip(
        index,
        input.handbrake && rear ? WHEELS.handbrakeSlip : WHEELS.frictionSlip,
      );
    }

    this.vehicle.updateVehicle(
      dt,
      undefined,
      undefined,
      (collider) => {
        if (collider.handle === this.chassis.handle) return false;
        const parent = collider.parent();
        return !parent || !isMovableHandle(parent.handle);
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
    this.keepUpright();
    this.readChassis();
    this.readWheels();
  }

  detectSolidImpacts(dt, speed) {
    this.impactCool = Math.max(0, this.impactCool - dt);
    const { RAPIER } = this.physics;
    const seen = this.solidSeen;
    seen.clear();
    let fresh = false;
    this.physics.world.contactPairsWith(this.chassis, (other) => {
      if (other.shapeType() === RAPIER.ShapeType.HeightField) return;
      const parent = other.parent();
      if (parent && isDummyHandle(parent.handle)) return;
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

    for (const body of touching) knockMovable(body, dirX, dirZ);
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
      this.body.setAngvel({ x: ang.x * 0.15, y: ang.y, z: ang.z * 0.15 }, true);
      return;
    }
    if (this.forward.y > 0.84) return;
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

  snapInterpolation() {
    this.readChassis();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.readWheels();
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

  right() {
    const rotation = this.body.rotation();
    const qx = rotation.x;
    const qy = rotation.y;
    const qz = rotation.z;
    const qw = rotation.w;
    const up = 1 - 2 * (qx * qx + qz * qz);
    if (up > 0.55) return;
    this.gradeQuat.set(qx, qy, qz, qw);
    this.forward.set(0, 0, 1).applyQuaternion(this.gradeQuat);
    const yaw = Math.hypot(this.forward.x, this.forward.z) > 0.25
      ? Math.atan2(this.forward.x, this.forward.z)
      : Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz));
    this.uprightQuat.setFromAxisAngle(this.upAxis, yaw);
    const translation = this.body.translation();
    const tx = translation.x;
    const ty = translation.y;
    const tz = translation.z;
    const ground = terrainHeight(tx, tz) + WHEELS.radius + 0.8;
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
