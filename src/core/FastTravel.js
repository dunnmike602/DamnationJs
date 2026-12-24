import { FIXED_DT } from './PhysicsWorld.js';
import { NEUTRAL } from './Input.js';
import { findClearSpawnXZ } from '../world/clearSpawn.js';

/**
 * @typedef {{ x: number, z: number, yaw?: number }} TravelPose
 * @typedef {{
 *   kind: 'settlement' | 'truck' | 'player',
 *   id?: string,
 *   label?: string,
 *   travelPlayer?: TravelPose,
 *   travelTruck?: TravelPose,
 * }} TravelTarget
 *
 * @typedef {(
 *   | { action: 'teleportTruck', x: number, z: number, yaw: number | undefined, message: string }
 *   | { action: 'spawnPlayer', x: number, z: number, yaw: number | undefined, message: string }
 *   | { action: 'settleTruck', message: string }
 *   | { action: 'boardTruck', message: string }
 *   | { action: 'putOnFootBooked', pose: TravelPose, message: string }
 *   | { action: 'putOnFootAtBody', message: string }
 *   | { action: 'respawnAtBody', message: string }
 *   | { action: 'arriveOnly', message: string }
 * )} TravelPlan
 */

/** Planar yaw from an Object3D quaternion (local +Z forward). */
export function headingOfObject(object) {
  const q = object.quaternion;
  const fx = 2 * (q.w * q.y + q.z * q.x);
  const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  return Math.atan2(fx, fz);
}

/** @param {{ x?: number, z?: number } | null | undefined} pose */
function hasPlanarPosition(pose) {
  return !!pose && Number.isFinite(pose.x) && Number.isFinite(pose.z);
}

/**
 * Decide what a fast travel does. The result has no side effects.
 * It is null when the travel must not happen.
 * @param {TravelTarget} target
 * @param {{
 *   inTruck: boolean,
 *   truckAcquired: boolean,
 *   lastFootPose: TravelPose | null,
 *   hasPlayerBody?: boolean,
 * }} context
 * @returns {TravelPlan | null}
 */
export function fastTravelPlan(target, context) {
  const { inTruck, truckAcquired, lastFootPose, hasPlayerBody = true } = context;
  if (target.kind === 'settlement') {
    const message = `Arrived: ${target.label || 'Destination'}`;
    if (inTruck) {
      const pose = target.travelTruck;
      if (!hasPlanarPosition(pose)) return null;
      return { action: 'teleportTruck', x: pose.x, z: pose.z, yaw: pose.yaw, message };
    }
    const pose = target.travelPlayer;
    if (!hasPlanarPosition(pose)) return null;
    return { action: 'spawnPlayer', x: pose.x, z: pose.z, yaw: pose.yaw, message };
  }

  if (target.kind === 'truck') {
    if (!truckAcquired) return null;
    return {
      action: inTruck ? 'settleTruck' : 'boardTruck',
      message: 'Arrived: vehicle',
    };
  }

  if (target.kind === 'player') {
    const message = 'Arrived: player';
    if (hasPlanarPosition(lastFootPose)) {
      return { action: 'putOnFootBooked', pose: lastFootPose, message };
    }
    if (inTruck && hasPlayerBody) return { action: 'putOnFootAtBody', message };
    if (hasPlayerBody) return { action: 'respawnAtBody', message };
    return { action: 'arriveOnly', message };
  }

  return null;
}

/**
 * Fast travel: the offer prompt, the confirmation and the move of the truck or the player.
 *
 * @typedef {object} FastTravelDeps
 * @property {any} physics
 * @property {any} player
 * @property {any} truck
 * @property {any} cameraRig
 * @property {any} hud
 * @property {any} input
 * @property {any} world
 * @property {{ prompt: HTMLElement | null, label: HTMLElement | null }} elements
 * @property {() => boolean} isPlaying
 * @property {() => boolean} isLeaving  True during the sequence of leaving the truck.
 * @property {() => void} clearLeaveSequence
 * @property {() => void} closeGameUi
 * @property {(mode: string) => void} setDisplayMode
 * @property {() => void} snapCamera
 * @property {() => (TravelPose | null)} getFootPose
 * @property {(pose: TravelPose | null) => void} setFootPose
 */
export class FastTravel {
  /**
   * @param {FastTravelDeps} deps
   */
  constructor(deps) {
    this.deps = deps;
    /** @type {TravelTarget | null} */
    this.pending = null;
  }

  /**
   * Global map: offer Fast Travel to a settlement or to the truck / player mark.
   * @param {TravelTarget} target
   */
  offer(target) {
    const { elements, truck } = this.deps;
    if (!this.deps.isPlaying() || !target || this.deps.isLeaving()) return;
    if (!elements.prompt) return;
    if (target.kind === 'truck' && !truck.isAcquired) return;
    this.pending = target;
    if (elements.label) {
      const name = String(target.label || 'Destination').trim() || 'Destination';
      elements.label.textContent = `Fast Travel — ${name}`;
    }
    elements.prompt.hidden = false;
  }

