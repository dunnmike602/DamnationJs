import { describe, expect, it } from 'vitest';
import { Inventory } from '../../systems/Inventory.js';
import { createInventoryItem } from '../../systems/ItemCatalog.js';
import { LEGACY_HELLHOUND_EQUIPMENT, VehicleEquipment } from '../VehicleEquipment.js';

function setup() {
  const equipment = new VehicleEquipment();
  const inventory = new Inventory({
    maxCapacityKg: 1000,
    getExternalWeightKg: () => equipment.installedWeightKg(),
  });
  inventory.add(createInventoryItem('browning-machine-gun'));
  inventory.add(createInventoryItem('searchlight'));
  return { equipment, inventory };
}

describe('vehicle equipment', () => {
  it('defines four Hellhound slots', () => {
    const equipment = new VehicleEquipment();
    expect(equipment.definitions.map((slot) => slot.label)).toEqual([
      'Weapon 1', 'Weapon 2', 'Equipment 1', 'Equipment 2',
    ]);
    expect(equipment.installedItems()).toEqual([]);
  });

  it('moves an item from the inventory into a compatible slot and returns it', () => {
    const { equipment, inventory } = setup();
    expect(equipment.install('weapon-2', 'browning-machine-gun', inventory, 1000)).toBe(true);
    expect(inventory.items.map((item) => item.id)).toEqual(['searchlight']);
    expect(equipment.itemIn('weapon-2')).toBe('browning-machine-gun');
    expect(equipment.hasFunction('gun')).toBe(true);

    expect(equipment.remove('weapon-2', inventory)).toBe(true);
    expect(equipment.itemIn('weapon-2')).toBeNull();
    expect(inventory.items.map((item) => item.id).sort()).toEqual(['browning-machine-gun', 'searchlight']);
  });

  it('rejects incompatible installation without changing either list', () => {
    const { equipment, inventory } = setup();
    expect(equipment.install('equipment-1', 'browning-machine-gun', inventory, 1000)).toBe(false);
    expect(equipment.install('weapon-1', 'searchlight', inventory, 1000)).toBe(false);
    expect(equipment.installedItems()).toEqual([]);
    expect(inventory.items).toHaveLength(2);
  });

  it('counts installed equipment once in the payload', () => {
    const { equipment, inventory } = setup();
    inventory.add({ id: 'cargo', name: 'Cargo', category: 'Other', qty: 1, weightKg: 100 });
    equipment.install('weapon-1', 'browning-machine-gun', inventory, 1000);
    equipment.install('equipment-1', 'searchlight', inventory, 1000);
    expect(inventory.totalWeightKg()).toBe(100);
    expect(inventory.payloadWeightKg()).toBe(135);
    expect(inventory.payloadWeightKg()).toBe(inventory.totalWeightKg() + equipment.installedWeightKg());
  });

  it('keeps the payload unchanged when an item moves between the inventory and a slot', () => {
    const { equipment, inventory } = setup();
    const before = inventory.payloadWeightKg();
    equipment.install('weapon-1', 'browning-machine-gun', inventory, 1000);
    expect(inventory.payloadWeightKg()).toBe(before);
    equipment.remove('weapon-1', inventory);
    expect(inventory.payloadWeightKg()).toBe(before);
  });

  it('rejects adding inventory weight that exceeds capacity with installed equipment', () => {
    const { equipment, inventory } = setup();
    equipment.install('weapon-1', 'browning-machine-gun', inventory, 1000);
    expect(inventory.add({ id: 'heavy', name: 'Heavy', category: 'Other', qty: 1, weightKg: 980 })).toBe(false);
  });

  it('saves and restores slot contents', () => {
    const { equipment, inventory } = setup();
    equipment.install('equipment-2', 'searchlight', inventory, 1000);
    const saved = JSON.parse(JSON.stringify(equipment.toJSON()));
    const restored = new VehicleEquipment();
    restored.applySlots(saved.slots);
    expect(restored.itemIn('equipment-2')).toBe('searchlight');
    expect(saved.vehicleId).toBe('hellhound');

    restored.applySlots(LEGACY_HELLHOUND_EQUIPMENT);
    expect(restored.itemIn('weapon-1')).toBe('browning-machine-gun');
    expect(restored.itemIn('equipment-1')).toBe('searchlight');
  });
});
