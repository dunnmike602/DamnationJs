import { REGION, regionLocalHalf, terrainBounds } from '../../world/fortSable.js';
import {
  MAP_ICON_MILBASE,
  MAP_ICON_PLAYER,
  MAP_ICON_TRUCK,
  WORLD_SETTLEMENTS,
  worldSettlementsFor,
} from '../../systems/map/WorldMapCatalog.js';
import { ReconMapRenderer } from '../map/ReconMapRenderer.js';
import { WORLD_MAP_HEIGHT } from '../../systems/map/WorldMapCatalog.js';

/** The map design option is available in development builds, like Design Mode. */
const MAP_DESIGN_AVAILABLE = import.meta.env.DEV;

/**
 * Field Kit map: Global (regional image) / Local (terrain) tabs.
 * Marks show only sites the player has found.
 *
 * @param {ParentNode} root
 * @param {{
 *   getMapState?: () => {
 *     focusX: number,
 *     focusZ: number,
 *     heading?: number,
 *     truckX?: number | null,
 *     truckZ?: number | null,
 *     showTruck?: boolean,
   *     vehicleName?: string,
   *     playerName?: string,
   *     districtId?: string | null,
   *     discoveredLocations?: string[],
   *     discoveredDistricts?: string[],
   *     missionMarkers?: object[],
   *   },
 *   getMapSystem?: () => import('../../systems/map/MapSystem.js').MapSystem | null,
 *   getMapRendering?: () => import('../../systems/map/render/MapRenderingSystem.js').MapRenderingSystem | null,
 *   onFastTravelRequest?: (target: {
 *     kind: 'settlement' | 'truck' | 'player',
 *     id: string,
 *     label: string,
 *     travelPlayer?: { x: number, z: number, yaw: number },
 *     travelTruck?: { x: number, z: number, yaw: number },
 *   }) => void,
 * }} [hooks]
 */
