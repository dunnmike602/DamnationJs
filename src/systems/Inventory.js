/**
 * Truck / field kit inventory.
 * Cargo weight is derived only from item list (qty × weightKg).
 */

/** Items with no weightKg are treated as weightless unless a default is set. */
export const DEFAULT_ITEM_WEIGHT_KG = 0;

/**
 * @param {object} item
 * @param {number} [defaultWeightKg]
 */
export function unitWeightKg(item, defaultWeightKg = DEFAULT_ITEM_WEIGHT_KG) {
  if (item?.weightless) return 0;
  const w = Number(item?.weightKg);
  if (Number.isFinite(w) && w >= 0) return w;
  const fallback = Number(defaultWeightKg);
  return Number.isFinite(fallback) && fallback >= 0 ? fallback : 0;
}

/**
 * @param {object} item
 */
export function itemQuantity(item) {
  const qty = Number(item?.qty ?? item?.quantity ?? 1);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return Math.floor(qty);
}

/**
 * @param {object} item
 * @param {number} [defaultWeightKg]
 */
export function itemWeightKg(item, defaultWeightKg = DEFAULT_ITEM_WEIGHT_KG) {
  return unitWeightKg(item, defaultWeightKg) * itemQuantity(item);
}

/**
 * @param {Iterable<object> | object[] | null | undefined} items
 * @param {number} [defaultWeightKg]
 */
export function inventoryWeightKg(items, defaultWeightKg = DEFAULT_ITEM_WEIGHT_KG) {
  if (!items) return 0;
  let sum = 0;
  for (const item of items) sum += itemWeightKg(item, defaultWeightKg);
  return sum;
}

/**
 * @param {object} raw
 * @returns {object | null}
 */
export function normalizeInventoryItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || raw.name || '').trim();
  if (!id) return null;
  const qty = itemQuantity(raw);
  if (qty <= 0) return null;
  const weight = Number(raw.weightKg);
  const item = {
    id,
    name: String(raw.name || id),
    category: String(raw.category || 'Miscellaneous'),
    qty,
    description: String(raw.description || ''),
    weightKg: Number.isFinite(weight) && weight >= 0 ? weight : DEFAULT_ITEM_WEIGHT_KG,
    weightless: !!raw.weightless,
  };
  if (typeof raw.placeable === 'boolean') item.placeable = raw.placeable;
  return item;
}

export class Inventory {
  /**
   * @param {{
   *   maxCapacityKg?: number,
   *   defaultWeightKg?: number,
   *   onChange?: (() => void) | null,
   * }} [opts]
   */
  constructor(opts = {}) {
    /** @type {object[]} */
    this.items = [];
    this.maxCapacityKg = Number.isFinite(opts.maxCapacityKg) && opts.maxCapacityKg > 0
      ? opts.maxCapacityKg
      : Infinity;
    this.defaultWeightKg = Number.isFinite(opts.defaultWeightKg)
      ? Math.max(0, opts.defaultWeightKg)
      : DEFAULT_ITEM_WEIGHT_KG;
    /** Weight carried by the vehicle outside this list, for example installed equipment. */
    this.getExternalWeightKg = typeof opts.getExternalWeightKg === 'function'
      ? opts.getExternalWeightKg
      : () => 0;
    /** @type {(() => void) | null} */
    this.onChange = opts.onChange ?? null;
  }

  totalWeightKg() {
    return inventoryWeightKg(this.items, this.defaultWeightKg);
  }

  /** Inventory weight plus weight carried outside the inventory. */
  payloadWeightKg() {
    const external = Number(this.getExternalWeightKg());
    return this.totalWeightKg() + (Number.isFinite(external) && external > 0 ? external : 0);
  }

  remainingCapacityKg() {
    if (!Number.isFinite(this.maxCapacityKg)) return Infinity;
    return Math.max(0, this.maxCapacityKg - this.payloadWeightKg());
  }

  loadFraction() {
    if (!Number.isFinite(this.maxCapacityKg) || !(this.maxCapacityKg > 0)) return 0;
    return Math.min(1, this.payloadWeightKg() / this.maxCapacityKg);
  }

