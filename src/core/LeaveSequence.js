import * as THREE from 'three';
import { doorsAnimating } from '../world/doors.js';

/** Seconds of the camera blend from the truck to the eyes of the player. */
export const LEAVE_BLEND = 0.85;
/** Minimum seconds that the hatches stay open before the camera blend starts. */
export const LEAVE_OPEN_MIN = 0.4;
/** Distance (metres) of the look target in front of the eyes of the player. */
const LEAVE_LOOK_DISTANCE = 12;

/**
 * Progress of the camera blend.
 * @param {number} age  Seconds since the blend started.
 * @returns {{ t: number, s: number }} `t` is the linear progress (0 to 1) and `s` is the eased progress.
 */
export function leaveBlend(age) {
  const t = Math.min(1, age / LEAVE_BLEND);
  const s = t * t * (3 - 2 * t);
  return { t, s };
}

/**
 * The player gets out of the truck, and gets in again.
 * Leaving takes two phases: the hatches open, then the camera blends to the eyes of the player.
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
    /** @type {{ phase: 'open' | 'blend', age: number } | null} */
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
    const { player, truck, hud, cameraRig, input } = this.deps;
    this.deps.hideEnterPrompt();
    this.deps.clearFootPose(null);
    player.spawn(truck);
    hud.setCockpitAvailable(false);
    this.deps.setDisplayMode('exterior');
    cameraRig.mode = 'third';
    cameraRig.review = 'follow';
    cameraRig.onFoot = false;
    // Peek the left exit side so the opening hatches stay in frame.
    cameraRig.recenter(truck);
    cameraRig.chaseYaw = -0.7;
    this.deps.snapCamera();
    input.setProfile('onFoot');
    this.seq = { phase: 'open', age: 0 };
  }

  /**
   * @param {number} dt
   */
  update(dt) {
    const seq = this.seq;
    if (!seq) return;
    const { truck, player, cameraRig } = this.deps;
    seq.age += dt;

    if (seq.phase === 'open') {
      cameraRig.follow(truck, dt, seq.age < 0.05);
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
    }
  }

  /** Get into the truck. */
  beginDrive() {
    const { player, truck, hud, cameraRig, input } = this.deps;
    if (!this.deps.isPlaying() || !player.active || this.seq) return;
    this.deps.hideAllWorldPrompts();
    this.deps.rememberFootPose();
    player.standDown();
    cameraRig.onFoot = false;
    cameraRig.review = 'follow';
    cameraRig.resetFov();
    hud.setDisplayMode(cameraRig.displayMode);
    hud.setCockpitAvailable(true);
    this.deps.snapCamera();
    input.setProfile('vehicle');
    const firstAcquire = !truck.isAcquired;
    truck.board();
    if (firstAcquire) {
      this.deps.refreshMapHideList();
      const name = truck.name || 'Vehicle';
      hud.flash(`${name} has been acquired`);
    }
  }
}