export function bindMapScreen(root, hooks = {}) {
  const canvas = root.querySelector('[data-game-ui-map]');
  const mapLayout = root.querySelector('.game-ui-layout.is-map');
  const mapFrame = root.querySelector('.game-ui-map-frame');
  const legend = root.querySelector('[data-game-ui-map-legend]');
  const zoomIn = root.querySelector('[data-map-zoom-in]');
  const zoomOut = root.querySelector('[data-map-zoom-out]');
  const findPlayerBtn = root.querySelector('[data-map-find-player]');
  const resetViewBtn = root.querySelector('[data-map-reset-view]');
  const scaleEl = root.querySelector('[data-game-ui-map-scale]');
  const detail = root.querySelector('[data-game-ui-map-detail]');
  const modeTabs = [...root.querySelectorAll('[data-map-mode]')];
  const titleEl = root.querySelector('[data-game-ui-map-title]');
  const areaEl = root.querySelector('[data-game-ui-map-area]');

  /** @type {ReconMapRenderer | null} */
  let map = null;
  /** @type {'global' | 'local'} */
  let mode = 'local';
  /** @type {object | null} */
  let selected = null;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let pressX = 0;
  let pressY = 0;
  let mapDesign = false;

  const designStatus = root.querySelector('[data-map-design-status]');
  const designPopup = root.querySelector('[data-map-design-popup]');
  const designResolution = root.querySelector('[data-map-design-resolution]');
  const designCoordinate = root.querySelector('[data-map-design-coordinate]');
  const designClose = root.querySelector('[data-map-design-close]');

  function hideDesignPopup() {
    if (!designPopup) return;
    designPopup.hidden = true;
  }

  function syncDesignStatus() {
    if (designStatus) designStatus.hidden = !(mapDesign && mode === 'global');
    if (!mapDesign || mode !== 'global') hideDesignPopup();
  }

  /**
   * Convert a click on the global map to a pixel of the map image.
   * The image origin is the top-left corner. X increases to the right, and Y increases downward.
   */
  function globalMapImagePoint(clientX, clientY) {
    if (!map || !(canvas instanceof HTMLCanvasElement)) return null;
    const rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    const px = ((clientX - rect.left) / rect.width) * map.width;
    const py = ((clientY - rect.top) / rect.height) * map.height;
    const dest = map.worldMapDest();
    if (!(dest.w > 0) || !(dest.h > 0)) return null;
    const imageWidth = map.worldMapReady && map.worldMapImage.naturalWidth > 0
      ? map.worldMapImage.naturalWidth
      : WORLD_MAP_WIDTH;
    const imageHeight = map.worldMapReady && map.worldMapImage.naturalHeight > 0
      ? map.worldMapImage.naturalHeight
      : WORLD_MAP_HEIGHT;
    const u = (px - dest.x) / dest.w;
    const v = (py - dest.y) / dest.h;
    return {
      x: Math.round(Math.min(imageWidth, Math.max(0, u * imageWidth))),
      y: Math.round(Math.min(imageHeight, Math.max(0, v * imageHeight))),
      imageWidth,
      imageHeight,
    };
  }

  function showDesignPopup(clientX, clientY) {
    const point = globalMapImagePoint(clientX, clientY);
    if (!point || !designPopup || !(mapFrame instanceof HTMLElement)) return;
    if (designResolution) {
      designResolution.textContent = `Map resolution: ${point.imageWidth} × ${point.imageHeight} px`;
    }
    if (designCoordinate) {
      designCoordinate.textContent = `Clicked coordinate: X ${point.x}, Y ${point.y}`;
    }
    designPopup.hidden = false;
    const frame = mapFrame.getBoundingClientRect();
    const left = Math.min(
      Math.max(0, clientX - frame.left + 12),
      Math.max(0, frame.width - designPopup.offsetWidth - 4),
    );
    const top = Math.min(
      Math.max(0, clientY - frame.top + 12),
      Math.max(0, frame.height - designPopup.offsetHeight - 4),
    );
    designPopup.style.left = `${left}px`;
    designPopup.style.top = `${top}px`;
  }

  function toggleMapDesign() {
    if (!MAP_DESIGN_AVAILABLE || mode !== 'global') return false;
    mapDesign = !mapDesign;
    hideTip();
    syncDesignStatus();
    return true;
  }

  designClose?.addEventListener('click', (event) => {
    event.stopPropagation();
    hideDesignPopup();
  });

  /** @type {HTMLElement | null} */
  let tip = null;
  /** @type {HTMLImageElement | null} */
  let tipImg = null;
  /** @type {HTMLElement | null} */
  let tipLabel = null;
  if (mapFrame instanceof HTMLElement) {
    tip = mapFrame.querySelector('.game-ui-map-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'game-ui-map-tip';
      tip.hidden = true;
      tip.setAttribute('aria-hidden', 'true');
      tipImg = document.createElement('img');
      tipImg.alt = '';
      tipLabel = document.createElement('span');
      tip.append(tipImg, tipLabel);
      mapFrame.appendChild(tip);
    } else {
      tipImg = tip.querySelector('img');
      tipLabel = tip.querySelector('span');
    }
  }

  if (canvas instanceof HTMLCanvasElement) {
    map = new ReconMapRenderer(canvas, { scaleEl });
    map.setMode(mode);
    map.resetView();
  }

  function hideTip() {
    if (!tip) return;
    tip.hidden = true;
    tip.setAttribute('aria-hidden', 'true');
  }

  /**
   * @param {{ label: string, icon: string, x: number, y: number } | null} hit
   * @param {number} clientX
   * @param {number} clientY
   */
  function showTip(hit, clientX, clientY) {
    if (!tip || !tipImg || !tipLabel || !mapFrame || !hit) {
      hideTip();
      return;
    }
    const frame = mapFrame.getBoundingClientRect();
    if (hit.icon) {
      tipImg.hidden = false;
      tipImg.src = hit.icon;
    } else {
      tipImg.hidden = true;
      tipImg.removeAttribute('src');
    }
    tipLabel.textContent = hit.label;
    tip.hidden = false;
    tip.setAttribute('aria-hidden', 'false');
    const left = clientX - frame.left;
    const top = clientY - frame.top;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  /**
   * Visibility of each legend type, kept separately for the Global map and the Local map.
   * A missing entry means that the icon type is visible.
   * @type {{ global: Map<string, boolean>, local: Map<string, boolean> }}
   */
  const legendVisibility = { global: new Map(), local: new Map() };

  function legendTypeVisible(mapMode, type) {
    return legendVisibility[mapMode].get(type) !== false;
  }

  /**
   * Update one legend button in place. The button contains the icon and the text,
   * so a click on either part toggles the type.
   * The button stays in the document between frames, so a pointer press and release reach the same element.
   * @param {HTMLButtonElement} button
   * @param {{ type: string, icon: string, label: string }} entry
   */
  function updateLegendButton(button, entry) {
    const visible = legendTypeVisible(mode, entry.type);
    const label = String(entry.label);
    const className = `game-ui-legend-item${visible ? '' : ' is-hidden'}`;
    if (button.className !== className) button.className = className;
    if (button.getAttribute('data-legend-type') !== entry.type) button.setAttribute('data-legend-type', entry.type);
    const pressed = visible ? 'true' : 'false';
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    const title = `${visible ? 'Hide' : 'Show'} ${label}`;
    if (button.title !== title) button.title = title;

    let image = button.querySelector('img.game-ui-legend-icon');
    let text = button.querySelector('.game-ui-legend-label');
    if (!image || !text) {
      image = document.createElement('img');
      image.className = 'game-ui-legend-icon';
      image.alt = '';
      text = document.createElement('span');
      text.className = 'game-ui-legend-label';
      button.replaceChildren(image, text);
    }
    if (image.getAttribute('src') !== entry.icon) image.setAttribute('src', entry.icon);
    if (text.textContent !== label) text.textContent = label;
  }

  /**
   * Legend entries for the active map.
   * Add a new entry here when a new icon type is added to a map.
   * @returns {Array<{ type: string, icon: string, label: string }>}
   */
  function legendEntries() {
    const state = typeof hooks.getMapState === 'function' ? hooks.getMapState() : null;
    const names = unitNames();
    const showVehicle = !!state?.truckAcquired;
    const embarked = showVehicle && !state?.showTruck;
    /** @type {Array<{ type: string, icon: string, label: string }>} */
    const entries = [];
    if (mode === 'global') {
      entries.push({ type: 'fort', icon: MAP_ICON_MILBASE, label: 'US MILITARY' });
    }
    if (embarked) {
      entries.push({ type: 'truck', icon: MAP_ICON_TRUCK, label: 'TRUCK' });
    } else {
      if (showVehicle) entries.push({ type: 'truck', icon: MAP_ICON_TRUCK, label: 'TRUCK' });
      entries.push({ type: 'player', icon: MAP_ICON_PLAYER, label: names.player });
    }
    return entries;
  }

  function applyLegendVisibility() {
    if (!map) return;
    const hidden = new Set();
    for (const [type, visible] of legendVisibility[mode]) {
      if (!visible) hidden.add(type);
    }
    map.hiddenIconTypes = hidden;
  }

  legend?.addEventListener('click', (event) => {
    const target = event.target instanceof Element
      ? event.target.closest('[data-legend-type]')
      : null;
    if (!target || !legend.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    const type = target.getAttribute('data-legend-type');
    if (!type) return;
    legendVisibility[mode].set(type, !legendTypeVisible(mode, type));
    hideTip();
    applyLegendVisibility();
    syncLegend();
    refresh();
  });

  function unitNames() {
    const state = typeof hooks.getMapState === 'function' ? hooks.getMapState() : null;
    return {
      vehicle: state?.vehicleName || 'Hellhound',
      player: state?.playerName || 'Soldier',
    };
  }

  function syncLegend() {
    if (!legend) return;
    // Legend uses generic keys; map icons keep real names (Hellhound, Fort Sable, …).
    const entries = legendEntries();
    const buttons = [...legend.querySelectorAll(':scope > button[data-legend-type]')];
    const sameEntries = buttons.length === entries.length
      && buttons.every((button, index) => button.getAttribute('data-legend-type') === entries[index].type)
      && legend.children.length === buttons.length;
    if (!sameEntries) {
      const next = entries.map((entry) => {
        const button = document.createElement('button');
        button.type = 'button';
        updateLegendButton(button, entry);
        return button;
      });
      legend.replaceChildren(...next);
    } else {
      buttons.forEach((button, index) => updateLegendButton(/** @type {HTMLButtonElement} */ (button), entries[index]));
    }
    applyLegendVisibility();
  }

  /**
   * District and building names are drawn on the map surface.
   */
  function syncAreaCaption() {
    if (!(areaEl instanceof HTMLElement)) return;
    areaEl.hidden = true;
    areaEl.textContent = '';
  }

  function syncModeTabs() {
    for (const tab of modeTabs) {
      const on = tab.getAttribute('data-map-mode') === mode;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    const world = mode === 'global';
    if (titleEl) {
      titleEl.hidden = true;
      titleEl.textContent = '';
    }
    mapLayout?.classList.add('is-world-only');
    mapFrame?.classList.toggle('is-world', world);
    if (detail instanceof HTMLElement) detail.hidden = true;
    map?.setMode(mode);
    map?.resetView();
    syncLegend();
    syncFindButton();
    syncDesignStatus();
  }

  function runFlashLoop() {
    const tick = () => {
      refresh();
      if (map?.isFlashing()) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function refresh() {
    if (!map) return;
    const state = typeof hooks.getMapState === 'function'
      ? hooks.getMapState()
      : {
        focusX: 0,
        focusZ: 0,
        heading: 0,
        showTruck: false,
        vehicleName: 'Hellhound',
        playerName: 'Soldier',
        discoveredLocations: [],
        discoveredDistricts: [],
      };
    const system = typeof hooks.getMapSystem === 'function' ? hooks.getMapSystem() : null;
    const mapRendering = typeof hooks.getMapRendering === 'function' ? hooks.getMapRendering() : null;
    // Local base half-extent = full region; default zoom matches HUD max (~86 ft radius).
    const localRadius = regionLocalHalf(REGION) || system?.config.localViewRadius || regionLocalHalf();
    const pad = system?.config.globalPadding ?? 48;
    const playable = terrainBounds();
    // Clamp follow before capture so Local tracks the player like the HUD (not fort centre).
    map.focusX = state.focusX;
    map.focusZ = state.focusZ;
    map.viewHalf = localRadius;
    map.localBounds = playable;
    if (mode === 'local') map.clampLocalPan();

    /** @type {object[]} */
    let markers;
    if (mode === 'global') {
      markers = worldSettlementsFor(state.discoveredDistricts || []);
    } else {
      // Discovered sites only — names are drawn on the Local map surface.
      const discovered = state.discoveredLocations || [];
      markers = system?.markersFor(discovered) || [];
      const missions = Array.isArray(state.missionMarkers) ? state.missionMarkers : [];
      markers = [...markers, ...missions];
    }

    if (mode === 'local' && mapRendering) {
      mapRendering.syncLocalViewport({
        focusX: state.focusX,
        focusZ: state.focusZ,
        heading: state.heading ?? 0,
        zoom: map.zoom,
        panX: map.panX,
        panZ: map.panZ,
        viewHalf: localRadius,
      });
      mapRendering.tick(0, { local: true, hud: false });
      map.setWorldMapSource(mapRendering.getMapCanvas());
    } else {
      map.setWorldMapSource(null);
    }

    map.selected = selected;
    map.update({
      focusX: state.focusX,
      focusZ: state.focusZ,
      heading: state.heading ?? 0,
      truckX: state.truckX,
      truckZ: state.truckZ,
      showTruck: state.showTruck,
      truckAcquired: !!state.truckAcquired,
      vehicleName: state.vehicleName || 'Hellhound',
      playerName: state.playerName || 'Soldier',
      markers,
      viewHalf: localRadius,
      globalBounds: {
        minX: REGION.minX - pad,
        maxX: REGION.maxX + pad,
        minZ: REGION.minZ - pad,
        maxZ: REGION.maxZ + pad,
      },
      localBounds: playable,
    });
    syncLegend();
    syncAreaCaption(state);
  }

  for (const tab of modeTabs) {
    tab.addEventListener('click', () => {
      mode = tab.getAttribute('data-map-mode') === 'global' ? 'global' : 'local';
      selected = null;
      syncModeTabs();
      requestAnimationFrame(() => refresh());
    });
  }

  zoomIn?.addEventListener('click', () => {
    map?.adjustZoom(1);
    refresh();
  });
  zoomOut?.addEventListener('click', () => {
    map?.adjustZoom(-1);
    refresh();
  });
  function syncFindButton() {
    if (!(findPlayerBtn instanceof HTMLElement) || !map) return;
    const next = map.nextFindTarget();
    const label = next === 'truck' ? 'Find Truck' : 'Find Player';
    findPlayerBtn.textContent = label;
    findPlayerBtn.setAttribute('aria-label', label);
  }

  findPlayerBtn?.addEventListener('click', () => {
    map?.findPlayer();
    selected = null;
    syncFindButton();
    refresh();
    runFlashLoop();
  });
  resetViewBtn?.addEventListener('click', () => {
    map?.resetView();
    selected = null;
    refresh();
  });

  if (canvas instanceof HTMLCanvasElement) {
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      map?.adjustZoom(event.deltaY < 0 ? 1 : -1);
      refresh();
    }, { passive: false });

    canvas.addEventListener('pointerdown', (event) => {
      dragging = true;
      hideTip();
      lastX = event.clientX;
      lastY = event.clientY;
      pressX = event.clientX;
      pressY = event.clientY;
      canvas.setPointerCapture?.(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!map) return;
      if (dragging) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        map.panByPixels(dx, dy);
        refresh();
        hideTip();
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const px = ((event.clientX - rect.left) / rect.width) * map.width;
      const py = ((event.clientY - rect.top) / rect.height) * map.height;
      const hit = mode === 'local'
        ? (map.pickIcon(px, py) || map.pickMarker(px, py))
        : map.pickIcon(px, py);
      if (hit?.label) {
        showTip({
          label: String(hit.label),
          icon: hit.icon || '',
          x: hit.x ?? px,
          y: hit.y ?? py,
        }, event.clientX, event.clientY);
        // Tooltip for units / pins; hand only when the hit can open fast travel.
        const ftHot = !(hit.id === 'truck' && hit.fastTravel === false);
        canvas.style.cursor = ftHot
          ? 'var(--cursor-hand)'
          : 'var(--cursor-rad)';
      } else {
        hideTip();
        canvas.style.cursor = 'var(--cursor-rad)';
      }
    });
    canvas.addEventListener('pointerleave', () => {
      hideTip();
      if (canvas instanceof HTMLCanvasElement) canvas.style.cursor = 'var(--cursor-rad)';
    });
    const endDrag = (event) => {
      if (!dragging) return;
      dragging = false;
      try {
        canvas.releasePointerCapture?.(event.pointerId);
      } catch {
        /* ignore */
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('click', (event) => {
      if (!map) return;
      if (mapDesign && mode === 'global') {
        // A drag that pans the map is not a click for the coordinate readout.
        if (Math.hypot(event.clientX - pressX, event.clientY - pressY) > 4) return;
        hideTip();
        showDesignPopup(event.clientX, event.clientY);
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const px = ((event.clientX - rect.left) / rect.width) * map.width;
      const py = ((event.clientY - rect.top) / rect.height) * map.height;
      const marker = map.pickMarker(px, py);
      const icon = map.pickIcon(px, py);
      selected = marker;

      if (mode === 'global' && typeof hooks.onFastTravelRequest === 'function') {
        if (icon?.id === 'truck' || icon?.id === 'player') {
          if (icon.id === 'truck' && !map.truckAcquired) {
            hideTip();
            refresh();
            return;
          }
          hooks.onFastTravelRequest({
            kind: /** @type {'truck' | 'player'} */ (icon.id),
            id: String(icon.id),
            label: String(icon.label || icon.id),
          });
          hideTip();
          refresh();
          return;
        }
        const fromIcon = icon?.id
          ? map.markers.find((m) => m.mapSpace === 'world' && m.id === icon.id)
          : null;
        const settlement = (marker?.mapSpace === 'world' ? marker : null) || fromIcon;
        if (settlement) {
          hooks.onFastTravelRequest({
            kind: 'settlement',
            id: String(settlement.id || settlement.districtId || 'region'),
            label: String(settlement.label || 'Region'),
            travelPlayer: settlement.travelPlayer,
            travelTruck: settlement.travelTruck,
          });
          hideTip();
          refresh();
          return;
        }
      }

      if (mode === 'local' && (marker?.label || icon?.label)) {
        const hit = marker || icon;
        showTip({
          label: String(hit.label),
          icon: hit.icon || '',
          x: px,
          y: py,
        }, event.clientX, event.clientY);
      } else {
        hideTip();
      }
      refresh();
    });
  }

  syncModeTabs();

  /**
   * Same step as the Zoom + / Zoom − buttons and mouse wheel.
   * @param {number} steps  +1 zoom in, −1 zoom out
   */
  function adjustZoom(steps) {
    if (!map || !steps) return;
    map.adjustZoom(steps);
    refresh();
  }

  /**
   * @param {'local' | 'global'} next
   */
  function setMapMode(next) {
    const modeId = next === 'global' ? 'global' : 'local';
    if (mode === modeId) return;
    mode = modeId;
    selected = null;
    syncModeTabs();
    requestAnimationFrame(() => refresh());
  }

  /**
   * @param {number} dxPx
   * @param {number} dyPx
   */
  function panByPixels(dxPx, dyPx) {
    if (!map || (!dxPx && !dyPx)) return;
    map.panByPixels(dxPx, dyPx);
    refresh();
  }

  function findPlayer() {
    map?.findPlayer();
    selected = null;
    syncFindButton();
    refresh();
    runFlashLoop();
  }

  function resetView() {
    map?.resetView();
    selected = null;
    refresh();
  }

  /** Client bounds of the map image viewer (canvas). */
  function getViewerBounds() {
    if (!(canvas instanceof HTMLCanvasElement)) return null;
    const bounds = canvas.getBoundingClientRect();
    if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
    return bounds;
  }

  /**
   * True when client point sits on a hoverable map icon (settlement / unit).
   * @param {number} clientX
   * @param {number} clientY
   */
  function pickIconAt(clientX, clientY) {
    if (!map || !(canvas instanceof HTMLCanvasElement)) return null;
    const rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    const px = ((clientX - rect.left) / rect.width) * map.width;
    const py = ((clientY - rect.top) / rect.height) * map.height;
    const icon = map.pickIcon(px, py);
    if (icon && (icon.label || icon.icon)) return icon;
    const marker = map.pickMarker(px, py);
    if (mode === 'global' && marker?.mapSpace === 'world' && marker?.label) return marker;
    if (mode === 'local' && marker?.label) return marker;
    return null;
  }

  return {
    show() {
      mapDesign = false;
      syncModeTabs();
      requestAnimationFrame(() => refresh());
    },
    toggleMapDesign,
    refresh,
    adjustZoom,
    setMapMode,
    /**
     * Step Local map and Global map. R1 moves forward and L1 moves back.
     * @param {number} delta
     */
    cycleMapMode(delta) {
      if (!delta) return;
      const order = ['local', 'global'];
      const index = Math.max(0, order.indexOf(mode));
      setMapMode(order[(index + delta + order.length) % order.length]);
    },
    panByPixels,
    findPlayer,
    resetView,
    getViewerBounds,
    pickIconAt,
    getMode: () => mode,
    isLocalMode: () => mode === 'local',
  };
}
