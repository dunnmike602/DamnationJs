/**
 * Find a free XZ near a fast-travel / spawn target so the player or truck
 * does not land inside a building, prop, or other solid.
 */

import { terrainHeight } from '../environment/terrainHeight.js';
import { CHASSIS } from '../vehicle/Suspension.js';
import { isTerrainCollider } from './CollisionProtocol.js';

const PLAYER_RADIUS = 0.35;
const PLAYER_HALF = 0.85;
/** Extra margin so a near miss still shifts aside. */
const TRUCK_PAD = 0.35;

/**
 * @param {import('@dimforge/rapier3d-compat').Collider} collider
 * @param {object} RAPIER
 * @param {{ handle: number } | null | undefined} excludeBody
 */
function isBlockingCollider(collider, RAPIER, excludeBody) {
  if (isTerrainCollider(collider, RAPIER)) return false;
  const parent = collider.parent();
  if (excludeBody && parent && parent.handle === excludeBody.handle) return false;
  return true;
}

/**
 * @param {object} world
 * @param {object} RAPIER
 * @param {{ x: number, y: number, z: number }} pos
 * @param {{ x: number, y: number, z: number, w: number }} rot
 * @param {object} shape
 * @param {{ handle: number } | null | undefined} excludeBody
 */
function shapeBlocked(world, RAPIER, pos, rot, shape, excludeBody) {
  let hit = false;
  world.intersectionsWithShape(pos, rot, shape, (collider) => {
    if (!isBlockingCollider(collider, RAPIER, excludeBody)) return true;
    hit = true;
    return false;
  });
  return hit;
}

/**
 * @param {{ RAPIER: object, world: object }} physics
 * @param {{
 *   x: number,
 *   z: number,
 *   yaw?: number,
 *   kind?: 'player' | 'truck',
 *   truckBounds?: import('three').Box3 | null,
 *   excludeBody?: { handle: number } | null,
 *   maxRadius?: number,
 *   step?: number,
 *   accept?: (x: number, z: number) => boolean,
 * }} opts
 * @returns {{ x: number, z: number }}
 */
export function findClearSpawnXZ(physics, opts) {
  const {
    x,
    z,
    yaw = 0,
    kind = 'player',
    truckBounds = null,
    excludeBody = null,
    maxRadius = 28,
    step = 1.6,
    accept,
  } = opts;
  if (!physics?.RAPIER || !physics?.world) return { x, z };

  const { RAPIER, world } = physics;
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  const halfYaw = yaw * 0.5;
  const yawRot = {
    x: 0,
    y: Math.sin(halfYaw),
    z: 0,
    w: Math.cos(halfYaw),
  };
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);

  const tryAt = (cx, cz) => {
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) return false;
    if (accept && !accept(cx, cz)) return false;
    const ground = terrainHeight(cx, cz);
    if (kind === 'truck') {
      const { min, max } = truckBounds ?? {};
      const hx = (min ? (max.x - min.x) / 2 : CHASSIS.halfWidth) + TRUCK_PAD;
      const hy = min ? (max.y - min.y) / 2 : CHASSIS.halfHeight;
      const hz = (min ? (max.z - min.z) / 2 : CHASSIS.halfLength) + TRUCK_PAD;
      const offsetX = min ? (max.x + min.x) / 2 : 0;
      const offsetZ = min ? (max.z + min.z) / 2 : 0;
      const shape = new RAPIER.Cuboid(hx, hy, hz);
      const pos = {
        x: cx + offsetX * cos + offsetZ * sin,
        y: ground + hy + (min ? 0 : 0.4),
        z: cz - offsetX * sin + offsetZ * cos,
      };
      return !shapeBlocked(world, RAPIER, pos, yawRot, shape, excludeBody);
    }
    const shape = new RAPIER.Capsule(PLAYER_HALF, PLAYER_RADIUS);
    const pos = {
      x: cx,
      y: ground + PLAYER_HALF + PLAYER_RADIUS + 0.08,
      z: cz,
    };
    return !shapeBlocked(world, RAPIER, pos, identity, shape, excludeBody);
  };

  if (tryAt(x, z)) return { x, z };

  for (let r = step; r <= maxRadius + 1e-6; r += step) {
    const count = Math.max(8, Math.ceil((Math.PI * 2 * r) / step));
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2;
      const cx = x + Math.cos(ang) * r;
      const cz = z + Math.sin(ang) * r;
      if (tryAt(cx, cz)) return { x: cx, z: cz };
    }
  }

  return { x, z };
}
