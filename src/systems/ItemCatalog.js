/**
 * Item definitions for inventory and vehicle equipment.
 * Placeable is separate from the functional category.
 */

export const ITEM_CATEGORIES = Object.freeze({
  WEAPON: 'Weapon',
  TRUCK_EQUIPMENT: 'Truck Equipment',
  OTHER: 'Other',
});

export const ITEM_CATEGORY_LIST = Object.freeze(Object.values(ITEM_CATEGORIES));

/**
 * @typedef {object} ItemDefinition
 * @property {string} id
 * @property {string} name
 * @property {boolean} placeable
 * @property {'Weapon' | 'Truck Equipment' | 'Other'} category
 * @property {number} weightKg
 * @property {string} model
 * @property {string} iconSource  Model used to render the 2D item image.
 * @property {string} description
 * @property {'gun' | 'searchlight' | null} [functionId]
 */

/** @type {Readonly<Record<string, Readonly<ItemDefinition>>>} */
export const ITEM_CATALOG = Object.freeze({
  'browning-machine-gun': Object.freeze({
    id: 'browning-machine-gun',
    name: 'Browning Machine Gun and Assembly',
    placeable: true,
    category: ITEM_CATEGORIES.WEAPON,
    weightKg: 25,
    model: 'models/truck/Guns/gun1.glb',
    iconSource: 'models/truck/Guns/gun1.glb',
    description: 'Browning machine gun and its assembly for installation on a vehicle weapon slot.',
    functionId: 'gun',
  }),
  searchlight: Object.freeze({
    id: 'searchlight',
    name: 'Searchlight',
    placeable: true,
    category: ITEM_CATEGORIES.TRUCK_EQUIPMENT,
    weightKg: 10,
    model: 'models/equipment/spotlight1.glb',
    iconSource: 'models/equipment/spotlight1.glb',
    description: 'Vehicle searchlight for installation on a truck equipment slot.',
    functionId: 'searchlight',
  }),
});

/** @param {string} id */
export function getItemDefinition(id) {
  return Object.prototype.hasOwnProperty.call(ITEM_CATALOG, id) ? ITEM_CATALOG[id] : null;
}

/** Weight of one catalogue item, in kilograms. */
export function itemWeightFromDefinition(id) {
  return getItemDefinition(id)?.weightKg ?? 0;
}

/** True only when the catalogue marks the item as Placeable. */
export function isPlaceableItem(id) {
  return getItemDefinition(id)?.placeable === true;
}

/** Inventory entry built from a catalogue definition. */
export function createInventoryItem(id, qty = 1) {
  const definition = getItemDefinition(id);
  if (!definition) return null;
  return {
    id: definition.id,
    name: definition.name,
    category: definition.category,
    qty,
    description: definition.description,
    weightKg: definition.weightKg,
    weightless: false,
    placeable: definition.placeable,
  };
}

/**
 * Add a catalogue item to an inventory only when it is Placeable.
 * @param {{ add: (item: object, qty?: number) => boolean } | null | undefined} inventory
 */
export function addPlaceableToInventory(inventory, id, qty = 1) {
  if (!inventory || !isPlaceableItem(id)) return false;
  const item = createInventoryItem(id, qty);
  if (!item) return false;
  return inventory.add(item, qty);
}
