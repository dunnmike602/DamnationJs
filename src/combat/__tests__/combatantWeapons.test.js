import { describe, it, expect } from 'vitest';
import {
  Combatant,
  Weapon,
  createBulletType,
  createBrowning50,
  BMG_50,
  BROWNING_50_EMPTY_SOUND,
  Npc,
  NpcTruck,
} from '../index.js';

describe('combatant weapons', () => {
  it('keeps selectedWeapon null when there are no weapons', () => {
    const c = new Combatant('Solo');
    expect(c.weapons).toHaveLength(0);
    expect(c.selectedWeapon).toBeNull();
  });

  it('auto-selects the first weapon added', () => {
    const c = new Combatant('Armed');
    const gun = createBrowning50();
    c.addWeapon(gun);
    expect(c.selectedWeapon).toBe(gun);
  });

  it('rejects selecting a weapon not in the collection', () => {
    const c = new Combatant('Armed');
    const owned = createBrowning50();
    const foreign = createBrowning50();
    c.addWeapon(owned);
    expect(c.selectWeapon(foreign)).toBe(false);
    expect(c.selectedWeapon).toBe(owned);
  });

  it('reselects another weapon when the selected one is removed', () => {
    const c = new Combatant('Dual');
    const a = createBrowning50({ startingAmmo: 10 });
    const b = new Weapon({
      name: 'Spare',
      bulletType: BMG_50,
      startingAmmo: 5,
      emptyAmmoSound: BROWNING_50_EMPTY_SOUND,
    });
    c.addWeapon(a);
    c.addWeapon(b);
    expect(c.selectedWeapon).toBe(a);
    c.removeWeapon(a);
    expect(c.selectedWeapon).toBe(b);
  });

  it('clears selectedWeapon when the last weapon is removed', () => {
    const c = new Combatant('Armed');
    const gun = createBrowning50();
    c.addWeapon(gun);
    c.removeWeapon(gun);
    expect(c.weapons).toHaveLength(0);
    expect(c.selectedWeapon).toBeNull();
  });

  it('decrements ammo on consume and never goes below zero', () => {
    const gun = createBrowning50({ startingAmmo: 3, currentAmmo: 3 });
    expect(gun.tryConsume(1)).toBe(1);
    expect(gun.currentAmmo).toBe(2);
    expect(gun.tryConsume(5)).toBe(2);
    expect(gun.currentAmmo).toBe(0);
    expect(gun.canFire()).toBe(false);
    expect(gun.tryConsume(1)).toBe(0);
  });

  it('does not reset ammo when switching weapons', () => {
    const c = new Combatant('Dual');
    const a = createBrowning50({ startingAmmo: 100, currentAmmo: 100 });
    const b = new Weapon({
      name: 'Spare',
      bulletType: BMG_50,
      startingAmmo: 50,
      currentAmmo: 50,
      emptyAmmoSound: null,
    });
    c.addWeapon(a);
    c.addWeapon(b);
    a.tryConsume(7);
    c.selectWeapon(b);
    c.selectWeapon(a);
    expect(a.currentAmmo).toBe(93);
    expect(b.currentAmmo).toBe(50);
  });

  it('empty weapon reports cannot fire without consuming', () => {
    const gun = createBrowning50({ startingAmmo: 1, currentAmmo: 0 });
    expect(gun.canFire()).toBe(false);
    expect(gun.tryConsume(1)).toBe(0);
    expect(gun.currentAmmo).toBe(0);
  });

  it('configures the Browning with 1000 BMG rounds and empty click', () => {
    const gun = createBrowning50();
    expect(gun.name).toBe('.50 Browning Machine Gun');
    expect(gun.bulletType).toBe(BMG_50);
    expect(gun.bulletType.name).toBe('.50 BMG');
    expect(gun.startingAmmo).toBe(1000);
    expect(gun.currentAmmo).toBe(1000);
    expect(gun.emptyAmmoSound).toBe(BROWNING_50_EMPTY_SOUND);
    expect(gun.bulletType.ricochetBehaviour).toBe('material-table');
    expect(gun.bulletType.impactSounds.metal).toContain('ricochet1.mp3');
  });

  it('shares the Combatant pattern across Player-like, Truck-like, NPC, and NpcTruck', () => {
    const kinds = [
      new Combatant('Player', { kind: 'player' }),
      new Combatant('Truck', { kind: 'truck' }),
      new Npc(),
      new NpcTruck(),
    ];
    for (const c of kinds) {
      expect(c.selectedWeapon).toBeNull();
      const gun = createBrowning50({ startingAmmo: 10 });
      c.addWeapon(gun);
      expect(c.selectedWeapon).toBe(gun);
      expect(c.weapons).toContain(gun);
    }
  });

  it('replenish respects maxAmmo', () => {
    const gun = createBrowning50({ startingAmmo: 10, currentAmmo: 2 });
    expect(gun.replenish(100)).toBe(8);
    expect(gun.currentAmmo).toBe(10);
  });
});

describe('bullet type factory', () => {
  it('creates extensible ammunition definitions', () => {
    const custom = createBulletType({
      id: 'test-round',
      name: 'Test Round',
      impactSounds: { sand: '/sounds/Effects/sand.mp3' },
    });
    expect(custom.ricochetBehaviour).toBe('material-table');
    expect(custom.impactSounds.sand).toBe('/sounds/Effects/sand.mp3');
  });
});
