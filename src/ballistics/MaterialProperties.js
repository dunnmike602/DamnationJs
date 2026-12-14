/**
 * Data-driven response profile for a surface material.
 * Simplified non-operational physics abstraction (not real ballistics).
 */

/** @typedef {'ricochet' | 'stop' | 'absorption'} MaterialResponse */
/** @typedef {'none' | 'dust' | 'scuff' | 'spark' | 'foliage' | 'impact'} DeformationHint */

/**
 * @typedef {object} MaterialProperties
 * @property {string} id
 * @property {MaterialResponse} response
 * @property {number} speedKeep
 * @property {number} speedJitter
 * @property {number} spread
 * @property {number} bounceCost
 * @property {string} effectId
 * @property {DeformationHint} deformation
 * @property {string | null} soundId  metal|concrete|tarmac|sand|absorption, or null for silence
 * @property {boolean} playSound
 */

/**
 * @param {Partial<MaterialProperties> & { id: string }} partial
 * @returns {MaterialProperties}
 */
export function createMaterialProperties(partial) {
  const soundId = partial.soundId === undefined ? null : partial.soundId;
  return {
    id: partial.id,
    response: partial.response ?? 'ricochet',
    speedKeep: partial.speedKeep ?? 0.3,
    speedJitter: partial.speedJitter ?? 0.08,
    spread: partial.spread ?? 0.65,
    bounceCost: partial.bounceCost ?? 1,
    effectId: partial.effectId ?? 'impact',
    deformation: partial.deformation ?? 'none',
    soundId,
    playSound: partial.playSound ?? !!soundId,
  };
}

/** Built-in static material profiles. */
export const DEFAULT_MATERIALS = Object.freeze({
  concrete: createMaterialProperties({
    id: 'concrete',
    response: 'ricochet',
    speedKeep: 0.3,
    spread: 0.65,
    effectId: 'concrete',
    deformation: 'scuff',
    soundId: 'concrete',
  }),
  tarmac: createMaterialProperties({
    id: 'tarmac',
    response: 'ricochet',
    speedKeep: 0.28,
    spread: 0.7,
    effectId: 'tarmac',
    deformation: 'scuff',
    soundId: 'tarmac',
  }),
  metal: createMaterialProperties({
    id: 'metal',
    response: 'ricochet',
    speedKeep: 0.34,
    spread: 0.45,
    effectId: 'metal',
    deformation: 'spark',
    soundId: 'metal',
  }),
  sand: createMaterialProperties({
    id: 'sand',
    response: 'stop',
    speedKeep: 0,
    spread: 0,
    effectId: 'sand',
    deformation: 'dust',
    soundId: 'sand',
  }),
  vegetation: createMaterialProperties({
    id: 'vegetation',
    response: 'stop',
    speedKeep: 0,
    spread: 0,
    effectId: 'vegetation',
    deformation: 'foliage',
    soundId: null,
  }),
  /**
   * Absorbs ammo tagged `bullet` (no ricochet).
   * Non-bullet ammo ignores absorption and uses the ricochet knobs below.
   */
  absorption: createMaterialProperties({
    id: 'absorption',
    response: 'absorption',
    speedKeep: 0.3,
    spread: 0.65,
    effectId: 'concrete',
    deformation: 'scuff',
    soundId: 'absorption',
  }),
  default: createMaterialProperties({
    id: 'default',
    response: 'ricochet',
    speedKeep: 0.3,
    spread: 0.65,
    effectId: 'impact',
    deformation: 'scuff',
    soundId: null,
  }),
});
