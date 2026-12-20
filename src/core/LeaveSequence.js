import * as THREE from 'three';
import { doorsAnimating } from '../world/doors.js';

/** Seconds of the camera blend from the truck to the eyes of the player. */
export const LEAVE_BLEND = 0.85;
/** Seconds for the exterior camera to approach the closed driver door. */
export const LEAVE_APPROACH = 0.45;
/** Minimum duration of the opening view before the camera blends to the player. */
export const LEAVE_OPEN_MIN = 0.4;
/** Time for the player to enter once the driver door is open. */
export const BOARD_OPEN_HOLD = 0.3;
/** Distance (metres) of the look target in front of the eyes of the player. */
const LEAVE_LOOK_DISTANCE = 12;
const DOOR_VIEW = {
  chaseYaw: -1.35,
  distance: 5.5,
  pivot: new THREE.Vector3(1, 1.45, 0.75),
};

/**
 * Progress of the camera blend.
 * @param {number} age  Seconds since the blend started.
 * @param {number} [duration]  Total duration in seconds.
 * @returns {{ t: number, s: number }} `t` is the linear progress (0 to 1) and `s` is the eased progress.
 */
export function leaveBlend(age, duration = LEAVE_BLEND) {
  const t = Math.min(1, age / duration);
  const s = t * t * (3 - 2 * t);
  return { t, s };
}

/**
 * The player gets out of the truck, and gets in again.
 * Both transitions keep the driver door in view until it stops.
 *
 * @typedef {object} LeaveSequenceDeps
 * @property {any} truck
 * @property {any} player
 * @property {any} cameraRig
 * @property {any} hud
 * @property {any} input
 * @property {() => boolean} isPlaying
 * @property {(mode: string) => void} setDisplayMode
 * @property {() => void} snapCamera
 * @property {() => void} hideEnterPrompt
 * @property {() => void} hideAllWorldPrompts  Hide the enter, reset and start prompts.
 * @property {(pose: null) => void} clearFootPose
 * @property {() => void} rememberFootPose
 * @property {() => void} refreshMapHideList
 */
export class LeaveSequence {
  /**
   * @param {LeaveSequenceDeps} deps
   */
  constructor(deps) {
    this.deps = deps;
    /** @type {{ phase: 'approach' | 'open' | 'blend' | 'board-open' | 'board-hold' | 'board-close', age: number, firstAcquire?: boolean } | null} */
    this.seq = null;
    this.fromPos = new THREE.Vector3();
    this.fromLook = new THREE.Vector3();
    this.toPos = new THREE.Vector3();
    this.toLook = new THREE.Vector3();
    this.forward = new THREE.Vector3();
  }

  get active() {
    return !!this.seq;
  }

  /** Start to get out of the truck. */
  begin() {
    const { player, truck, hud, input } = this.deps;
    this.deps.hideEnterPrompt();
    this.deps.clearFootPose(null);
    player.spawn(truck);
    hud.setCockpitAvailable(false);
    this.showDoor();
    input.setProfile('onFoot');
    this.seq = { phase: 'approach', age: 0 };
  }

  showDoor() {
    const { truck, cameraRig } = this.deps;
    this.deps.setDisplayMode('exterior');
    cameraRig.mode = 'third';
    cameraRig.review = 'follow';
    cameraRig.onFoot = false;
    cameraRig.recenter(truck);
    this.deps.snapCamera();
  }

  /**
   * @param {number} dt
   */
  update(dt) {
    const seq = this.seq;
    if (!seq) return;
    const { truck, player, cameraRig } = this.deps;
    const firstFrame = seq.age === 0;
    seq.age += dt;

    const approaching = seq.phase === 'approach';
    if (approaching || seq.phase === 'open') {
      player.eye(this.toPos);
      const progress = approaching ? leaveBlend(seq.age, LEAVE_APPROACH).s : 1;
      cameraRig.frameExitDoor(truck, progress, this.toPos.y);
      if (approaching) {
        if (seq.age >= LEAVE_APPROACH) {
          truck.openDriverDoor();
          seq.phase = 'open';
          seq.age = 0;
        }
        return;
      }
      const ready = seq.age >= LEAVE_OPEN_MIN && !doorsAnimating(truck.model);
      if (!ready) return;
      this.fromPos.copy(cameraRig.camera.position);
      this.fromLook.copy(cameraRig.look);
      seq.phase = 'blend';
      seq.age = 0;
      return;
    }

    if (seq.phase === 'blend') {
      player.eye(this.toPos);
      const planar = Math.cos(player.pitch);
      this.forward.set(
        Math.sin(player.yaw) * planar,
        Math.sin(player.pitch),
        Math.cos(player.yaw) * planar,
      );
      this.toLook.copy(this.toPos).addScaledVector(this.forward, LEAVE_LOOK_DISTANCE);
      const { t, s } = leaveBlend(seq.age);
      cameraRig.camera.position.lerpVectors(this.fromPos, this.toPos, s);
      cameraRig.look.lerpVectors(this.fromLook, this.toLook, s);
      cameraRig.aim();
      if (t < 1) return;
      cameraRig.camera.position.copy(this.toPos);
      cameraRig.look.copy(this.toLook);
      cameraRig.aim();
      cameraRig.placed = true;
      cameraRig.onFoot = true;
      cameraRig.review = 'follow';
      cameraRig.chaseYaw = 0;
      this.seq = null;
      return;
    }

    cameraRig.follow(truck, dt, seq.phase === 'board-open' && firstFrame, DOOR_VIEW);
    if (seq.phase === 'board-open' && !doorsAnimating(truck.model)) {
      seq.phase = 'board-hold';
      seq.age = 0;
    } else if (seq.phase === 'board-hold' && seq.age >= BOARD_OPEN_HOLD) {
      truck.board();
      seq.phase = 'board-close';
    } else if (seq.phase === 'board-close' && !doorsAnimating(truck.model)) {
      this.finishDrive(seq.firstAcquire);
    }
  }

  /** Begin boarding, keeping the player on foot until the door closes. */
  beginDrive() {
    const { player, truck } = this.deps;
    if (!this.deps.isPlaying() || !player.active || this.seq) return;
    this.deps.hideAllWorldPrompts();
    this.deps.rememberFootPose();
    this.showDoor();
    this.seq = { phase: 'board-open', age: 0, firstAcquire: !truck.isAcquired };
    truck.openDriverDoor();
  }

  finishDrive(firstAcquire) {
    const { player, truck, hud, cameraRig, input } = this.deps;
    player.standDown();
    cameraRig.onFoot = false;
    cameraRig.review = 'follow';
    // Keep the boarding pose so the exterior chase can ease in from the door view.
    cameraRig.resetFov();
    hud.setDisplayMode(cameraRig.displayMode);
    hud.setCockpitAvailable(true);
    input.setProfile('vehicle');
    this.seq = null;
    if (firstAcquire) {
      this.deps.refreshMapHideList();
      const name = truck.name || 'Vehicle';
      hud.flash(`${name} has been acquired`);
    }
  }
}
