import * as THREE from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';

const MIN_PITCH = -1.2;
const MAX_PITCH = 1.52;
const MIN_DISTANCE = 2.2;
const MAX_DISTANCE = 48;
const DEFAULT_PITCH = 0.38;
const DEFAULT_DISTANCE = 14;
const ORBIT_SPEED = 0.005;
const EYE_CLEARANCE = 0.85;
const LOOK_CLEARANCE = 0.3;

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function wrapAngle(value) {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

export class Camera {
  constructor(dom) {
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.15, 2000);
    this.placed = false;
    this.yaw = Math.PI;
    this.pitch = DEFAULT_PITCH;
    this.distance = DEFAULT_DISTANCE;
    this.pivot = new THREE.Vector3(0, 1.75, 0.6);

    this.desired = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.targetLook = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.camUp = new THREE.Vector3();
    this.panWorld = new THREE.Vector3();
    this.panLocal = new THREE.Vector3();
    this.truckInverse = new THREE.Quaternion();
    this.pointers = new Map();

    this.onPointerDown = (event) => {
      if (event.button > 2) return;
      event.preventDefault();
      this.pointers.set(event.pointerId, {
        button: event.button,
        x: event.clientX,
        y: event.clientY,
        shift: event.shiftKey,
      });
      if (dom.hasPointerCapture?.(event.pointerId) === false) {
        try {
          dom.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is unavailable for this event.
        }
      }
    };
    this.onPointerMove = (event) => {
      const drag = this.pointers.get(event.pointerId);
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.shift = event.shiftKey;
      this.applyDrag(drag, dx, dy);
    };
    this.onPointerUp = (event) => {
      this.pointers.delete(event.pointerId);
    };
    this.onWheel = (event) => {
      event.preventDefault();
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      if (event.deltaMode === 2) delta *= 400;
      this.distance = clamp(this.distance * Math.exp(delta * 0.0011), MIN_DISTANCE, MAX_DISTANCE);
    };
    this.onContextMenu = (event) => event.preventDefault();

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
  }

  resize(width, height) {
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
  }

  recenter(truck) {
    const forward = this.forward.set(0, 0, 1).applyQuaternion(truck.object.quaternion);
    const heading = Math.atan2(forward.x, forward.z);
    this.yaw = heading + Math.PI;
    this.pitch = DEFAULT_PITCH;
    this.distance = DEFAULT_DISTANCE;
    this.pivot.set(0, 1.75, 0.6);
  }

  get dragging() {
    return this.pointers.size > 0;
  }

  follow(truck, dt, snap = false) {
    if (!this.placed) this.recenter(truck);

    const object = truck.object;
    const speed = Math.abs(truck.physics?.speed ?? 0);
    const distance = this.distance + Math.min(speed * 0.06, 2.5);

    this.truckInverse.copy(object.quaternion).invert();
    this.targetLook.copy(this.pivot).applyQuaternion(object.quaternion).add(object.position);
    this.liftLook();
    this.placeOrbit(distance);
    this.keepAboveGround(distance);

    if (!this.placed || snap) {
      this.camera.position.copy(this.desired);
      this.look.copy(this.targetLook);
      this.placed = true;
    } else {
      const response = this.dragging ? 22 : 10;
      const glide = 1 - Math.exp(-response * dt);
      this.camera.position.lerp(this.desired, glide);
      this.look.lerp(this.targetLook, glide);
    }

    this.liftEye();
    this.aim();
  }

  placeOrbit(distance) {
    const planar = Math.cos(this.pitch);
    this.desired.set(
      Math.sin(this.yaw) * planar * distance,
      Math.sin(this.pitch) * distance,
      Math.cos(this.yaw) * planar * distance,
    ).add(this.targetLook);
  }

  liftLook() {
    const minY = terrainHeight(this.targetLook.x, this.targetLook.z) + LOOK_CLEARANCE;
    if (this.targetLook.y < minY) this.targetLook.y = minY;
  }

  keepAboveGround(distance) {
    const minY = terrainHeight(this.desired.x, this.desired.z) + EYE_CLEARANCE;
    if (this.desired.y >= minY) return;

    const rise = (minY - this.targetLook.y) / Math.max(distance, 0.001);
    this.pitch = clamp(Math.max(this.pitch, Math.asin(clamp(rise, -1, 1))), MIN_PITCH, MAX_PITCH);
    this.placeOrbit(distance);

    const lifted = terrainHeight(this.desired.x, this.desired.z) + EYE_CLEARANCE;
    if (this.desired.y < lifted) this.desired.y = lifted;
  }

  liftEye() {
    const minY = terrainHeight(this.camera.position.x, this.camera.position.z) + EYE_CLEARANCE;
    if (this.camera.position.y < minY) this.camera.position.y = minY;
  }

  applyDrag(drag, dx, dy) {
    if (drag.button === 2) return;
    if (drag.button === 0 && !drag.shift) {
      this.yaw = wrapAngle(this.yaw - dx * ORBIT_SPEED);
      this.pitch = clamp(this.pitch - dy * ORBIT_SPEED, MIN_PITCH, MAX_PITCH);
      return;
    }
    this.pan(dx, dy);
  }

  pan(dx, dy) {
    const scale = this.distance * 0.0018;
    this.right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.camUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.panWorld.copy(this.right).multiplyScalar(-dx * scale).addScaledVector(this.camUp, dy * scale);
    this.panLocal.copy(this.panWorld).applyQuaternion(this.truckInverse);
    this.pivot.add(this.panLocal);
    this.pivot.x = clamp(this.pivot.x, -4, 4);
    this.pivot.y = clamp(this.pivot.y, 0.15, 5);
    this.pivot.z = clamp(this.pivot.z, -4.5, 5);
  }

  aim() {
    this.camera.up.copy(WORLD_UP);
    this.camera.lookAt(this.look);
  }
}
