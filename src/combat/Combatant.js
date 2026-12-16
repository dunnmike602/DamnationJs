/**
 * Shared weapon ownership + selection for Player, Truck, NPC, NPC Truck.
 */

import { Weapon } from './Weapon.js';

export class Combatant {
  /**
   * @param {string} name
   * @param {{ kind?: string }} [options]
   */
  constructor(name, options = {}) {
    this.name = name || 'Combatant';
    this.kind = options.kind || 'combatant';
    /** @type {import('./Weapon.js').Weapon[]} */
    this.weapons = [];
    /** @type {import('./Weapon.js').Weapon | null} */
    this.selectedWeapon = null;
  }

  /**
   * @param {import('./Weapon.js').Weapon} weapon
   */
  addWeapon(weapon) {
    if (!(weapon instanceof Weapon)) {
      throw new Error('addWeapon expects a Weapon instance.');
    }
    if (this.weapons.includes(weapon)) return weapon;
    this.weapons.push(weapon);
    if (!this.selectedWeapon) this.selectedWeapon = weapon;
    return weapon;
  }

  /**
   * @param {import('./Weapon.js').Weapon} weapon
   */
  removeWeapon(weapon) {
    const index = this.weapons.indexOf(weapon);
    if (index < 0) return false;
    this.weapons.splice(index, 1);
    if (this.selectedWeapon === weapon) {
      this.selectedWeapon = this.weapons[0] || null;
    }
    return true;
  }

  /**
   * @param {import('./Weapon.js').Weapon} weapon
   */
  selectWeapon(weapon) {
    if (!weapon) {
      if (this.weapons.length === 0) {
        this.selectedWeapon = null;
        return true;
      }
      return false;
    }
    if (!this.weapons.includes(weapon)) return false;
    this.selectedWeapon = weapon;
    return true;
  }

  /** Restore starting ammo on every weapon and select the first one (New Game). */
  resetLoadout() {
    for (const weapon of this.weapons) weapon.resetAmmo();
    this.selectedWeapon = this.weapons[0] || null;
  }

  /**
   * Selected weapon and ammo per weapon, for a save file.
   * @returns {{ selected: number, ammo: number[] }}
   */
  snapshot() {
    return {
      selected: Math.max(0, this.weapons.indexOf(this.selectedWeapon)),
      ammo: this.weapons.map((weapon) => weapon.currentAmmo),
    };
  }

  /**
   * Put the ammo and the selected weapon back as saved.
   * A weapon without a saved value keeps its present ammo. Ammo never exceeds the maximum.
   * @param {{ selected: number, ammo: number[] } | null} data
   * @returns {boolean} True when the data was applied.
   */
  restore(data) {
    if (!data || !Array.isArray(data.ammo)) return false;
    this.weapons.forEach((weapon, index) => {
      const ammo = data.ammo[index];
      if (Number.isFinite(ammo)) weapon.currentAmmo = Math.max(0, Math.min(weapon.maxAmmo, Math.floor(ammo)));
    });
    this.selectedWeapon = this.weapons[data.selected] || this.weapons[0] || null;
    return true;
  }

  /** Selected weapon if present and able to fire. */
  getReadyWeapon() {
    const weapon = this.selectedWeapon;
    if (!weapon || !this.weapons.includes(weapon)) return null;
    return weapon.canFire() ? weapon : null;
  }

  /**
   * Cycle selected weapon. No-op when fewer than two weapons.
   * Empty weapons remain selectable. Ammo is unchanged.
   * @param {number} delta  +1 next, -1 previous
   */
  cycleWeapon(delta = 1) {
    if (this.weapons.length <= 1) return this.selectedWeapon;
    const step = delta < 0 ? -1 : 1;
    let index = this.weapons.indexOf(this.selectedWeapon);
    if (index < 0) index = 0;
    const next = (index + step + this.weapons.length) % this.weapons.length;
    this.selectedWeapon = this.weapons[next];
    return this.selectedWeapon;
  }
}
