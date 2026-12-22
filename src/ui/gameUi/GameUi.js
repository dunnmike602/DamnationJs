import { AXIS, BUTTON } from '../../input/bindings.js';
import { applyDeadzone2D } from '../../input/GamepadManager.js';
import { bindInventoryScreen } from './InventoryScreen.js';
import { bindMissionsScreen } from './MissionsScreen.js';
import { bindMapScreen } from './MapScreen.js';
import { bindCharacterScreen } from './CharacterScreen.js';
import { bindWorkshopScreen } from './WorkshopScreen.js';

/** @typedef {'inventory' | 'missions' | 'map' | 'character' | 'workshop'} GameUiScreenId */

const SCREENS = /** @type {const} */ (['inventory', 'missions', 'map', 'character', 'workshop']);
const STICK_NAV_THRESHOLD = 0.45;
const STICK_NAV_REPEAT = 0.28;
const STICK_ZOOM_THRESHOLD = 0.45;
const STICK_ZOOM_REPEAT = 0.22;
/** Field Kit free-cursor speed (CSS px / s at full left-stick deflection). */
const UI_CURSOR_SPEED = 1200;
/** Map viewer edge band (px) that starts pan while the stick keeps pushing. */
const MAP_EDGE_PX = 10;
/** Map edge pan speed (viewer px / s at full stick). */
const MAP_EDGE_PAN_SPEED = 520;
const UI_POINTER_ID = 91;

/**
 * Shared in-game field kit: Inventory / Missions / Map / Character.
 *
 * @param {{
 *   getLiveInventory?: () => object[],
 *   getCargoWeightKg?: () => number,
 *   getCargoCapacityKg?: () => number | null,
 *   getActiveMission?: () => object | null,
 *   getCompletedMissions?: () => object[],
 *   getMapState?: () => object,
 *   getMapSystem?: () => object | null,
 *   getMapRendering?: () => object | null,
 *   getCombatant?: () => object | null,
 *   getModeLabel?: () => string,
 *   onClose?: () => void,
 *   onFastTravelRequest?: (target: object) => void,
 *   isPromptBlocking?: () => boolean,
 *   getWorkshopAccess?: () => { visible: boolean, editable: boolean },
 *   getWorkshopVehicle?: () => object | null,
 *   getWorkshopInventory?: () => object | null,
 *   getWorkshopEquipment?: () => object | null,
 *   getWorkshopPreviewSource?: () => object | null,
 * }} [hooks]
 */
