/**
 * Ammunition / projectile definition.
 * Impact sounds and ricochet behaviour belong here, not on individual weapons.
 */

/** Ammo tag: small-arms / gun rounds that absorption materials can stop. */
export const BULLET_TAG = 'bullet';

/**
 * @typedef {object} BulletType
 * @property {string} id
 * @property {string} name
 * @property {'material-table'} ricochetBehaviour
 * @property {string[]} tags
 * @property {Record<string, string>} impactSounds  materialId → sound URL
 */

/**
 * @param {Partial<BulletType> & { id: string, name: string }} partial
 * @returns {BulletType}
 */
export function createBulletType(partial) {
  return {
    id: partial.id,
    name: partial.name,
    ricochetBehaviour: partial.ricochetBehaviour ?? 'material-table',
    tags: [...(partial.tags || [])],
    impactSounds: { ...(partial.impactSounds || {}) },
  };
}

/**
 * @param {BulletType | null | undefined} bulletType
 * @param {string} tag
 */
export function bulletHasTag(bulletType, tag) {
  return !!bulletType?.tags?.includes(tag);
}

/**
 * @param {BulletType | null | undefined} bulletType
 * @param {string} materialId
 * @returns {string | null}
 */
export function impactSoundFor(bulletType, materialId) {
  if (!bulletType?.impactSounds) return null;
  return bulletType.impactSounds[materialId] || null;
}