  hide() {
    const { elements } = this.deps;
    if (elements.prompt) elements.prompt.hidden = true;
    this.pending = null;
  }

  confirm() {
    const pending = this.pending;
    this.hide();
    if (!pending || !this.deps.isPlaying()) return;
    this.deps.closeGameUi();
    this.execute(pending);
  }

  /**
   * @param {TravelTarget} target
   */
  execute(target) {
    const { player, truck, hud } = this.deps;
    const plan = fastTravelPlan(target, {
      inTruck: !player.active,
      truckAcquired: !!truck.isAcquired,
      lastFootPose: this.deps.getFootPose(),
      hasPlayerBody: !!player.body,
    });
    if (!plan) return;

    switch (plan.action) {
      case 'teleportTruck':
        this.teleportTruck(plan.x, plan.z, plan.yaw);
        break;
      case 'spawnPlayer':
        this.spawnPlayerClear(plan.x, plan.z, plan.yaw);
        break;
      case 'settleTruck': {
        const p = truck.object.position;
        this.teleportTruck(p.x, p.z, headingOfObject(truck.object));
        break;
      }
      case 'boardTruck':
        this.rememberFootPose();
        player.spawn(truck);
        break;
      case 'putOnFootBooked':
        this.putPlayerOnFoot(plan.pose);
        this.deps.setFootPose(null);
        break;
      case 'putOnFootAtBody': {
        const at = player.body.translation();
        this.putPlayerOnFoot({ x: at.x, z: at.z, yaw: player.yaw });
        break;
      }
      case 'respawnAtBody': {
        const at = player.body.translation();
        player.spawnAt({ x: at.x, z: at.z, yaw: player.yaw });
        break;
      }
      default:
        break;
    }
    this.afterTravel();
    hud.flash(plan.message);
  }

  /**
   * Put the player at a clear spot near a pose. The yaw of the player stays when there is none.
   * @param {number} x
   * @param {number} z
   * @param {number | undefined} poseYaw
   */
  spawnPlayerClear(x, z, poseYaw) {
    const { player, physics } = this.deps;
    this.prepareGround(x, z);
    const yaw = Number.isFinite(poseYaw) ? poseYaw : player.yaw;
    const clear = findClearSpawnXZ(physics, {
      x,
      z,
      yaw,
      kind: 'player',
      excludeBody: player.body,
    });
    player.spawnAt({ x: clear.x, z: clear.z, yaw });
  }

  /** The ground at the destination can be away. Make it solid before anything is placed on it. */
  prepareGround(x, z) {
    const { world } = this.deps;
    if (world?.terrain?.streamAt?.(x, z)) world.physics?.step?.();
  }

  /** Store the live on-foot pose before boarding or truck fast travel. */
  rememberFootPose() {
    const { player } = this.deps;
    if (!player?.active || !player.body) return;
    const at = player.body.translation();
    if (!Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
    this.deps.setFootPose({
      x: at.x,
      z: at.z,
      yaw: player.yaw,
    });
  }

  /**
   * Place the player on foot at a world pose and leave vehicle control.
   * @param {TravelPose} pose
   */
  putPlayerOnFoot(pose) {
    const { cameraRig, hud, input } = this.deps;
    this.deps.clearLeaveSequence();
    this.spawnPlayerClear(pose.x, pose.z, pose.yaw);
    hud.setCockpitAvailable(false);
    this.deps.setDisplayMode('exterior');
    cameraRig.mode = 'third';
    cameraRig.review = 'follow';
    cameraRig.onFoot = true;
    cameraRig.chaseYaw = 0;
    this.deps.snapCamera();
    input.setProfile('onFoot');
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {number} [yaw]
   */
  teleportTruck(x, z, yaw = 0) {
    const { physics, truck } = this.deps;
    this.prepareGround(x, z);
    const clear = findClearSpawnXZ(physics, {
      x,
      z,
      yaw,
      kind: 'truck',
      truckBounds: truck.exteriorBounds,
      excludeBody: truck.physics?.body,
    });
    truck.physics.placeOnGround(clear.x, clear.z, yaw);
    // Settle suspension in this frame so the next render is already at rest.
    const park = { ...NEUTRAL, gear: 'P', handbrake: true, engine: false };
    for (let i = 0; i < 48; i += 1) {
      truck.physics.step(FIXED_DT, park);
    }
    truck.physics.halt();
    // Pin to the post-settle ride height (kills any leftover bounce).
    truck.physics.placeOnGround(clear.x, clear.z, yaw);
    truck.physics.halt();
    truck.sync(1);
  }

  afterTravel() {
    const { player, truck, world } = this.deps;
    this.deps.snapCamera();
    const at = player.active && player.body
      ? player.body.translation()
      : truck.object.position;
    world.refresh(at);
  }
}
