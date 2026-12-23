import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/PhysicsWorld.js';
import { Truck } from '../Truck.js';

describe('truck weapon loadout', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  function makeTruck() {
    const world = new PhysicsWorld(RAPIER);
    return { world, truck: new Truck(world) };
  }

  it('shows no selected weapon until a gun is installed', () => {
    const { world, truck } = makeTruck();
    expect(truck.equipment.hasFunction('gun')).toBe(false);
    expect(truck.selectedWeapon).toBeNull();
    expect(truck.combatant.weapons).toHaveLength(1);

    truck.equipment.slots['weapon-1'] = 'browning-machine-gun';
    truck.applyEquipmentVisibility();
    expect(truck.selectedWeapon?.name).toBe('.50 Browning Machine Gun');

    const ammo = truck.selectedWeapon.currentAmmo;
    truck.equipment.slots['weapon-1'] = null;
    truck.applyEquipmentVisibility();
    expect(truck.selectedWeapon).toBeNull();
    expect(truck.combatant.weapons[0].currentAmmo).toBe(ammo);
    world.dispose();
  });

  it('keeps the gun hidden after a loadout reset when nothing is installed', () => {
    const { world, truck } = makeTruck();
    truck.combatant.resetLoadout();
    expect(truck.selectedWeapon?.name).toBe('.50 Browning Machine Gun');
    truck.applyEquipmentVisibility();
    expect(truck.selectedWeapon).toBeNull();
    world.dispose();
  });
});