export function createGameUi(hooks = {}) {
  const root = document.querySelector('#game-ui');
  if (!root) {
    return {
      visible: false,
      open() {},
      close() {},
      toggle() {},
      setScreen() {},
      isOpen: () => false,
      getActiveScreen: () => 'inventory',
      isLocalMapOpen: () => false,
      pollGamepad() {},
      refresh() {},
    };
  }

  const tabs = [...root.querySelectorAll('[data-game-ui-tab]')];
  const panes = {
    inventory: root.querySelector('[data-game-ui-pane="inventory"]'),
    missions: root.querySelector('[data-game-ui-pane="missions"]'),
    map: root.querySelector('[data-game-ui-pane="map"]'),
    character: root.querySelector('[data-game-ui-pane="character"]'),
    workshop: root.querySelector('[data-game-ui-pane="workshop"]'),
  };
  const closeBtn = root.querySelector('[data-game-ui-close]');
  const titleEl = root.querySelector('[data-game-ui-title]');

  const inventory = bindInventoryScreen(panes.inventory || root, {
    getLiveItems: hooks.getLiveInventory,
    getCargoWeightKg: hooks.getCargoWeightKg,
    getCargoCapacityKg: hooks.getCargoCapacityKg,
  });
  const missions = bindMissionsScreen(panes.missions || root, {
    getActive: hooks.getActiveMission,
    getCompleted: hooks.getCompletedMissions,
  });
  const map = bindMapScreen(panes.map || root, {
    getMapState: hooks.getMapState,
    getMapSystem: hooks.getMapSystem,
    getMapRendering: hooks.getMapRendering,
    onFastTravelRequest: hooks.onFastTravelRequest,
  });
  const character = bindCharacterScreen(panes.character || root, {
    getCombatant: hooks.getCombatant,
    getModeLabel: hooks.getModeLabel,
  });

  /** True only while the Field Kit session started at a workbench. */
  let workshopSessionEditable = false;

  function workshopAccess() {
    const access = hooks.getWorkshopAccess?.() ?? { visible: false, editable: false };
    return {
      visible: !!access.visible,
      editable: !!access.visible && workshopSessionEditable && !!access.editable,
    };
  }

  const workshop = bindWorkshopScreen(panes.workshop || root, {
    getVehicle: hooks.getWorkshopVehicle,
    getInventory: hooks.getWorkshopInventory,
    getEquipment: hooks.getWorkshopEquipment,
    getPayloadKg: hooks.getCargoWeightKg,
    getCapacityKg: hooks.getCargoCapacityKg,
    getEditable: () => workshopAccess().editable,
    getPreviewSource: hooks.getWorkshopPreviewSource,
  });

  /** @type {Record<GameUiScreenId, { show: () => void, refresh?: () => void, hide?: () => void }>} */
  const controllers = {
    inventory,
    missions,
    map,
    character,
    workshop,
  };

  /** @type {GameUiScreenId} */
  let active = 'inventory';
  let visible = false;

  function availableScreens() {
    return SCREENS.filter((id) => id !== 'workshop' || workshopAccess().visible);
  }

  function syncWorkshopTab() {
    const tab = tabs.find((entry) => entry.getAttribute('data-game-ui-tab') === 'workshop');
    if (tab) tab.hidden = !workshopAccess().visible;
  }
  let focusIndex = 0;
  let stickNavCooldown = 0;
  let stickZoomCooldown = 0;
  let prevCross = 0;
  let prevCircle = 0;
  let prevL3 = 0;
  let prevR3 = 0;
  let prevDpadLeft = 0;
  let prevDpadRight = 0;
  let prevDpadUp = 0;
  let prevDpadDown = 0;
  let prevL1 = 0;
  let prevR1 = 0;
  let prevL2 = 0;
  let prevR2 = 0;
  /** @type {number | null} */
  let cursorX = null;
  /** @type {number | null} */
  let cursorY = null;
  let padUiCursor = false;
  let padPointerDown = false;
  let padPointerDragged = false;
  /** Field Kit exclusive input: mouse disables pad effects, and the reverse. */
  let uiDevice = /** @type {'mouse' | 'gamepad'} */ ('mouse');
  const centreCursor = document.querySelector('#centre-cursor');
  const PAD_CLAIM_STICK = 0.42;

  function focusables() {
    return [
      ...tabs.filter((tab) => !tab.hidden),
      closeBtn,
    ].filter(Boolean);
  }

  function syncFocus() {
    const buttons = focusables();
    if (!buttons.length) return;
    focusIndex = ((focusIndex % buttons.length) + buttons.length) % buttons.length;
    for (const button of buttons) button.classList.remove('is-active');
    buttons[focusIndex]?.classList.add('is-active');
  }

  function resetUiCursor() {
    if (active === 'map') {
      const bounds = map?.getViewerBounds?.();
      if (bounds) {
        cursorX = bounds.left + bounds.width * 0.5;
        cursorY = bounds.top + bounds.height * 0.5;
        return;
      }
    }
    cursorX = window.innerWidth * 0.5;
    cursorY = window.innerHeight * 0.5;
  }

  function clampUiCursor() {
    const maxX = Math.max(0, window.innerWidth - 1);
    const maxY = Math.max(0, window.innerHeight - 1);
    cursorX = Math.min(maxX, Math.max(0, cursorX ?? 0));
    cursorY = Math.min(maxY, Math.max(0, cursorY ?? 0));
  }

  function applyUiCursorDom() {
    if (!Number.isFinite(cursorX) || !Number.isFinite(cursorY)) return;
    const left = `${cursorX}px`;
    const top = `${cursorY}px`;
    document.documentElement.style.setProperty('--pad-aim-left', left);
    document.documentElement.style.setProperty('--pad-aim-top', top);
    if (centreCursor) {
      centreCursor.style.left = left;
      centreCursor.style.top = top;
    }
  }

  /**
   * @param {boolean} want
   */
  function setPadUiCursor(want) {
    if (want === padUiCursor) {
      if (want) {
        applyUiCursorDom();
      } else if (centreCursor && !centreCursor.hidden) {
        // The on-foot aim pip may have left the shared node visible when the Field Kit opened.
        centreCursor.hidden = true;
        centreCursor.setAttribute('aria-hidden', 'true');
      }
      return;
    }
    padUiCursor = want;
    document.documentElement.classList.toggle('is-pad-ui-cursor', want);
    if (centreCursor) {
      centreCursor.hidden = !want;
      centreCursor.setAttribute('aria-hidden', want ? 'false' : 'true');
      centreCursor.classList.toggle('is-hand', false);
    }
    if (want) {
      if (!Number.isFinite(cursorX) || !Number.isFinite(cursorY)) resetUiCursor();
      applyUiCursorDom();
    } else {
      padPointerDown = false;
      padPointerDragged = false;
    }
  }

  /**
   * @param {string} type
   * @param {number} x
   * @param {number} y
   * @param {{ buttons?: number, button?: number }} [opts]
   */
  function dispatchUiPointer(type, x, y, opts = {}) {
    const target = document.elementFromPoint(x, y) || root;
    const buttons = opts.buttons ?? 0;
    const button = opts.button ?? (type === 'pointerdown' ? 0 : -1);
    // PointerEvent only — do not synthesise MouseEvent mousemove/mousedown.
    // Those trip Input mouse handlers and flip activeDevice off gamepad, which
    // hides this cursor every frame.
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      pointerId: UI_POINTER_ID,
      pointerType: 'mouse',
      isPrimary: true,
      buttons,
      button,
    }));
  }

  /**
   * @param {number} x
   * @param {number} y
   */
  function clickAtUiCursor(x, y) {
    const target = document.elementFromPoint(x, y);
    if (!target || !root.contains(target)) return;
    const clickable = target.closest('button, a, [data-game-ui-tab], [data-game-ui-close], .game-ui-item, .game-ui-mission, .game-ui-chip, [data-workshop-slot]');
    if (clickable instanceof HTMLElement) {
      // HTMLElement.click() does not fire window mousedown/mousemove intent.
      clickable.click();
      return;
    }
    target.dispatchEvent(new PointerEvent('click', {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      pointerId: UI_POINTER_ID,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      buttons: 0,
    }));
  }

  /**
   * Radiation pip by default; gauntlet only over a real interactive control / map icon.
   * @param {number} x
   * @param {number} y
   */
  function syncUiCursorHand(x, y) {
    if (!centreCursor || !padUiCursor) return;
    const target = document.elementFromPoint(x, y);
    let hot = !!(
      target
      && root.contains(target)
      && target.closest('button, a, [data-game-ui-tab], [data-game-ui-close], .game-ui-item, .game-ui-mission, .game-ui-chip, [data-workshop-slot]')
    );
    if (!hot && active === 'map' && target instanceof HTMLCanvasElement && root.contains(target)) {
      hot = !!map?.pickIconAt?.(x, y);
    }
    centreCursor.classList.toggle('is-hand', hot);
  }

  function setScreen(id) {
    const previous = active;
    syncWorkshopTab();
    const available = availableScreens();
    active = available.includes(id) ? id : 'inventory';
    if (previous === 'workshop' && active !== 'workshop') workshop.hide();
    for (const tab of tabs) {
      const on = tab.getAttribute('data-game-ui-tab') === active;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const key of SCREENS) {
      const pane = panes[key];
      if (pane) pane.hidden = key !== active;
    }
    if (titleEl) titleEl.textContent = 'Field Kit';
    controllers[active]?.show?.();
    const tabIndex = tabs.findIndex((tab) => tab.getAttribute('data-game-ui-tab') === active);
    if (tabIndex >= 0) focusIndex = tabIndex;
    syncFocus();
    if (active === 'map' && padUiCursor) {
      resetUiCursor();
      applyUiCursorDom();
    }
  }

  function claimMouseUi() {
    if (!visible) return;
    uiDevice = 'mouse';
    setPadUiCursor(false);
  }

  function claimPadUi() {
    uiDevice = 'gamepad';
  }

  root.addEventListener('pointermove', (event) => {
    if (!visible) return;
    if (event.pointerType && event.pointerType !== 'mouse') return;
    if (!(event.movementX || event.movementY)) return;
    claimMouseUi();
  }, true);
  root.addEventListener('pointerdown', (event) => {
    if (!visible) return;
    if (event.pointerType && event.pointerType !== 'mouse') return;
    claimMouseUi();
  }, true);
  root.addEventListener('wheel', () => {
    if (!visible) return;
    claimMouseUi();
  }, { capture: true, passive: true });

  function open(screenId, options = {}) {
    visible = true;
    workshopSessionEditable = screenId === 'workshop' && options.workshopEditable === true;
    root.hidden = false;
    root.setAttribute('aria-hidden', 'false');
    // Require a fresh press so held face / shoulder buttons from gameplay do not fire.
    prevL1 = 1;
    prevR1 = 1;
    prevL2 = 1;
    prevR2 = 1;
    prevCross = 1;
    prevCircle = 1;
    prevL3 = 1;
    prevR3 = 1;
    // Start without a pad pip; the next clear pad claim (stick / button) enables it.
    uiDevice = 'mouse';
    setPadUiCursor(false);
    setScreen(screenId || active || 'inventory');
  }

  function close() {
    if (!visible) return;
    visible = false;
    root.hidden = true;
    root.setAttribute('aria-hidden', 'true');
    workshop.hide();
    workshopSessionEditable = false;
    uiDevice = 'mouse';
    setPadUiCursor(false);
    hooks.onClose?.();
  }

  function toggle(screenId) {
    if (visible) {
      if (screenId && screenId !== active) {
        setScreen(screenId);
        return;
      }
      close();
      return;
    }
    open(screenId || 'inventory');
  }

  function refresh() {
    if (!visible) return;
    if (active === 'workshop' && !workshopAccess().visible) {
      setScreen('inventory');
      return;
    }
    syncWorkshopTab();
    controllers[active]?.refresh?.();
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      const id = /** @type {GameUiScreenId} */ (tab.getAttribute('data-game-ui-tab'));
      setScreen(id);
    });
  }
  closeBtn?.addEventListener('click', () => close());

  /**
   * @param {import('../../core/Input.js').Input} input
   * @param {number} dt
   */
  function pollGamepad(input, dt) {
    if (!visible || !input?.gamepad) return;
    const pad = input.gamepad.getPad();
    if (!pad) {
      setPadUiCursor(false);
      return;
    }

    const leftDeadzone = input.gamepad.settings?.leftDeadzone ?? 0.15;
    const rightDeadzone = input.gamepad.settings?.rightDeadzone ?? 0.15;
    const left = applyDeadzone2D(
      pad.axes?.[AXIS.leftX] ?? 0,
      pad.axes?.[AXIS.leftY] ?? 0,
      leftDeadzone,
    );
    const right = applyDeadzone2D(
      pad.axes?.[AXIS.rightX] ?? 0,
      pad.axes?.[AXIS.rightY] ?? 0,
      rightDeadzone,
    );
    const buttonValue = (index) => {
      const button = pad.buttons?.[index];
      if (!button) return 0;
      if (typeof button === 'object') {
        if (typeof button.value === 'number') return button.value;
        return button.pressed ? 1 : 0;
      }
      return button ? 1 : 0;
    };

    const cross = buttonValue(BUTTON.cross);
    const circle = buttonValue(BUTTON.circle);
    const l3 = buttonValue(BUTTON.l3);
    const r3 = buttonValue(BUTTON.r3);
    const dpadUp = buttonValue(BUTTON.dpadUp);
    const dpadDown = buttonValue(BUTTON.dpadDown);
    const dpadLeft = buttonValue(BUTTON.dpadLeft);
    const dpadRight = buttonValue(BUTTON.dpadRight);
    const l1 = buttonValue(BUTTON.l1);
    const r1 = buttonValue(BUTTON.r1);
    // Analog triggers: treat mid-pull as pressed for UI edges.
    const l2 = buttonValue(BUTTON.l2);
    const r2 = buttonValue(BUTTON.r2);

    const padEdge =
      (cross >= 0.5 && prevCross < 0.5)
      || (circle >= 0.5 && prevCircle < 0.5)
      || (l3 >= 0.5 && prevL3 < 0.5)
      || (r3 >= 0.5 && prevR3 < 0.5)
      || (dpadUp >= 0.5 && prevDpadUp < 0.5)
      || (dpadDown >= 0.5 && prevDpadDown < 0.5)
      || (dpadLeft >= 0.5 && prevDpadLeft < 0.5)
      || (dpadRight >= 0.5 && prevDpadRight < 0.5)
      || (l1 >= 0.5 && prevL1 < 0.5)
      || (r1 >= 0.5 && prevR1 < 0.5)
      || (l2 >= 0.35 && prevL2 < 0.35)
      || (r2 >= 0.35 && prevR2 < 0.35);
    const stickClaim = left.mag >= PAD_CLAIM_STICK || right.mag >= PAD_CLAIM_STICK;
    if (padEdge || stickClaim) {
      claimPadUi();
      if (input) input.setActiveDevice('gamepad');
    }

    // Mouse owns the kit until a clear pad claim; ignore stick noise while on mouse.
    const usePad = uiDevice === 'gamepad';
    setPadUiCursor(usePad);
    if (!usePad) {
      prevCross = cross;
      prevCircle = circle;
      prevL3 = l3;
      prevR3 = r3;
      prevDpadUp = dpadUp;
      prevDpadDown = dpadDown;
      prevDpadLeft = dpadLeft;
      prevDpadRight = dpadRight;
      prevL1 = l1;
      prevR1 = r1;
      prevL2 = l2;
      prevR2 = r2;
      return;
    }

    const promptBlocking = !!hooks.isPromptBlocking?.();
    const useCursor = true;
    const onMap = active === 'map';
    // Off Map, Cross clicks the control under the cursor. On Map, Cross is handled below.
    const click = onMap ? 0 : cross;
    const prevClick = onMap ? 0 : prevCross;

    if (promptBlocking) {
      prevCross = cross;
      prevCircle = circle;
      prevL3 = l3;
      prevR3 = r3;
      prevDpadUp = dpadUp;
      prevDpadDown = dpadDown;
      prevDpadLeft = dpadLeft;
      prevDpadRight = dpadRight;
      prevL1 = l1;
      prevR1 = r1;
      prevL2 = l2;
      prevR2 = r2;
      return;
    }

    let cursorMoved = false;
    if (useCursor) {
      if (!Number.isFinite(cursorX) || !Number.isFinite(cursorY)) resetUiCursor();
      const step = Math.max(0, dt);
      // Pan from the on-map position before the cursor is free to leave the viewer.
      if (onMap && step > 0 && left.mag > 0 && Number.isFinite(cursorX) && Number.isFinite(cursorY)) {
        const bounds = map?.getViewerBounds?.();
        const overMap = bounds
          && cursorX >= bounds.left
          && cursorX <= bounds.right
          && cursorY >= bounds.top
          && cursorY <= bounds.bottom;
        if (overMap) {
          const atLeft = cursorX <= bounds.left + MAP_EDGE_PX;
          const atRight = cursorX >= bounds.right - 1 - MAP_EDGE_PX;
          const atTop = cursorY <= bounds.top + MAP_EDGE_PX;
          const atBottom = cursorY >= bounds.bottom - 1 - MAP_EDGE_PX;
          let panDx = 0;
          let panDy = 0;
          // Match mouse-drag pan: drag right reveals left, so stick-left at left edge uses +dx.
          if (atLeft && left.x < 0) panDx += -left.x * MAP_EDGE_PAN_SPEED * step;
          if (atRight && left.x > 0) panDx -= left.x * MAP_EDGE_PAN_SPEED * step;
          if (atTop && left.y < 0) panDy += -left.y * MAP_EDGE_PAN_SPEED * step;
          if (atBottom && left.y > 0) panDy -= left.y * MAP_EDGE_PAN_SPEED * step;
          if (panDx || panDy) map?.panByPixels?.(panDx, panDy);
        }
      }
      if (step > 0 && left.mag > 0) {
        cursorX += left.x * UI_CURSOR_SPEED * step;
        cursorY += left.y * UI_CURSOR_SPEED * step;
        clampUiCursor();
        cursorMoved = true;
      }
      applyUiCursorDom();
      const cx = /** @type {number} */ (cursorX);
      const cy = /** @type {number} */ (cursorY);
      dispatchUiPointer('pointermove', cx, cy, {
        buttons: padPointerDown ? 1 : 0,
      });
      syncUiCursorHand(cx, cy);
    }

    // D-pad still steps header focus when the free cursor is not in use.
    stickNavCooldown = Math.max(0, stickNavCooldown - dt);
    let nav = 0;
    if (!useCursor) {
      if (left.y > STICK_NAV_THRESHOLD) nav = 1;
      else if (left.y < -STICK_NAV_THRESHOLD) nav = -1;
    }
    if (dpadDown >= 0.5 && prevDpadDown < 0.5) nav = 1;
    else if (dpadUp >= 0.5 && prevDpadUp < 0.5) nav = -1;

    if (nav !== 0 && stickNavCooldown <= 0) {
      const buttons = focusables();
      if (buttons.length) {
        focusIndex = (focusIndex + nav + buttons.length) % buttons.length;
        syncFocus();
        stickNavCooldown = STICK_NAV_REPEAT;
      }
    }
    if (
      (useCursor || Math.abs(left.y) < STICK_NAV_THRESHOLD * 0.5)
      && dpadUp < 0.5
      && dpadDown < 0.5
    ) {
      stickNavCooldown = 0;
    }

    // L2 / R2 change the Field Kit section. L1 / R1 change the submenu on that section.
    const nextTab =
      (r2 >= 0.35 && prevR2 < 0.35)
      || (dpadRight >= 0.5 && prevDpadRight < 0.5);
    const prevTab =
      (l2 >= 0.35 && prevL2 < 0.35)
      || (dpadLeft >= 0.5 && prevDpadLeft < 0.5);
    const padScreens = availableScreens();
    if (nextTab) {
      const index = padScreens.indexOf(active);
      setScreen(padScreens[(index + 1) % padScreens.length]);
    }
    if (prevTab) {
      const index = padScreens.indexOf(active);
      setScreen(padScreens[(index - 1 + padScreens.length) % padScreens.length]);
    }
    const nextSub = r1 >= 0.5 && prevR1 < 0.5;
    const prevSub = l1 >= 0.5 && prevL1 < 0.5;
    if (nextSub || prevSub) {
      const delta = nextSub ? 1 : -1;
      if (active === 'inventory') inventory.cycleCategory?.(delta);
      else if (active === 'map') map.cycleMapMode?.(delta);
    }
    if (active === 'workshop') workshop.applyPreviewStick(right.x, right.y, Math.max(0, dt));

    // Right stick Y: same zoom steps as Zoom + / Zoom − on Local and World maps.
    stickZoomCooldown = Math.max(0, stickZoomCooldown - dt);
    if (onMap) {
      let zoomSteps = 0;
      if (right.y < -STICK_ZOOM_THRESHOLD) zoomSteps = 1;
      else if (right.y > STICK_ZOOM_THRESHOLD) zoomSteps = -1;
      if (zoomSteps !== 0 && stickZoomCooldown <= 0) {
        map?.adjustZoom?.(zoomSteps);
        stickZoomCooldown = STICK_ZOOM_REPEAT;
      }
      if (Math.abs(right.y) < STICK_ZOOM_THRESHOLD * 0.5) stickZoomCooldown = 0;

      // ○ Local. ✕ clicks a control, chip, tab, or hot icon; otherwise it opens Global.
      if (circle >= 0.5 && prevCircle < 0.5) map?.setMapMode?.('local');
      if (cross >= 0.5 && prevCross < 0.5) {
        const cx = /** @type {number} */ (cursorX);
        const cy = /** @type {number} */ (cursorY);
        const target = Number.isFinite(cx) && Number.isFinite(cy) ? document.elementFromPoint(cx, cy) : null;
        const control = target?.closest?.('button, a, [data-game-ui-tab], [data-game-ui-close], .game-ui-chip');
        if (control && root.contains(control)) {
          clickAtUiCursor(cx, cy);
        } else if (Number.isFinite(cx) && Number.isFinite(cy) && map?.pickIconAt?.(cx, cy)) {
          clickAtUiCursor(cx, cy);
        } else {
          map?.setMapMode?.('global');
        }
      }
      // L3 Find Player / R3 Reset View.
      if (l3 >= 0.5 && prevL3 < 0.5) map?.findPlayer?.();
      if (r3 >= 0.5 && prevR3 < 0.5) map?.resetView?.();
    }

    if (!onMap && useCursor && Number.isFinite(cursorX) && Number.isFinite(cursorY)) {
      const cx = /** @type {number} */ (cursorX);
      const cy = /** @type {number} */ (cursorY);
      if (click >= 0.5 && prevClick < 0.5) {
        padPointerDown = true;
        padPointerDragged = false;
        dispatchUiPointer('pointerdown', cx, cy, { buttons: 1, button: 0 });
      }
      if (padPointerDown && cursorMoved) padPointerDragged = true;
      if (click < 0.5 && prevClick >= 0.5) {
        dispatchUiPointer('pointerup', cx, cy, { buttons: 0, button: 0 });
        if (!padPointerDragged) clickAtUiCursor(cx, cy);
        padPointerDown = false;
        padPointerDragged = false;
      }
    } else if (!onMap && click >= 0.5 && prevClick < 0.5) {
      const buttons = focusables();
      const focused = buttons[focusIndex];
      if (focused === closeBtn) close();
      else if (focused?.hasAttribute('data-game-ui-tab')) {
        setScreen(/** @type {GameUiScreenId} */ (focused.getAttribute('data-game-ui-tab')));
      } else {
        focused?.click();
      }
    }
    // Circle closes the kit except on Map, where it selects Local.
    if (!onMap && circle >= 0.5 && prevCircle < 0.5) close();

    prevCross = cross;
    prevCircle = circle;
    prevL3 = l3;
    prevR3 = r3;
    prevDpadUp = dpadUp;
    prevDpadDown = dpadDown;
    prevDpadLeft = dpadLeft;
    prevDpadRight = dpadRight;
    prevL1 = l1;
    prevR1 = r1;
    prevL2 = l2;
    prevR2 = r2;
  }

  /** @param {KeyboardEvent} event */
  function handleKey(event) {
    if (!visible) return false;
    const code = event.code;
    if (code === 'Escape') {
      event.preventDefault();
      close();
      return true;
    }
    if (
      code === 'Period'
      && !event.ctrlKey && !event.metaKey && !event.altKey
      && active === 'map'
      && map?.toggleMapDesign?.()
    ) {
      event.preventDefault();
      return true;
    }
    const keyScreens = availableScreens();
    if (code === 'ArrowLeft' || code === 'KeyQ') {
      event.preventDefault();
      const index = keyScreens.indexOf(active);
      setScreen(keyScreens[(index - 1 + keyScreens.length) % keyScreens.length]);
      return true;
    }
    if (code === 'ArrowRight' || code === 'KeyE') {
      event.preventDefault();
      const index = keyScreens.indexOf(active);
      setScreen(keyScreens[(index + 1) % keyScreens.length]);
      return true;
    }
    if (code === 'Digit1') { setScreen('inventory'); return true; }
    if (code === 'Digit2') { setScreen('missions'); return true; }
    if (code === 'Digit3') { setScreen('map'); return true; }
    if (code === 'Digit4') { setScreen('character'); return true; }
    if (code === 'Digit5') {
      if (workshopAccess().visible) setScreen('workshop');
      return true;
    }
    if (code === 'ArrowDown' || code === 'ArrowUp' || code === 'Tab') {
      event.preventDefault();
      const delta = code === 'ArrowUp' || (code === 'Tab' && event.shiftKey) ? -1 : 1;
      const buttons = focusables();
      if (buttons.length) {
        focusIndex = (focusIndex + delta + buttons.length) % buttons.length;
        syncFocus();
      }
      return true;
    }
    if (code === 'Enter' || code === 'Space') {
      event.preventDefault();
      const buttons = focusables();
      buttons[focusIndex]?.click();
      return true;
    }
    return false;
  }

  root.hidden = true;
  root.setAttribute('aria-hidden', 'true');

  return {
    get visible() {
      return visible;
    },
    isOpen: () => visible,
    getActiveScreen: () => active,
    isLocalMapOpen: () => visible && active === 'map' && !!map?.isLocalMode?.(),
    open,
    close,
    toggle,
    setScreen,
    isWorkshopFromBench: () => visible && workshopSessionEditable,
    refresh,
    pollGamepad,
    handleKey,
  };
}
