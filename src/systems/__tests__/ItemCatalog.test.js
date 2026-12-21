import { describe, expect, it } from 'vitest';
import {
  ITEM_CATEGORIES,
  ITEM_CATALOG,
  addPlaceableToInventory,
  createInventoryItem,
  getItemDefinition,
  isPlaceableItem,
} from '../ItemCatalog.js';
import { Inventory } from '../Inventory.js';

describe('item catalogue', () => {
  it('defines the Browning machine gun as a placeable weapon weighing 25 kg', () => {
    expect(getItemDefinition('browning-machine-gun')).toMatchObject({
      name: 'Browning Machine Gun and Assembly',
      placeable: true,
      category: ITEM_CATEGORIES.WEAPON,
      weightKg: 25,
      model: 'models/truck/Guns/gun1.glb',
    });
  });

  it('defines the searchlight as placeable truck equipment weighing 10 kg', () => {
    expect(getItemDefinition('searchlight')).toMatchObject({
      name: 'Searchlight',
      placeable: true,
      category: ITEM_CATEGORIES.TRUCK_EQUIPMENT,
      weightKg: 10,
      model: 'models/equipment/spotlight1.glb',
    });
  });

  it('supports the Weapon, Truck Equipment and Other categories', () => {
    expect(Object.values(ITEM_CATEGORIES)).toEqual(['Weapon', 'Truck Equipment', 'Other']);
    expect(Object.values(ITEM_CATALOG).every((item) => Object.values(ITEM_CATEGORIES).includes(item.category))).toBe(true);
  });

  it('adds only placeable catalogue items to an inventory', () => {
    const inventory = new Inventory({ maxCapacityKg: 1000 });
    expect(isPlaceableItem('browning-machine-gun')).toBe(true);
    expect(addPlaceableToInventory(inventory, 'browning-machine-gun')).toBe(true);
    expect(addPlaceableToInventory(inventory, 'unknown-object')).toBe(false);
    expect(inventory.items).toHaveLength(1);
    expect(inventory.totalWeightKg()).toBe(25);
  });

  it('keeps the placeable flag when an inventory is saved and loaded', () => {
    const inventory = new Inventory();
    inventory.add(createInventoryItem('searchlight'));
    const saved = JSON.parse(JSON.stringify(inventory.toJSON()));
    const restored = new Inventory();
    restored.applyJSON(saved);
    expect(restored.items[0]).toMatchObject({
      id: 'searchlight',
      category: 'Truck Equipment',
      weightKg: 10,
      placeable: true,
    });
  });
});
