import { Vector3 } from 'three';

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
const START_SPEED = 2; // Metres per second.
const TOP_SPEED = 24;
const RAMP_SECONDS = 2;
const ACCELERATION = (TOP_SPEED - START_SPEED) / RAMP_SECONDS;

export class DesignCameraMovement {
  constructor() {
    this.keys = new Set();
    this.movingTime = 0;
    this.direction = new Vector3();
  }

  accepts(code) {
    return KEYS.has(code);
  }

  press(code) {
    this.keys.add(code);
  }

  release(code) {
    if (this.keys.delete(code) && !this.keys.size) this.movingTime = 0;
  }

  clear() {
    this.keys.clear();
    this.movingTime = 0;
  }

  update(dt, camera, target) {
    if (!this.keys.size || !Number.isFinite(dt) || dt <= 0) return false;
    const forward = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
    const right = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
    if (!forward && !right) {
      this.movingTime = 0;
      return false;
    }

    const direction = camera.getWorldDirection(this.direction);
    direction.y = 0;
    if (direction.lengthSq() < 1e-8) {
      // When looking straight down or up, derive the heading from camera right.
      direction.setFromMatrixColumn(camera.matrixWorld, 0);
      direction.set(direction.z, 0, -direction.x);
    }
    const { x, z } = direction;
    direction.set(x * forward - z * right, 0, z * forward + x * right).normalize();

    const rampTime = Math.min(dt, RAMP_SECONDS - this.movingTime);
    const rampSpeed = START_SPEED + ACCELERATION * (this.movingTime + rampTime / 2);
    this.movingTime = Math.min(RAMP_SECONDS, this.movingTime + rampTime);
    const distance = rampSpeed * rampTime + TOP_SPEED * (dt - rampTime);
    direction.multiplyScalar(distance);
    camera.position.add(direction);
    target.add(direction);
    return true;
  }
}
