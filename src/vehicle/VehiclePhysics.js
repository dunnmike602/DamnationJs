import * as THREE from 'three';
import { CHASSIS, SPAWN, WHEEL_LAYOUT, WHEELS } from './Suspension.js';

const MPH_TO_MPS = 0.44704;
export const FLAT_MAX = 50 * MPH_TO_MPS;
const REVERSE_MAX = 20 * MPH_TO_MPS;
const GRADE_EFFECT = 4.2;
const DRIVE_SHARE = 4.8;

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
    this.suspension = layout.map(() => restLength);
    this.spin = layout.map(() => 0);
    this.wheelSteer = layout.map(() => 0);

    this.prevPos = new THREE.Vector3(spawn.x, spawn.y, spawn.z);
    this.currPos = this.prevPos.clone();
    this.prevQuat = new THREE.Quaternion();
    this.currQuat = new THREE.Quaternion();
    this.gradeQuat = new THREE.Quaternion();
    this.forward = new THREE.Vector3();

    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setLinearDamping(chassis.linearDamping)
        .setAngularDamping(chassis.angularDamping)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );

    this.chassis = world.createCollider(
      RAPIER.ColliderDesc.cuboid(chassis.halfWidth, chassis.halfHeight, chassis.halfLength)
        .setTranslation(0, chassis.centerOffsetY, 0)
        .setDensity(chassis.density)
        .setFriction(chassis.friction)
        .setRestitution(0.02),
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
    const rolling = mass * 0.26;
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
    this.braking = (input.brake && speed > 1.1 && !input.handbrake) || reverseBrake;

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
    if (powered && !input.handbrake && input.accelerate && speed < desired) {
      drive = this.driveForce(desired, climbing, Math.max(speed, 0));
    } else if (powered && !input.handbrake && input.reverse && !input.accelerate && speed <= 1.2 && speed > -reverseLimit) {
      drive = -this.driveForce(reverseLimit, reverseClimb, Math.max(-speed, 0));
    }

    let overspeed = 0;
    if (powered && input.accelerate && !descending && speed > desired + 0.35) {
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
      (collider) => collider.handle !== this.chassis.handle,
    );
    this.physics.step();
    this.readChassis();
    this.readWheels();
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

  reset() {
    this.body.setTranslation({ x: this.spawn.x, y: this.spawn.y, z: this.spawn.z }, true);
    this.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.speed = 0;
    this.snapInterpolation();
  }
}
