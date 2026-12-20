import * as THREE from 'three';
import { consumeAction, downAction } from '../input/KeyBindingsRuntime.js';

const YAW_SPEED = Math.PI / 3.2;
const PITCH_SPEED = Math.PI / 4.5;
const PITCH_LIMIT = (20 * Math.PI) / 180;
const CONTINUOUS_YAW = Math.PI / 6;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const LENS_ON_INTENSITY = 3;
const _box = new THREE.Box3();
const _world = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _toTruck = new THREE.Matrix4();
const _headToTruck = new THREE.Matrix4();

function findNamed(root, name) {
  const want = String(name).trim();
  let found = root.getObjectByName(name) || root.getObjectByName(want);
  if (found) return found;
  root.traverse((child) => {
    if (found) return;
    if (child.name && child.name.trim() === want) found = child;
  });
  return found;
}

function wrapAngle(value) {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

function isolateLens(head) {
  if (!head.isMesh || !head.material?.emissive) return null;
  const { geometry, material } = head;
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const housing = [];
  const lens = [];
  const bounds = new THREE.Box3();
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const triangle = new THREE.Triangle();
  let area = 0;
  for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
    const face = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    corners.forEach((v, j) => v.fromBufferAttribute(positions, face[j]));
    // spotlight1.glb packs its recessed lens, guard and housing into one mesh.
    // Only the forward-facing glass lies in this depth band in the exported head's local space.
    const glass = corners.every(({ z }) => z >= 0.236 && z <= 0.245)
      && THREE.Triangle.getNormal(...corners, _dir).z > 0.8;
    (glass ? lens : housing).push(...face);
    if (glass) {
      for (const corner of corners) bounds.expandByPoint(corner);
      area += triangle.set(...corners).getArea() * _dir.z;
    }
  }
  if (!lens.length || !housing.length) return null;

  const grouped = geometry.clone();
  grouped.setIndex(housing.concat(lens));
  grouped.clearGroups();
  grouped.addGroup(0, housing.length, 0);
  grouped.addGroup(housing.length, lens.length, 1);

  const lensMaterial = material.clone();
  lensMaterial.emissive.setHex(0xd8ecff);
  lensMaterial.emissiveIntensity = 0;
  head.geometry = grouped;
  head.material = [material, lensMaterial];
  return {
    material: lensMaterial,
    center: bounds.getCenter(new THREE.Vector3()),
    radius: Math.sqrt(area / Math.PI),
  };
}

/**
 * Hellhound searchlight:
 *   SPOT_BASE static
 *   SPOT_YAW → SPOT_GIMBAL + SPOT_PITCH → SPOT + SPOT_SOURCE
 */
export class Searchlight {
  constructor(parent) {
    this.parent = parent;
    this.base = null;
    this.yawPivot = null;
    this.pitchPivot = null;
    this.head = null;
    this.source = null;
    this.emitters = [];
    this.cone = null;
    this.lensMaterial = null;
    this.cockpitHidden = false;
    this.aimYaw = 0;
    this.aimPitch = 0;
    this.spin = false;
    this.spinSign = -1;
    this.on = false;
  }

  mount(model, {
    intensity,
    range,
    angle,
    beamLength,
    coneMaterial,
  }) {
    model.updateWorldMatrix(true, true);

    const base = findNamed(model, 'SPOT_BASE');
    const gimbal = findNamed(model, 'SPOT_GIMBAL');
    const head = findNamed(model, 'SPOT');
    const source = findNamed(model, 'SPOT_SOURCE');
    if (!base || !gimbal || !head || !source) return false;

    this.base = base;
    this.head = head;
    const lens = isolateLens(head);
    this.lensMaterial = lens?.material ?? null;

    const host = gimbal.parent || base.parent || model;
    host.updateWorldMatrix(true, true);

    _box.setFromObject(gimbal).getCenter(_world);
    host.worldToLocal(_world);
    const yaw = new THREE.Group();
    yaw.name = 'SPOT_YAW';
    yaw.rotation.order = 'YXZ';
    yaw.position.copy(_world);
    host.add(yaw);
    yaw.attach(gimbal);

    yaw.updateMatrixWorld(true);
    _box.setFromObject(head).getCenter(_world);
    yaw.worldToLocal(_world);
    const pitch = new THREE.Group();
    pitch.name = 'SPOT_PITCH';
    pitch.rotation.order = 'YXZ';
    pitch.position.copy(_world);
    yaw.add(pitch);
    pitch.attach(head);
    if (source.parent !== head) head.attach(source);
    this.source = source;
    this.yawPivot = yaw;
    this.pitchPivot = pitch;

    this.beamCenter = lens?.center ?? source.position.clone();
    const samples = [];
    if (lens) {
      // Sample all four quarters of the disc. Project the samples just past the
      // guard so the lamp cannot shine directly on the back of its own guard.
      const front = Math.max(head.geometry.boundingBox.max.z, source.position.z) + 0.001;
      const offset = lens.radius * 0.6 * Math.SQRT1_2;
      for (const x of [-offset, offset]) {
        for (const y of [-offset, offset]) {
          samples.push(new THREE.Vector3(lens.center.x + x, lens.center.y + y, front));
        }
      }
    } else samples.push(this.beamCenter);

    this.emitters = samples.map((origin, i) => {
      const spot = new THREE.SpotLight(0xe8f4ff, intensity / samples.length, range, angle, 0.35, 1.05);
      spot.name = `SPOT_BEAM_LIGHT_${i + 1}`;
      this.parent.add(spot, spot.target);
      return { spot, origin };
    });

    head.updateWorldMatrix(true, false);
    _headToTruck.copy(this.parent.matrixWorld).invert().multiply(head.matrixWorld);
    const radius = (lens?.radius ?? 0) * _world.setFromMatrixColumn(_headToTruck, 0).length();
    const coneGeometry = new THREE.CylinderGeometry(
      radius, radius + beamLength * Math.tan(angle), beamLength, 24, 1, true,
    );
    coneGeometry.translate(0, -beamLength / 2, 0);
    coneGeometry.rotateX(-Math.PI / 2);
    const cone = new THREE.Mesh(coneGeometry, coneMaterial.clone());
    cone.name = 'SPOT_BEAM';
    cone.castShadow = false;
    cone.receiveShadow = false;
    // Visual-only volume — must not steal world clicks through hangar doors.
    cone.raycast = () => {};
    this.parent.add(cone);
    this.cone = cone;
    this.range = range;

    this.applyPose();
    this.setOn(false);
    return true;
  }

