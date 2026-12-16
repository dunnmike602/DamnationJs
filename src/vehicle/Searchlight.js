import * as THREE from 'three';
import { consumeAction, downAction } from '../input/KeyBindingsRuntime.js';

const YAW_SPEED = Math.PI / 3.2;
const PITCH_SPEED = Math.PI / 4.5;
const PITCH_LIMIT = (20 * Math.PI) / 180;
const CONTINUOUS_YAW = Math.PI / 6;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _box = new THREE.Box3();
const _world = new THREE.Vector3();
const _dir = new THREE.Vector3();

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
    this.spot = null;
    this.cone = null;
    this.lampMaterials = [];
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
    coneGeometry,
    coneMaterial,
    emissiveHex,
    emissiveIntensity,
  }) {
    model.updateWorldMatrix(true, true);

    const base = findNamed(model, 'SPOT_BASE');
    const gimbal = findNamed(model, 'SPOT_GIMBAL');
    const head = findNamed(model, 'SPOT');
    if (!base || !gimbal || !head) return false;

    this.base = base;
    this.head = head;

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

    let source = findNamed(model, 'SPOT_SOURCE');
    if (source) pitch.attach(source);
    else {
      source = new THREE.Object3D();
      source.name = 'SPOT_SOURCE';
      pitch.add(source);
    }
    this.source = source;
    this.yawPivot = yaw;
    this.pitchPivot = pitch;

    this.litHead(head, emissiveHex, emissiveIntensity);

    const spot = new THREE.SpotLight(0xe8f4ff, intensity, range, angle, 0.35, 1.05);
    spot.name = 'SPOT_BEAM_LIGHT';
    this.parent.add(spot, spot.target);
    this.spot = spot;

    const cone = new THREE.Mesh(coneGeometry, coneMaterial.clone());
    cone.name = 'SPOT_BEAM';
    cone.material.opacity = 0.06;
    cone.castShadow = false;
    cone.receiveShadow = false;
    // Visual-only volume — must not steal world clicks through hangar doors.
    cone.raycast = () => {};
    this.parent.add(cone);
    this.cone = cone;
    this.beamLength = beamLength;
    this.range = range;

    this.applyPose();
    this.setOn(false);
    return true;
  }

  litHead(lamp, emissiveHex, intensityOn) {
    const meshes = [];
    if (lamp.isMesh) meshes.push(lamp);
    else {
      lamp.traverse((child) => {
        if (child.isMesh) meshes.push(child);
      });
    }
    for (const mesh of meshes) {
      if (!mesh.material) continue;
      const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const lit = sources.map((source) => {
        const material = source.clone();
        if (material.emissive) {
          material.emissive = new THREE.Color(emissiveHex);
          material.emissiveIntensity = 0;
        }
        if ('toneMapped' in material) material.toneMapped = false;
        material.userData.onIntensity = intensityOn;
        this.lampMaterials.push(material);
        return material;
      });
      mesh.material = Array.isArray(mesh.material) ? lit : lit[0];
    }
  }

  setOn(on) {
    this.on = !!on;
    if (this.spot) this.spot.visible = this.on;
    if (this.cone) this.cone.visible = this.on;
    for (const material of this.lampMaterials) {
      material.emissiveIntensity = this.on ? (material.userData.onIntensity ?? 21) : 0;
    }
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
    if (this.cone) this.cone.visible = this.on && !hidden;
    if (this.spot) this.spot.visible = this.on;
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
    if (!this.source || !this.spot) return;
    this.parent.updateMatrixWorld(true);
    this.source.getWorldPosition(_world);
    this.parent.worldToLocal(_world);
    this.spot.position.copy(_world);

    // glTF empties face +Z. Pitch the head, then aim the beam the same way.
    _dir.set(0, 0, 1).transformDirection(this.pitchPivot.matrixWorld);
    this.parent.updateMatrixWorld(true);
    _dir.transformDirection(this.parent.matrixWorld.clone().invert());
    if (_dir.lengthSq() < 1e-8) _dir.copy(Z_AXIS);
    _dir.normalize();
    this.spot.target.position.copy(this.spot.position).addScaledVector(_dir, this.range * 0.9);

    if (this.cone) {
      this.cone.position.copy(this.spot.position);
      this.cone.quaternion.setFromUnitVectors(Z_AXIS, _dir);
    }
  }
}
