import {
  PLACEHOLDER_CARRY_CAP_KG,
  PLACEHOLDER_INVENTORY,
} from './placeholders.js';
import { getItemImage, loadItemImages, onItemImagesReady } from './ItemImages.js';

/** Catalogue categories that belong to the existing inventory filters. */
const CATEGORY_FILTERS = {
  Weapon: 'Weapons',
  'Truck Equipment': 'Equipment',
  Other: 'Miscellaneous',
};

function matchesCategory(itemCategory, filter) {
  if (filter === 'All') return true;
  return itemCategory === filter || CATEGORY_FILTERS[itemCategory] === filter;
}

const CATEGORIES = [
  'All',
  'Weapons',
  'Equipment',
  'Consumables',
  'Medical',
  'Vehicle',
  'Miscellaneous',
];

/**
 * @param {ParentNode} root
 * @param {{
 *   getLiveItems?: () => object[],
 *   getCargoWeightKg?: () => number,
 *   getCargoCapacityKg?: () => number | null,
 * }} [hooks]
 */
export function bindInventoryScreen(root, hooks = {}) {
  const grid = root.querySelector('[data-inv-grid]');
  const detail = root.querySelector('[data-inv-detail]');
  const cats = root.querySelector('[data-inv-cats]');
  const weightEl = root.querySelector('[data-inv-weight]');
  const noteEl = root.querySelector('[data-inv-note]');
  const cargoRoot = root.querySelector('[data-inv-cargo]');
  const fillEl = root.querySelector('[data-inv-cargo-fill]');
  const barEl = root.querySelector('[data-inv-cargo-bar]');
  /** @type {string} */
  let category = 'All';
  /** @type {string | null} */
  let selectedId = null;
  const hasLiveHook = typeof hooks.getLiveItems === 'function';

  function items() {
    if (hasLiveHook) {
      const live = hooks.getLiveItems?.() || [];
      return (Array.isArray(live) ? live : []).map((item) => ({
        id: String(item.id ?? item.name ?? ''),
        name: String(item.name ?? 'Item'),
        category: String(item.category ?? 'Miscellaneous'),
        qty: Number(item.qty ?? item.quantity ?? 1) || 1,
        description: String(item.description ?? ''),
        weightKg: typeof item.weightKg === 'number' ? item.weightKg : 0,
        placeholder: false,
      }));
    }
    return [...PLACEHOLDER_INVENTORY];
  }

  function cargoStats(list) {
    if (typeof hooks.getCargoWeightKg === 'function' || typeof hooks.getCargoCapacityKg === 'function') {
      const weight = typeof hooks.getCargoWeightKg === 'function'
        ? Number(hooks.getCargoWeightKg()) || 0
        : list.reduce(
          (sum, item) => sum + (Number(item.weightKg) || 0) * (Number(item.qty) || 0),
          0,
        );
      const capacityRaw = typeof hooks.getCargoCapacityKg === 'function'
        ? hooks.getCargoCapacityKg()
        : null;
      const capacity = Number.isFinite(capacityRaw) && /** @type {number} */ (capacityRaw) > 0
        ? /** @type {number} */ (capacityRaw)
        : null;
      return { weight, capacity };
    }
    const weight = list.reduce(
      (sum, item) => sum + (Number(item.weightKg) || 0) * (Number(item.qty) || 0),
      0,
    );
    return { weight, capacity: PLACEHOLDER_CARRY_CAP_KG };
  }

  function formatKg(value) {
    return `${Math.round(value).toLocaleString('en-US')} kg`;
  }

  function paintCats() {
    if (!cats) return;
    cats.replaceChildren();
    for (const name of CATEGORIES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'game-ui-chip';
      button.textContent = name;
      button.classList.toggle('is-active', name === category);
      button.addEventListener('click', () => {
        category = name;
        selectedId = null;
        paint();
      });
      cats.append(button);
    }
  }

  function paintDetail(list) {
    if (!detail) return;
    const item = list.find((entry) => entry.id === selectedId) || list[0] || null;
    selectedId = item?.id ?? null;
    if (!item) {
      detail.innerHTML = '<p class="game-ui-muted">No item selected.</p>';
      return;
    }
    detail.innerHTML = `
      <h3>${escapeHtml(item.name)}</h3>
      <p class="game-ui-meta">${escapeHtml(item.category)} · Qty ${item.qty}${
        item.placeholder ? ' · Placeholder' : ''
      }</p>
      <p>${escapeHtml(item.description || 'No description.')}</p>
      <p class="game-ui-meta">Weight ${Number(item.weightKg || 0).toFixed(1)} kg each</p>
    `;
  }

  function paintCargo(list) {
    const { weight, capacity } = cargoStats(list);
    const fraction = capacity && capacity > 0 ? Math.min(1, Math.max(0, weight / capacity)) : 0;
    const label = capacity != null
      ? `${formatKg(weight)} / ${formatKg(capacity)}`
      : formatKg(weight);

    if (weightEl) weightEl.textContent = label;
    if (fillEl) fillEl.style.width = `${(fraction * 100).toFixed(1)}%`;
    if (barEl) {
      barEl.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
      barEl.setAttribute('aria-valuemin', '0');
      barEl.setAttribute('aria-valuemax', '100');
    }
    if (cargoRoot) {
      cargoRoot.classList.toggle('is-warn', fraction >= 0.8 && fraction < 1);
      cargoRoot.classList.toggle('is-full', fraction >= 1);
    }
  }

  /** Key of the data and selection that the last paint showed. */
  let paintedKey = null;

  /** Everything that decides what the screen shows. Equal keys give an equal screen. */
  function stateKey(all) {
    return JSON.stringify([category, selectedId, all, cargoStats(all), all.map((item) => !!getItemImage(item.id))]);
  }

  /**
   * Rebuild the screen. The game calls this on every frame while the Field Kit is open,
   * so it returns at once when nothing that the screen shows has changed.
   * @param {boolean} [force]  Rebuild even when nothing has changed.
   */
  function paint(force = false) {
    const all = items();
    if (force !== true && stateKey(all) === paintedKey) return;
    paintCats();
    const list = all.filter((item) => matchesCategory(item.category, category));
    if (grid) {
      grid.replaceChildren();
      for (const item of list) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'game-ui-item';
        if (item.id === selectedId) row.classList.add('is-active');
        if (item.placeholder) row.classList.add('is-placeholder');
        row.innerHTML = `
          ${getItemImage(item.id)
            ? `<img class="workshop-icon game-ui-inventory-icon" src="${getItemImage(item.id)}" alt="">`
            : `<span class="game-ui-item-mark" aria-hidden="true">${item.category.slice(0, 1)}</span>`}
          <span class="game-ui-item-body">
            <span class="game-ui-item-name">${escapeHtml(item.name)}</span>
            <span class="game-ui-item-qty">×${item.qty}</span>
          </span>
        `;
        row.addEventListener('click', () => {
          selectedId = item.id;
          paint();
        });
        grid.append(row);
      }
      if (!list.length) {
        const empty = document.createElement('p');
        empty.className = 'game-ui-muted';
        empty.textContent = 'No items in this category.';
        grid.append(empty);
      }
    }
    paintDetail(list);
    paintCargo(all);
    if (noteEl) {
      const usingPlaceholder = !hasLiveHook || all.some((item) => item.placeholder);
      noteEl.hidden = !usingPlaceholder;
    }
    // Take the key after painting, because the detail pane can pick a default selection.
    paintedKey = stateKey(all);
  }

  onItemImagesReady(() => {
    paintedKey = null;
    paint();
  });

  /**
   * Step the inventory filters. R1 moves forward and L1 moves back.
   * @param {number} delta
   */
  function cycleCategory(delta) {
    if (!delta) return;
    const index = Math.max(0, CATEGORIES.indexOf(category));
    category = CATEGORIES[(index + delta + CATEGORIES.length) % CATEGORIES.length];
    selectedId = null;
    paint(true);
  }

  return {
    show() {
      selectedId = null;
      category = 'All';
      loadItemImages();
      paint(true);
    },
    refresh() {
      paint();
    },
    cycleCategory,
    getCategory: () => category,
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