  /**
   * @param {object} item
   * @param {number} [qty]
   */
  weightFor(item, qty) {
    const copy = { ...item, qty: qty ?? itemQuantity(item) };
    return itemWeightKg(copy, this.defaultWeightKg);
  }

  /**
   * @param {object} item
   * @param {number} [qty]
   */
  canAdd(item, qty) {
    const addQty = qty != null ? Math.max(0, Math.floor(Number(qty) || 0)) : itemQuantity(item);
    if (addQty <= 0) return false;
    const addWeight = this.weightFor(item, addQty);
    if (!Number.isFinite(this.maxCapacityKg)) return true;
    return this.payloadWeightKg() + addWeight <= this.maxCapacityKg + 1e-6;
  }

  /**
   * Add or stack an item. Returns false when capacity would be exceeded.
   * @param {object} raw
   * @param {number} [qty]
   */
  add(raw, qty, { ignoreCapacity = false } = {}) {
    const base = normalizeInventoryItem({
      ...raw,
      qty: qty != null ? qty : raw?.qty ?? raw?.quantity ?? 1,
    });
    if (!base) return false;
    if (!ignoreCapacity && !this.canAdd(base, base.qty)) return false;

    const existing = this.items.find((entry) => entry.id === base.id);
    if (existing) {
      existing.qty += base.qty;
      if (base.name) existing.name = base.name;
      if (base.category) existing.category = base.category;
      if (base.description) existing.description = base.description;
      if (Number.isFinite(base.weightKg)) existing.weightKg = base.weightKg;
    } else {
      this.items.push(base);
    }
    this.notify();
    return true;
  }

  /**
   * @param {string} id
   * @param {number} [qty] Omit to remove the whole stack.
   */
  remove(id, qty) {
    const index = this.items.findIndex((entry) => entry.id === id);
    if (index < 0) return false;
    const entry = this.items[index];
    if (qty == null) {
      this.items.splice(index, 1);
      this.notify();
      return true;
    }
    const take = Math.max(0, Math.floor(Number(qty) || 0));
    if (take <= 0) return false;
    if (take >= entry.qty) this.items.splice(index, 1);
    else entry.qty -= take;
    this.notify();
    return true;
  }

  /**
   * Move quantity from this inventory into another (capacity-checked on destination).
   * @param {Inventory} dest
   * @param {string} id
   * @param {number} qty
   */
  transferTo(dest, id, qty) {
    if (!dest || dest === this) return false;
    const entry = this.items.find((item) => item.id === id);
    if (!entry) return false;
    const take = Math.max(0, Math.floor(Number(qty) || 0));
    if (take <= 0 || take > entry.qty) return false;
    const slice = { ...entry, qty: take };
    if (!dest.canAdd(slice, take)) return false;
    if (!dest.add(slice, take)) return false;
    this.remove(id, take);
    return true;
  }

  clear() {
    if (!this.items.length) return;
    this.items.length = 0;
    this.notify();
  }

  notify() {
    this.onChange?.();
  }

  toJSON() {
    return {
      items: this.items.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        qty: item.qty,
        description: item.description,
        weightKg: item.weightKg,
        weightless: !!item.weightless,
        ...(typeof item.placeable === 'boolean' ? { placeable: item.placeable } : {}),
      })),
    };
  }

  /**
   * @param {{ items?: object[] } | object[] | null | undefined} data
   */
  applyJSON(data) {
    this.items.length = 0;
    const list = Array.isArray(data) ? data : data?.items;
    if (!Array.isArray(list)) {
      this.notify();
      return;
    }
    for (const raw of list) {
      const item = normalizeInventoryItem(raw);
      if (!item) continue;
      // Load may exceed capacity after profile changes; keep saved contents authoritative.
      const existing = this.items.find((entry) => entry.id === item.id);
      if (existing) existing.qty += item.qty;
      else this.items.push(item);
    }
    this.notify();
  }
}
