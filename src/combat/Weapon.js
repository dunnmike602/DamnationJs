/**
 * Weapon instance: identity, ammo count, empty-click sound, one bullet type.
 */

/**
 * @typedef {object} WeaponOptions
 * @property {string} name
 * @property {import('./BulletType.js').BulletType} bulletType
 * @property {number} [startingAmmo]
 * @property {number} [currentAmmo]
 * @property {number} [maxAmmo]
 * @property {string | null} [emptyAmmoSound]
 * @property {string} [id]
 */

let weaponSeq = 0;

export class Weapon {
  /** @param {WeaponOptions} options */
  constructor(options) {
    if (!options?.name) throw new Error('Weapon requires a name.');
    if (!options?.bulletType) throw new Error('Weapon requires a bulletType.');

    this.id = options.id || `weapon-${++weaponSeq}`;
    this.name = options.name;
    this.bulletType = options.bulletType;
    const start = Math.max(0, Math.floor(options.startingAmmo ?? 0));
    this.startingAmmo = start;
    this.maxAmmo = Math.max(start, Math.floor(options.maxAmmo ?? start));
    const current = options.currentAmmo != null
      ? Math.floor(options.currentAmmo)
      : start;
    this.currentAmmo = clampAmmo(current, this.maxAmmo);
    this.emptyAmmoSound = options.emptyAmmoSound ?? null;
  }

  canFire() {
    return this.currentAmmo > 0;
  }

  /**
   * Consume up to `count` rounds. Returns how many were consumed.
   * @param {number} [count]
   */
  tryConsume(count = 1) {
    const n = Math.max(0, Math.floor(count));
    if (n <= 0 || this.currentAmmo <= 0) return 0;
    const used = Math.min(n, this.currentAmmo);
    this.currentAmmo -= used;
    return used;
  }

  /**
   * Replenish ammo up to maxAmmo. Returns amount added.
   * @param {number} amount
   */
  replenish(amount) {
    const n = Math.max(0, Math.floor(amount));
    if (n <= 0) return 0;
    const before = this.currentAmmo;
    this.currentAmmo = clampAmmo(this.currentAmmo + n, this.maxAmmo);
    return this.currentAmmo - before;
  }

  /** Restore the starting ammo count (New Game). */
  resetAmmo() {
    this.currentAmmo = clampAmmo(this.startingAmmo, this.maxAmmo);
  }

  /** Fill magazine to maxAmmo. Returns rounds added. */
  reload() {
    return this.replenish(this.maxAmmo - this.currentAmmo);
  }
}

function clampAmmo(value, max) {
  return Math.min(Math.max(0, value), Math.max(0, max));
}
