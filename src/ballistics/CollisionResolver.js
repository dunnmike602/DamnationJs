/**
 * Apply a material profile to a collision (ricochet vs stop / absorption).
 * Velocity reflection is left to the caller (Gun) using the returned knobs.
 */

export const BULLET_AMMO_TAG = 'bullet';

/**
 * @param {object} collision from buildCollision
 * @param {{
 *   bounces?: number,
 *   maxBounces?: number,
 *   speed?: number,
 *   bulletTags?: string[],
 * }} roundState
 * @param {{ random?: () => number }} [opts]
 */
export function resolveCollision(collision, roundState = {}, opts = {}) {
  const random = opts.random || Math.random;
  const material = collision.material;
  const maxBounces = roundState.maxBounces ?? 3;
  const bounces = roundState.bounces ?? 0;
  const speed = roundState.speed ?? 0;
  const bulletTags = new Set(roundState.bulletTags || []);

  const soundId = material?.soundId || null;
  const playSound = !!material?.playSound && !!soundId;

  // Movable priority is handled before this; still hard-stop if tagged.
  if (collision.movable) {
    return {
      action: 'stop',
      playSound,
      soundId,
      effectId: material?.effectId || 'impact',
      deformation: material?.deformation || 'none',
      materialId: collision.materialId,
      movable: true,
    };
  }

  // Absorption + Bullet-tagged ammo → absorb (no ricochet).
  // Non-bullet ammo (e.g. future rockets) ignores absorption and may ricochet.
  if (material?.response === 'absorption' && bulletTags.has(BULLET_AMMO_TAG)) {
    return {
      action: 'stop',
      playSound,
      soundId,
      effectId: material.effectId || 'impact',
      deformation: material.deformation || 'none',
      materialId: collision.materialId,
      movable: false,
      absorbed: true,
    };
  }

  if (!material || material.response === 'stop') {
    return {
      action: 'stop',
      playSound,
      soundId,
      effectId: material?.effectId || 'impact',
      deformation: material?.deformation || 'none',
      materialId: collision.materialId,
      movable: false,
    };
  }

  if (bounces >= maxBounces || speed < 40) {
    return {
      action: 'stop',
      playSound,
      soundId,
      effectId: material.effectId,
      deformation: material.deformation,
      materialId: collision.materialId,
      movable: false,
    };
  }

  const keep = clamp(
    material.speedKeep + (random() - 0.5) * 2 * material.speedJitter,
    Math.max(0.05, material.speedKeep - material.speedJitter),
    material.speedKeep + material.speedJitter,
  );

  return {
    action: 'ricochet',
    playSound,
    soundId,
    effectId: material.effectId,
    deformation: material.deformation,
    materialId: collision.materialId,
    movable: false,
    speedKeep: keep,
    spread: material.spread,
    bounceCost: material.bounceCost ?? 1,
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
