import { BULLET_TAG, createBulletType } from './BulletType.js';
import { Weapon } from './Weapon.js';

const base = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
  ? import.meta.env.BASE_URL
  : '/';

/** Shared material impact bank used by .50 BMG (existing game assets). */
export const MATERIAL_IMPACT_SOUNDS = Object.freeze({
  metal: `${base}sounds/Effects/ricochet1.mp3`,
  concrete: `${base}sounds/Effects/concrete.mp3`,
  tarmac: `${base}sounds/Effects/tarmac.mp3`,
  sand: `${base}sounds/Effects/sand.mp3`,
  absorption: `${base}sounds/Effects/concrete.mp3`,
});

/** .50 BMG (.50 calibre / 12.7 × 99mm NATO) — tagged Bullet for absorption walls. */
export const BMG_50 = createBulletType({
  id: 'bmg-50',
  name: '.50 BMG',
  ricochetBehaviour: 'material-table',
  tags: [BULLET_TAG],
  impactSounds: { ...MATERIAL_IMPACT_SOUNDS },
});

export const BROWNING_50_EMPTY_SOUND = `${base}sounds/Effects/browning50click.mp3`;

/**
 * Create a .50 Browning Machine Gun instance for a combatant.
 * @param {{ startingAmmo?: number, currentAmmo?: number }} [opts]
 */
export function createBrowning50(opts = {}) {
  const startingAmmo = opts.startingAmmo ?? 1000;
  return new Weapon({
    id: 'browning-50',
    name: '.50 Browning Machine Gun',
    bulletType: BMG_50,
    startingAmmo,
    currentAmmo: opts.currentAmmo ?? startingAmmo,
    maxAmmo: startingAmmo,
    emptyAmmoSound: BROWNING_50_EMPTY_SOUND,
  });
}

export const BULLET_TYPES = Object.freeze({
  [BMG_50.id]: BMG_50,
});