  setOn(on) {
    this.on = !!on;
    for (const { spot } of this.emitters) spot.visible = this.on;
    if (this.cone) this.cone.visible = this.on && !this.cockpitHidden;
    if (this.lensMaterial) this.lensMaterial.emissiveIntensity = this.on ? LENS_ON_INTENSITY : 0;
  }

  /**
   * Put the searchlight back as saved.
   * @param {{ on: boolean, spin: boolean, spinSign: number, yaw: number, pitch: number }} state
   */
  restoreState(state) {
    this.aimYaw = wrapAngle(state.yaw);
    this.aimPitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, state.pitch));
    this.spin = !!state.spin;
    this.spinSign = state.spinSign === 1 ? 1 : -1;
    if (this.yawPivot) this.yawPivot.rotation.set(0, this.aimYaw, 0);
    if (this.pitchPivot) this.pitchPivot.rotation.set(this.aimPitch, 0, 0);
    this.applyPose();
    this.setOn(state.on);
  }

  toggleOn() {
    this.setOn(!this.on);
  }

  toggleSpin() {
    this.spin = !this.spin;
  }

  setCockpitHidden(hidden) {
    this.cockpitHidden = !!hidden;
    if (this.cone) this.cone.visible = this.on && !this.cockpitHidden;
  }

  update(dt, input) {
    if (!this.yawPivot || !input) return;

    if (consumeAction(input, 'searchlightToggle')) this.toggleOn();
    if (consumeAction(input, 'searchlightSpin')) this.toggleSpin();

    if (downAction(input, 'searchlightYawLeft')) {
      this.aimYaw += YAW_SPEED * dt;
      this.spinSign = 1;
    }
    if (downAction(input, 'searchlightYawRight')) {
      this.aimYaw -= YAW_SPEED * dt;
      this.spinSign = -1;
    }
    if (this.spin && !downAction(input, 'searchlightYawLeft') && !downAction(input, 'searchlightYawRight')) {
      this.aimYaw += this.spinSign * CONTINUOUS_YAW * dt;
    }

    if (downAction(input, 'searchlightPitchUp')) this.aimPitch -= PITCH_SPEED * dt;
    if (downAction(input, 'searchlightPitchDown')) this.aimPitch += PITCH_SPEED * dt;
    this.aimPitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, this.aimPitch));
    this.aimYaw = wrapAngle(this.aimYaw);

    this.yawPivot.rotation.set(0, this.aimYaw, 0);
    this.pitchPivot.rotation.set(this.aimPitch, 0, 0);
    this.applyPose();
  }

  applyPose() {
    if (!this.source || !this.cone) return;
    this.source.updateWorldMatrix(true, false);
    _toTruck.copy(this.parent.matrixWorld).invert();
    _headToTruck.multiplyMatrices(_toTruck, this.head.matrixWorld);

    // The exported lens marker points along its local +Z.
    _dir.copy(Z_AXIS).transformDirection(this.source.matrixWorld).transformDirection(_toTruck);
    for (const { spot, origin } of this.emitters) {
      spot.position.copy(origin).applyMatrix4(_headToTruck);
      spot.target.position.copy(spot.position).addScaledVector(_dir, this.range * 0.9);
    }
    this.cone.position.copy(this.beamCenter).applyMatrix4(_headToTruck);
    this.cone.quaternion.setFromUnitVectors(Z_AXIS, _dir);
  }
}
