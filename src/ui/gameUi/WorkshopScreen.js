import { getItemDefinition } from '../../systems/ItemCatalog.js';
import { getItemImage, loadItemImages, onItemImagesReady } from './ItemImages.js';
import { VehiclePreview } from './VehiclePreview.js';

/**
 * Workshop tab of the Field Kit.
 * Installation changes are allowed only in editable mode.
 *
 * @param {ParentNode} root
 * @param {{
 *   getVehicle?: () => object | null,
 *   getInventory?: () => object | null,
 *   getEquipment?: () => object | null,
 *   getPayloadKg?: () => number,
 *   getCapacityKg?: () => number | null,
 *   getEditable?: () => boolean,
 *   getPreviewSource?: () => object | null,
 * }} [hooks]
 */
export function bindWorkshopScreen(root, hooks = {}) {
  const headerVehicle = root.querySelector('[data-workshop-vehicle]');
  const headerFuelType = root.querySelector('[data-workshop-fuel-type]');
  const headerFuel = root.querySelector('[data-workshop-fuel]');
  const headerPayload = root.querySelector('[data-workshop-payload]');
  const headerRemaining = root.querySelector('[data-workshop-remaining]');
  const modeEl = root.querySelector('[data-workshop-mode]');
  const previewHost = root.querySelector('[data-workshop-preview]');
  const slotsEl = root.querySelector('[data-workshop-slots]');
  const inventoryEl = root.querySelector('[data-workshop-inventory]');
  const messageEl = root.querySelector('[data-workshop-message]');

  const preview = previewHost && typeof previewHost.addEventListener === 'function'
    ? new VehiclePreview(previewHost)
    : null;
  let shown = false;
  let paintedKey = null;
  /** @type {string | null} */
  let selectedItemId = null;
  let message = '';
  let suppressClick = false;
  /** @type {{ itemId: string, x: number, y: number, moved: boolean, pointerId: number } | null} */
  let drag = null;
  /** @type {HTMLImageElement | null} */
  let dragImage = null;

  const unsubscribeImages = onItemImagesReady(() => {
    paintedKey = null;
    if (shown) paint(true);
  });

  function editable() {
    return hooks.getEditable?.() === true;
  }

  function formatKg(value) {
    return `${Math.round(value).toLocaleString('en-US')} kg`;
  }

  function inventoryItems() {
    return hooks.getInventory?.()?.items ?? [];
  }

  function iconMarkup(itemId, fallback) {
    const image = getItemImage(itemId);
    if (image) return `<img class="workshop-icon" src="${image}" alt="">`;
    return `<span class="game-ui-item-mark" aria-hidden="true">${escapeHtml(fallback)}</span>`;
  }

  function setMessage(text) {
    message = text;
    if (messageEl) messageEl.textContent = text;
  }

  function slotAccepts(slot, itemId) {
    const equipment = hooks.getEquipment?.();
    if (!equipment || !itemId) return false;
    return equipment.canInstall(slot.id, itemId);
  }

  function install(slotId, itemId) {
    if (!editable()) {
      setMessage('The Workshop is read only.');
      return false;
    }
    const equipment = hooks.getEquipment?.();
    const inventory = hooks.getInventory?.();
    if (!equipment || !inventory) return false;
    const capacity = hooks.getCapacityKg?.();
    const ok = equipment.install(slotId, itemId, inventory, Number.isFinite(capacity) ? capacity : Infinity);
    const definition = getItemDefinition(itemId);
    const slot = equipment.slotDefinition(slotId);
    if (ok) {
      selectedItemId = null;
      setMessage(`${definition?.name ?? 'Item'} installed in ${slot?.label ?? slotId}.`);
    } else if (slot && definition && slot.accepts !== definition.category) {
      setMessage(`${slot.label} accepts only ${slot.accepts} items.`);
    } else if (equipment.itemIn(slotId)) {
      setMessage(`${slot?.label ?? 'The slot'} already contains an item.`);
    } else {
      setMessage('The item could not be installed.');
    }
    paint(true);
    return ok;
  }

  function remove(slotId) {
    if (!editable()) {
      setMessage('The Workshop is read only.');
      return false;
    }
    const equipment = hooks.getEquipment?.();
    const inventory = hooks.getInventory?.();
    if (!equipment || !inventory) return false;
    const itemId = equipment.itemIn(slotId);
    const ok = equipment.remove(slotId, inventory);
    if (ok) setMessage(`${getItemDefinition(itemId)?.name ?? 'Item'} returned to the truck inventory.`);
    paint(true);
    return ok;
  }

  function paintHeader() {
    const vehicle = hooks.getVehicle?.();
    const payload = Number(hooks.getPayloadKg?.()) || 0;
    const capacityRaw = hooks.getCapacityKg?.();
    const capacity = Number.isFinite(capacityRaw) ? Number(capacityRaw) : 0;
    const remaining = Math.max(0, capacity - payload);
    const fuel = vehicle?.fuel;
    const fuelPercent = fuel && Number.isFinite(fuel.fraction) ? Math.round(fuel.fraction * 100) : 0;
    if (headerVehicle) headerVehicle.textContent = vehicle?.name || 'Vehicle';
    if (headerFuelType) headerFuelType.textContent = fuel?.fuelType || '';
    if (headerFuel) headerFuel.textContent = `Fuel: ${fuelPercent}%`;
    if (headerPayload) headerPayload.textContent = `Payload: ${formatKg(payload)} / ${formatKg(capacity)}`;
    if (headerRemaining) headerRemaining.textContent = `Remaining: ${formatKg(remaining)}`;
    if (modeEl) modeEl.textContent = editable() ? 'Editable' : 'Read only';
    root.classList.toggle('workshop-readonly', !editable());
  }

  function paintSlots() {
    if (!slotsEl) return;
    const equipment = hooks.getEquipment?.();
    const definitions = equipment?.definitions ?? [];
    slotsEl.replaceChildren();
    for (const slot of definitions) {
      const itemId = equipment.itemIn(slot.id);
      const definition = itemId ? getItemDefinition(itemId) : null;
      const card = document.createElement('div');
      card.className = 'workshop-slot';
      card.dataset.workshopSlot = slot.id;
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.setAttribute('aria-label', `${slot.label}: ${definition?.name ?? 'Empty'}`);
      if (itemId) card.classList.add('is-occupied');
      if (drag && editable()) {
        card.classList.add(slotAccepts(slot, drag.itemId) ? 'is-compatible' : 'is-incompatible');
      }
      const accepts = slot.accepts === 'Weapon' ? 'Weapon' : 'Equipment';
      card.innerHTML = `
        <span class="workshop-slot-label">${escapeHtml(slot.label)}</span>
        <div class="workshop-slot-body">
          ${definition
            ? `${iconMarkup(definition.id, definition.category.slice(0, 1))}<span>${escapeHtml(definition.name)}</span><span class="game-ui-meta">${formatKg(definition.weightKg)}</span>`
            : `<span class="workshop-placeholder">Empty ${escapeHtml(accepts)} slot</span>`}
        </div>
        ${definition ? `<button type="button" data-workshop-remove="${escapeHtml(slot.id)}" ${editable() ? '' : 'disabled'}>Remove</button>` : ''}
      `;
      card.addEventListener('click', (event) => {
        const target = event.target;
        if (target && typeof target.closest === 'function' && target.closest('[data-workshop-remove]')) return;
        if (!selectedItemId) return;
        install(slot.id, selectedItemId);
      });
      card.querySelector('[data-workshop-remove]')?.addEventListener('click', (event) => {
        event.stopPropagation();
        remove(slot.id);
      });
      slotsEl.append(card);
    }
  }

  function paintInventory() {
    if (!inventoryEl) return;
    inventoryEl.replaceChildren();
    const items = inventoryItems();
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'game-ui-muted';
      empty.textContent = 'The truck inventory is empty.';
      inventoryEl.append(empty);
      return;
    }
    for (const item of items) {
      const definition = getItemDefinition(item.id);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'game-ui-item workshop-item';
      row.dataset.workshopItem = item.id;
      if (item.id === selectedItemId) row.classList.add('is-selected');
      row.draggable = false;
      const category = definition?.category ?? item.category ?? 'Other';
      row.innerHTML = `
        ${definition ? iconMarkup(item.id, category.slice(0, 1)) : `<span class="game-ui-item-mark" aria-hidden="true">${escapeHtml(String(category).slice(0, 1))}</span>`}
        <span class="game-ui-item-body">
          <span class="game-ui-item-name">${escapeHtml(item.name)}</span>
          <span class="game-ui-item-qty">${escapeHtml(category)} · ${formatKg((Number(item.weightKg) || 0) * (Number(item.qty) || 1))} · ×${Number(item.qty) || 1}</span>
        </span>
      `;
      row.addEventListener('pointerdown', (event) => beginDrag(event, item.id));
      row.addEventListener('click', () => {
        if (suppressClick) {
          suppressClick = false;
          return;
        }
        if (!editable()) {
          setMessage('The Workshop is read only.');
          return;
        }
        selectedItemId = selectedItemId === item.id ? null : item.id;
        setMessage(selectedItemId
          ? `${item.name} selected. Select a compatible slot to install it.`
          : '');
        paint(true);
      });
      inventoryEl.append(row);
    }
  }

  function beginDrag(event, itemId) {
    if (!editable() || event.button !== 0) return;
    if (!getItemDefinition(itemId)) return;
    drag = { itemId, x: event.clientX, y: event.clientY, moved: false, pointerId: event.pointerId };
  }

  function onPointerMove(event) {
    if (!drag) return;
    const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (!drag.moved && distance < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      const image = getItemImage(drag.itemId);
      if (image) {
        dragImage = document.createElement('img');
        dragImage.className = 'workshop-drag-image';
        dragImage.src = image;
        dragImage.alt = '';
        document.body.append(dragImage);
      }
      paintSlots();
    }
    if (dragImage) {
      dragImage.style.left = `${event.clientX}px`;
      dragImage.style.top = `${event.clientY}px`;
    }
  }

  function slotAt(x, y) {
    const element = document.elementFromPoint(x, y);
    const slot = element instanceof Element ? element.closest('[data-workshop-slot]') : null;
    return slot ? slot.dataset.workshopSlot ?? null : null;
  }

  function endDrag(event) {
    if (!drag) return;
    const current = drag;
    drag = null;
    dragImage?.remove();
    dragImage = null;
    if (current.moved) {
      const slotId = slotAt(event.clientX, event.clientY);
      if (slotId) install(slotId, current.itemId);
      else paintSlots();
      // Prevent the click that follows pointerup from changing the selection.
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
  }

  function cancelDrag() {
    drag = null;
    dragImage?.remove();
    dragImage = null;
    if (shown) paintSlots();
  }

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', cancelDrag);

  function stateKey() {
    const equipment = hooks.getEquipment?.();
    const vehicle = hooks.getVehicle?.();
    return JSON.stringify([
      editable(),
      selectedItemId,
      equipment?.toJSON?.() ?? null,
      inventoryItems(),
      hooks.getPayloadKg?.(),
      hooks.getCapacityKg?.(),
      vehicle?.name,
      vehicle?.fuel?.fuelType,
      vehicle?.fuel?.fraction,
      [...Object.keys(getImageFlags())],
    ]);
  }

  function getImageFlags() {
    const flags = {};
    for (const item of inventoryItems()) if (getItemImage(item.id)) flags[item.id] = true;
    const equipment = hooks.getEquipment?.();
    for (const { itemId } of equipment?.installedItems?.() ?? []) if (getItemImage(itemId)) flags[itemId] = true;
    return flags;
  }

  function paint(force = false) {
    const key = stateKey();
    if (!force && key === paintedKey) return;
    paintedKey = key;
    paintHeader();
    paintSlots();
    paintInventory();
    if (messageEl) messageEl.textContent = message;
    preview?.syncModel();
  }

  return {
    show() {
      shown = true;
      selectedItemId = null;
      message = '';
      loadItemImages();
      const source = hooks.getPreviewSource?.();
      if (source) preview?.start(source);
      paint(true);
    },
    refresh() {
      if (!shown) return;
      paint();
    },
    hide() {
      if (!shown && !preview?.active) return;
      shown = false;
      cancelDrag();
      preview?.stop();
    },
    applyPreviewStick(x, y, dt) {
      if (shown) preview?.applyStick(x, y, dt);
    },
    install,
    remove,
    get editable() {
      return editable();
    },
    dispose() {
      unsubscribeImages();
      preview?.dispose();
    },
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
