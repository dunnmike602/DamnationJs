import { isDummyHandle, swingDummy } from '../world/dummyTargets.js';
import { noteRangeHit } from '../world/fortSableRange.js';
import { isMovableHandle, isTruckMovableHandle, knockMovableFlat, unlockMovable } from '../world/movable.js';

/**
 * Movable-tag priority: terminate projectile, knock target, no pierce.
 */
export function isMovableCollision(collision, body) {
  if (collision?.movable) return true;
  if (!body) return false;
  return isMovableHandle(body.handle) || isDummyHandle(body.handle);
}

/**
 * @param {object | null} body
 * @param {{ x: number, y: number, z: number }} direction
 */
export function handleMovableHit(body, direction) {
  if (!body) return { knocked: false };
  const flat = Math.hypot(direction.x, direction.z) || 1;
  const dx = direction.x / flat;
  const dz = direction.z / flat;
  if (isDummyHandle(body.handle)) {
    const swung = swingDummy(body, dx, dz);
    if (swung) noteRangeHit();
    return { knocked: !!swung, kind: 'dummy' };
  }
  if (isTruckMovableHandle(body.handle)) {
    // One round must tip fully; the truck accumulates tip over contact frames.
    unlockMovable(body);
    knockMovableFlat(body, dx, dz);
    return { knocked: true, kind: 'movable' };
  }
  return { knocked: false };
}

/**
 * Always stop the round after a movable interaction.
 */
export function movableStopResult(collision) {
  const soundId = collision?.material?.soundId || null;
  return {
    action: 'stop',
    playSound: !!soundId && !!collision?.material?.playSound,
    soundId,
    effectId: collision?.material?.effectId || 'impact',
    deformation: collision?.material?.deformation || 'none',
    materialId: collision?.materialId || 'default',
    movable: true,
  };
}
