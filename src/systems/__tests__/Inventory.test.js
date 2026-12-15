import { describe, it, expect } from 'vitest';
import {
  Inventory,
  itemWeightKg,
  inventoryWeightKg,
} from '../Inventory.js';

describe('Inventory cargo weight', () => {
  it('computes stack weight as qty × unit weight', () => {
    expect(itemWeightKg({ weightKg: 12.5, qty: 4 })).toBe(50);
    expect(inventoryWeightKg([
      { weightKg: 10, qty: 2 },
      { weightKg: 5, qty: 1 },
    ])).toBe(25);
  });

  it('treats missing weight as weightless by default', () => {
    expect(itemWeightKg({ id: 'x', qty: 3 })).toBe(0);
  });

  it('enforces max capacity on add and transfer', () => {
    const truck = new Inventory({ maxCapacityKg: 1000 });
    expect(truck.add({ id: 'crate', name: 'Crate', weightKg: 400, qty: 2 })).toBe(true);
    expect(truck.totalWeightKg()).toBe(800);
    expect(truck.add({ id: 'crate', weightKg: 400, qty: 1 })).toBe(false);
    expect(truck.totalWeightKg()).toBe(800);

    const other = new Inventory({ maxCapacityKg: 500 });
    expect(truck.transferTo(other, 'crate', 2)).toBe(false);
    expect(truck.transferTo(other, 'crate', 1)).toBe(true);
    expect(truck.totalWeightKg()).toBe(400);
    expect(other.totalWeightKg()).toBe(400);
  });

  it('restores items from JSON without dropping over-capacity saves', () => {
    const inv = new Inventory({ maxCapacityKg: 100 });
    inv.applyJSON({
      items: [{ id: 'heavy', name: 'Heavy', weightKg: 80, qty: 2 }],
    });
    expect(inv.totalWeightKg()).toBe(160);
  });
});
