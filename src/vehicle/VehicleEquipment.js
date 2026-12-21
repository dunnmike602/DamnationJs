import { ITEM_CATEGORIES, getItemDefinition, itemWeightFromDefinition } from '../systems/ItemCatalog.js';

export const HELLHOUND_ID = 'hellhound';

/**
 * Equipment slots are configuration for each vehicle.
 * `accepts` names the item category that the slot accepts.
 */
export const VEHICLE_EQUIPMENT_SLOTS = Object.freeze({
  [HELLHOUND_ID]: Object.freeze([
    Object.freeze({ id: 'weapon-1', label: 'Weapon 1', accepts: ITEM_CATEGORIES.WEAPON, socket: 'WEAPON_1' }),
    Object.freeze({ id: 'weapon-2', label: 'Weapon 2', accepts: ITEM_CATEGORIES.WEAPON, socket: 'WEAPON_2' }),
    Object.freeze({ id: 'equipment-1', label: 'Equipment 1', accepts: ITEM_CATEGORIES.TRUCK_EQUIPMENT, socket: 'EQUIP_1' }),
    Object.freeze({ id: 'equipment-2', label: 'Equipment 2', accepts: ITEM_CATEGORIES.TRUCK_EQUIPMENT, socket: 'EQUIP_2' }),
  ]),
});

/** Equipment that saves from before the Workshop had mounted on the Hellhound. */
export const LEGACY_HELLHOUND_EQUIPMENT = Object.freeze({
  'weapon-1': 'browning-machine-gun',
  'equipment-1': 'searchlight',
});

export function slotsForVehicle(vehicleId) {
  return VEHICLE_EQUIPMENT_SLOTS[vehicleId] ?? [];
}

/**
 * Installed equipment for one vehicle.
 * Installed items are stored here and are not stored in the truck inventory.
 */
export class VehicleEquipment {
  constructor(vehicleId = HELLHOUND_ID) {
    this.vehicleId = vehicleId;
    /** @type {Record<string, string | null>} */
    this.slots = {};
    for (const slot of slotsForVehicle(vehicleId)) this.slots[slot.id] = null;
    /** @type {(() => void) | null} */
    this.onChange = null;
  }

  get definitions() {
    return slotsForVehicle(this.vehicleId);
  }

  slotDefinition(slotId) {
    return this.definitions.find((slot) => slot.id === slotId) ?? null;
  }

  itemIn(slotId) {
    return this.slots[slotId] ?? null;
  }

  installedItems() {
    return Object.entries(this.slots)
      .filter(([, itemId]) => !!itemId)
      .map(([slotId, itemId]) => ({ slotId, itemId }));
  }

  hasFunction(functionId) {
    return this.installedItems().some(({ itemId }) => getItemDefinition(itemId)?.functionId === functionId);
  }

  /** Slot that holds an item with the given function, or null. */
  slotWithFunction(functionId) {
    return this.installedItems().find(({ itemId }) => getItemDefinition(itemId)?.functionId === functionId)?.slotId ?? null;
  }

  installedWeightKg() {
    return this.installedItems().reduce((sum, { itemId }) => sum + itemWeightFromDefinition(itemId), 0);
  }

  canInstall(slotId, itemId) {
    const slot = this.slotDefinition(slotId);
    const definition = getItemDefinition(itemId);
    if (!slot || !definition || definition.placeable !== true) return false;
    if (slot.accepts !== definition.category) return false;
    return !this.slots[slotId];
  }

  /**
   * Move one item from the truck inventory into a slot.
   * The operation changes nothing when any check fails.
   */
  install(slotId, itemId, inventory, capacityKg = Infinity) {
    if (!inventory || !this.canInstall(slotId, itemId)) return false;
    const entry = inventory.items.find((item) => item.id === itemId);
    if (!entry || entry.qty < 1) return false;
    if (Number.isFinite(capacityKg)) {
      const total = inventory.totalWeightKg() + this.installedWeightKg();
      if (total > capacityKg + 1e-6) return false;
    }
    if (!inventory.remove(itemId, 1)) return false;
    this.slots[slotId] = itemId;
    this.onChange?.();
    return true;
  }

  /** Return the installed item to the truck inventory. */
  remove(slotId, inventory) {
    const itemId = this.slots[slotId];
    if (!itemId || !inventory) return false;
    const definition = getItemDefinition(itemId);
    if (!definition) return false;
    const added = inventory.add({
      id: definition.id,
      name: definition.name,
      category: definition.category,
      description: definition.description,
      weightKg: definition.weightKg,
      placeable: definition.placeable,
      qty: 1,
    }, 1, { ignoreCapacity: true });
    if (!added) return false;
    this.slots[slotId] = null;
    this.onChange?.();
    return true;
  }

  clear() {
    for (const slotId of Object.keys(this.slots)) this.slots[slotId] = null;
    this.onChange?.();
  }

  applySlots(slots) {
    for (const slot of this.definitions) {
      const itemId = slots?.[slot.id];
      this.slots[slot.id] = typeof itemId === 'string' && this.canInstallCategory(slot, itemId) ? itemId : null;
    }
    this.onChange?.();
  }

  canInstallCategory(slot, itemId) {
    const definition = getItemDefinition(itemId);
    return !!definition && definition.placeable === true && definition.category === slot.accepts;
  }

  toJSON() {
    return {
      vehicleId: this.vehicleId,
      slots: { ...this.slots },
    };
  }
}
