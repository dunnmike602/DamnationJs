import { describe, expect, it } from 'vitest';
import { Weapon, createBulletType } from '../index.js';

function makeGun(overrides = {}) {
  return new Weapon({
    name: 'Test Gun',
    bulletType: createBulletType({ id: 'test', name: 'Test' }),
    startingAmmo: 30,
    maxAmmo: 30,
    ...overrides,
  });
}

describe('weapon reload rules', () => {
  it('fills the magazine to maxAmmo and returns the rounds added', () => {
    const gun = makeGun({ currentAmmo: 7 });
    expect(gun.reload()).toBe(23);
    expect(gun.currentAmmo).toBe(30);
  });

  it('adds nothing when the magazine is already full', () => {
    const gun = makeGun({ currentAmmo: 30 });
    expect(gun.reload()).toBe(0);
    expect(gun.currentAmmo).toBe(30);
  });

  it('fills from empty', () => {
    const gun = makeGun({ currentAmmo: 0 });
    expect(gun.canFire()).toBe(false);
    expect(gun.reload()).toBe(30);
    expect(gun.canFire()).toBe(true);
  });

  it('does not exceed maxAmmo when maxAmmo is below startingAmmo', () => {
    const gun = makeGun({ startingAmmo: 10, maxAmmo: 10, currentAmmo: 3 });
    expect(gun.reload()).toBe(7);
    expect(gun.currentAmmo).toBe(10);
  });

  it('reload uses replenish, so it respects the max clamp', () => {
    const gun = makeGun({ startingAmmo: 5, maxAmmo: 5, currentAmmo: 1 });
    gun.replenish(100);
    expect(gun.currentAmmo).toBe(5);
    expect(gun.reload()).toBe(0);
  });

  it('resetAmmo restores the starting count after a reload', () => {
    const gun = makeGun({ startingAmmo: 12, maxAmmo: 30, currentAmmo: 2 });
    gun.reload();
    expect(gun.currentAmmo).toBe(30);
    gun.resetAmmo();
    expect(gun.currentAmmo).toBe(12);
  });
});
