import { COMPOUND } from '../../world/fortSableLayout.js';
import { PAD, REGION, regionLocalHalf, terrainBounds } from '../../world/fortSable.js';
import { drawFortSableApproaches } from './fortSableRoadOverlay.js';
import { districtMapLabels } from '../../world/districts.js';
import { formatDistance, isMetric } from '../../systems/UnitSystem.js';
import { mapDrawRecords } from '../../systems/map/MapCatalog.js';
import {
  MAP_ICON_PLAYER,
  MAP_ICON_TRUCK,
  WORLD_MAP_ASPECT,
  WORLD_MAP_URL,
  WORLD_MAP_WIDTH,
  WORLD_MAP_WIDTH_METRES,
  worldMapScaleBarMetres,
  worldToGlobalMapUv,
} from '../../systems/map/WorldMapCatalog.js';
import { REGION_ROWS, REGION_SIZE, REGIONS, regionCorners } from '../../world/regionCatalog.js';
import { featureFill, fillTerrainGround, TERRAIN_FEATURE } from './mapTerrainInk.js';
import { NAV_ZOOM_MAX } from '../TerrainMap.js';

/** Local map: zoom 1 fills the frame with the fort. The minimum shows one whole world square. */
const LOCAL_ZOOM_MIN = regionLocalHalf(REGION) / (REGION_SIZE / 2);
/** Building names overlap when the fort is drawn smaller than this. */
const PLACE_LABEL_ZOOM_MIN = 0.6;
/**
 * Default Local zoom matches HUD max zoom: same world radius
 * (~86 ft / ~26 m half-extent), scaled to fill the Field Kit window.
 */
export const LOCAL_ZOOM_DEFAULT = NAV_ZOOM_MAX;
/** World map zoom 1 fits the whole image and region grid inside the frame. */
const WORLD_ZOOM_MIN = 1;
const ZOOM_MIN = LOCAL_ZOOM_MIN;
const ZOOM_MAX = 6;
const ZOOM_STEP = 0.18;
const GLOBAL_ICON_SIZE = 36;
const UNIT_ICON_SIZE = 28;
const ICON_GAP = 8;
const SCALE_STEPS = [10, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];

const INK = {
  paper: '#2a2924',
  paperGrain: 'rgba(70, 64, 52, 0.35)',
  contour: 'rgba(110, 100, 78, 0.22)',
  pad: '#3a362e',
  road: '#2f2c27',
  building: '#5c574e',
  compound: 'rgba(150, 130, 90, 0.55)',
  grid: 'rgba(160, 148, 118, 0.18)',
  gridStrong: 'rgba(180, 164, 126, 0.32)',
  label: 'rgba(220, 210, 188, 0.9)',
  labelMuted: 'rgba(170, 158, 130, 0.75)',
  player: '#d4b06a',
  vehicle: '#7ab89a',
  mission: '#c47a5a',
  medical: '#8a9e7a',
  military: '#c4a574',
  danger: '#a86a5a',
  unknown: 'rgba(180, 170, 150, 0.7)',
  important: '#c4a574',
  fuel: '#b89a5a',
  rim: 'rgba(196, 165, 116, 0.45)',
  frame: '#1c1914',
};

function clampZoom(value, min = ZOOM_MIN) {
  if (!Number.isFinite(value)) return Math.max(min, 1);
  return Math.min(ZOOM_MAX, Math.max(min, value));
}

function cleanScale(metres) {
  if (!Number.isFinite(metres) || metres <= 0) return 100;
  let best = SCALE_STEPS[0];
  let bestDelta = Math.abs(metres - best);
  for (const step of SCALE_STEPS) {
    const delta = Math.abs(metres - step);
    if (delta < bestDelta) {
      best = step;
      bestDelta = delta;
    }
  }
  return best;
}

function markerColor(category) {
  return INK[category] || INK.important;
}

/**
 * Rectangular military recon map. Full terrain always drawn; markers are supplied by the UI.
 */
export class ReconMapRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ scaleEl?: HTMLElement | null }} [opts]
   */
  constructor(canvas, opts = {}) {
    if (!canvas) throw new Error('Recon map canvas is missing.');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scaleEl = opts.scaleEl ?? null;
    /** @type {'global' | 'local'} */
    this.mode = 'local';
    this.zoom = LOCAL_ZOOM_DEFAULT;
    this.panX = 0;
    this.panZ = 0;
    this.focusX = 0;
    this.focusZ = 0;
    this.playerX = 0;
    this.playerZ = 0;
    this.playerHeading = 0;
    this.truckX = null;
    this.truckZ = null;
    this.showTruck = false;
    /** False until the Hellhound has been entered at least once. */
    this.truckAcquired = false;
    this.vehicleName = 'Hellhound';
    this.playerName = 'Soldier';
    this.viewHalf = regionLocalHalf(REGION);
    this.globalBounds = {
      minX: REGION.minX,
      maxX: REGION.maxX,
      minZ: REGION.minZ,
      maxZ: REGION.maxZ,
    };
    /** Local map clamp box = playable terrain (same area the HUD can show). */
    this.localBounds = terrainBounds();
    /** @type {object[]} */
    this.markers = [];
    /** @type {object | null} */
    this.selected = null;
    this.width = 560;
    this.height = 560;
    this.dpr = 1;
    this.placements = mapDrawRecords();
    /** @type {HTMLImageElement} */
    this.worldMapImage = new Image();
    this.worldMapReady = false;
    this.worldMapImage.decoding = 'async';
    this.worldMapImage.onload = () => {
      this.worldMapReady = true;
      this.draw();
    };
    this.worldMapImage.src = WORLD_MAP_URL;
    /** @type {Map<string, HTMLImageElement>} */
    this.iconImages = new Map();
    /** @type {Array<{ id: string, label: string, icon: string, x: number, y: number, size: number }>} */
    this.iconHits = [];
    /** Icon types that the legend has hidden on the active map. */
    this.hiddenIconTypes = new Set();
    /** @type {string | null} */
    this.flashIconId = null;
    this.flashUntil = 0;
    /** @type {'player' | 'truck' | null} Last Find Player / Find Truck target. */
    this.lastFindTarget = null;
    /** @type {HTMLCanvasElement | null} */
    this.worldMapSource = null;
    /** District static titles only (Fort Sable). */
    this.regionLabels = districtMapLabels();
  }

  /**
   * Bind the shared 3D overhead staging canvas (same source as the HUD minimap).
   * @param {HTMLCanvasElement | null} canvas
   */
  setWorldMapSource(canvas) {
    this.worldMapSource = canvas || null;
  }

  /**
   * @param {'global' | 'local'} mode
   */
  setMode(mode) {
    const next = mode === 'global' ? 'global' : 'local';
    if (next !== this.mode) {
      this.mode = next;
      this.panX = 0;
      this.panZ = 0;
    } else {
      this.mode = next;
    }
  }

  setZoom(zoom) {
    const min = this.mode === 'global' ? WORLD_ZOOM_MIN : LOCAL_ZOOM_MIN;
    this.zoom = clampZoom(zoom, min);
    if (this.mode === 'global') this.clampWorldPan();
    else this.clampLocalPan();
    return this.zoom;
  }

  adjustZoom(delta) {
    // Below zoom 1 the step shrinks with the zoom, so each press feels the same.
    return this.setZoom(this.zoom + delta * ZOOM_STEP * Math.min(1, this.zoom));
  }

  /**
   * @param {number} dxPx
   * @param {number} dyPx
   */
  panByPixels(dxPx, dyPx) {
    if (this.mode === 'global') {
      const dest = this.worldMapDest();
      if (!(dest.fitW > 0) || !(dest.fitH > 0)) return;
      this.panX -= dxPx / dest.fitW;
      this.panZ -= dyPx / dest.fitH;
      this.clampWorldPan();
      return;
    }
    const mpp = this.metresPerPixel();
    this.panX -= dxPx * mpp;
    this.panZ += dyPx * mpp;
    this.clampLocalPan();
  }

  recenterOnPlayer() {
    this.panX = 0;
    this.panZ = 0;
    if (this.mode === 'global') this.clampWorldPan();
    else this.clampLocalPan();
  }

  /** Default zoom and pan for the active map mode. */
  resetView() {
    this.panX = 0;
    this.panZ = 0;
    this.setZoom(this.mode === 'local' ? LOCAL_ZOOM_DEFAULT : 1);
  }

  /**
   * Next Find button target (cycles player ↔ truck when the truck is acquired).
   * When embarked, only the combined truck icon exists — always home on it.
   * @returns {'player' | 'truck'}
   */
  nextFindTarget() {
    if (!this.truckAcquired) return 'player';
    if (!this.showTruck) return 'truck';
    return this.lastFindTarget === 'player' ? 'truck' : 'player';
  }

  /**
   * Pan to player or truck on successive presses, then flash that icon.
   * Local: centres the chosen unit. Global: centres Fort Sable and flashes the unit icon.
   * @param {number} [durationMs=1400]
   * @returns {'player' | 'truck'}
   */
  findPlayer(durationMs = 1400) {
    const target = this.nextFindTarget();
    this.lastFindTarget = target;
    this.focusOnFindTarget(target);
    this.flashIconId = target;
    this.flashUntil = performance.now() + Math.max(400, durationMs);
    return target;
  }

  /**
   * @param {'player' | 'truck'} target
   */
  focusOnFindTarget(target) {
    if (this.mode === 'global') {
      const home = this.markers.find((m) => m.id === 'fort-sable' && m.mapSpace === 'world');
      if (home && Number.isFinite(home.u) && Number.isFinite(home.v)) {
        this.panX = (home.u - 0.5) * this.zoom;
        this.panZ = (home.v - 0.5) * this.zoom;
        this.clampWorldPan();
      } else {
        this.panX = 0;
        this.panZ = 0;
      }
      return;
    }

    // Local: pan so camera centre = unit world XZ (focus + pan).
    let x = this.playerX;
    let z = this.playerZ;
    if (target === 'truck') {
      if (Number.isFinite(this.truckX) && Number.isFinite(this.truckZ)) {
        x = this.truckX;
        z = this.truckZ;
      } else if (!this.showTruck) {
        // Embarked — truck shares the player / focus pose.
        x = this.focusX;
        z = this.focusZ;
      }
    }
    this.panX = x - this.focusX;
    this.panZ = z - this.focusZ;
    this.clampLocalPan();
  }

  isFlashing() {
    return !!this.flashIconId && performance.now() < this.flashUntil;
  }

  /**
   * Keep the Local view inside the playable terrain (REGION + skirt), like the HUD.
   * Follows focus (player/truck); only lock to centre when the view is larger than the bounds.
   */
  clampLocalPan() {
    const b = this.localBounds || this.globalBounds;
    if (!b) {
      this.panX = 0;
      this.panZ = 0;
      return;
    }
    const half = this.viewHalf / Math.max(LOCAL_ZOOM_MIN, this.zoom);
    const sizeX = b.maxX - b.minX;
    const sizeZ = b.maxZ - b.minZ;
    const midX = (b.minX + b.maxX) * 0.5;
    const midZ = (b.minZ + b.maxZ) * 0.5;
    const fillsX = half * 2 >= sizeX - 1e-3;
    const fillsZ = half * 2 >= sizeZ - 1e-3;
    // View larger than the playable area: pin to centre (no empty border).
    if (fillsX && fillsZ) {
      this.panX = midX - this.focusX;
      this.panZ = midZ - this.focusZ;
      return;
    }
    let camX = this.focusX + this.panX;
    let camZ = this.focusZ + this.panZ;
    // Drop obsolete centre-lock pan (camera stuck on mid while focus is elsewhere).
    const focusAway = Math.hypot(this.focusX - midX, this.focusZ - midZ) > half * 0.2;
    const camOnMid = Math.hypot(camX - midX, camZ - midZ) < 1.5;
    if (focusAway && camOnMid) {
      this.panX = 0;
      this.panZ = 0;
      camX = this.focusX;
      camZ = this.focusZ;
    }
    if (!fillsX) camX = Math.min(b.maxX - half, Math.max(b.minX + half, camX));
    else camX = midX;
    if (!fillsZ) camZ = Math.min(b.maxZ - half, Math.max(b.minZ + half, camZ));
    else camZ = midZ;
    this.panX = camX - this.focusX;
    this.panZ = camZ - this.focusZ;
  }

  /**
   * Keep the world map inside the frame. At zoom 1 the whole image fits, so pan stays centred.
   */
  clampWorldPan() {
    const { fitW, fitH, w, h } = this.worldMapMetrics();
    if (!(fitW > 0) || !(fitH > 0)) {
      this.panX = 0;
      this.panZ = 0;
      return;
    }
    const maxPanX = w > this.width ? (w - this.width) / (2 * fitW) : 0;
    const maxPanY = h > this.height ? (h - this.height) / (2 * fitH) : 0;
    this.panX = Math.min(maxPanX, Math.max(-maxPanX, this.panX));
    this.panZ = Math.min(maxPanY, Math.max(-maxPanY, this.panZ));
  }

  worldMapMetrics() {
    const aspect = this.worldMapReady && this.worldMapImage.naturalWidth > 0
      ? this.worldMapImage.naturalWidth / this.worldMapImage.naturalHeight
      : WORLD_MAP_ASPECT;
    // Contain the whole image. Zoom 1 shows every region cell, edge to edge.
    const availW = Math.max(1, this.width);
    const availH = Math.max(1, this.height);
    let fitW;
    let fitH;
    if (availW / availH > aspect) {
      fitH = availH;
      fitW = fitH * aspect;
    } else {
      fitW = availW;
      fitH = fitW / aspect;
    }
    return {
      fitW,
      fitH,
      w: fitW * this.zoom,
      h: fitH * this.zoom,
      aspect,
      pad: 0,
    };
  }

  metresPerPixel() {
    const short = Math.min(this.width, this.height);
    if (short <= 0) return 1;
    if (this.mode === 'global') {
      const dest = this.worldMapDest();
      return dest.w > 0 ? WORLD_MAP_WIDTH / dest.w : 1;
    }
    return (this.viewHalf * 2) / (this.zoom * short);
  }

  /**
   * Contained destination for the landscape world map.
   * Zoom scales the image and the region grid together about the canvas centre.
   * panX/panZ are UV offsets of the image.
   */
  worldMapDest() {
    const { fitW, fitH, w, h } = this.worldMapMetrics();
    return {
      x: this.width * 0.5 - w * 0.5 - this.panX * fitW,
      y: this.height * 0.5 - h * 0.5 - this.panZ * fitH,
      w,
      h,
      fitW,
      fitH,
    };
  }

  /**
   * @param {number} u
   * @param {number} v
   */
  uvToPixel(u, v) {
    const dest = this.worldMapDest();
    return {
      x: dest.x + u * dest.w,
      y: dest.y + v * dest.h,
    };
  }

  /**
   * @param {string} url
   * @returns {HTMLImageElement | null}
   */
  iconImage(url) {
    if (!url) return null;
    let img = this.iconImages.get(url);
    if (img) return img.complete && img.naturalWidth > 0 ? img : null;
    img = new Image();
    img.decoding = 'async';
    img.onload = () => this.draw();
    img.src = url;
    this.iconImages.set(url, img);
    return null;
  }

  /**
   * @param {{
   *   focusX: number,
   *   focusZ: number,
   *   heading?: number,
   *   truckX?: number | null,
   *   truckZ?: number | null,
   *   showTruck?: boolean,
   *   truckAcquired?: boolean,
   *   vehicleName?: string,
   *   playerName?: string,
   *   markers?: object[],
   *   viewHalf?: number,
   *   globalBounds?: { minX: number, maxX: number, minZ: number, maxZ: number },
   *   localBounds?: { minX: number, maxX: number, minZ: number, maxZ: number },
   * }} state
   */
  update(state) {
    this.focusX = state.focusX ?? 0;
    this.focusZ = state.focusZ ?? 0;
    this.playerX = this.focusX;
    this.playerZ = this.focusZ;
    this.playerHeading = state.heading ?? 0;
    this.truckX = state.truckX ?? null;
    this.truckZ = state.truckZ ?? null;
    this.showTruck = !!state.showTruck;
    this.truckAcquired = !!state.truckAcquired;
    this.vehicleName = state.vehicleName || this.vehicleName || 'Hellhound';
    this.playerName = state.playerName || this.playerName || 'Soldier';
    this.markers = state.markers ?? [];
    if (Number.isFinite(state.viewHalf)) this.viewHalf = /** @type {number} */ (state.viewHalf);
    if (state.globalBounds) this.globalBounds = state.globalBounds;
    if (state.localBounds) this.localBounds = state.localBounds;
    this.syncBuffer();
    if (this.mode === 'global') this.clampWorldPan();
    else this.clampLocalPan();
    this.draw();
    this.updateScaleReadout();
  }

  syncBuffer() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || 560));
    const cssH = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || 560));
    this.width = cssW;
    this.height = cssH;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  updateScaleReadout() {
    if (!this.scaleEl) return;
    this.scaleEl.textContent = formatDistance(this.scaleBarMetres()).text;
  }

  /**
   * Real-world metres per screen pixel for the scale bar.
   * Global: the regional image spans the region catalog west to east.
   */
  scaleMetresPerPixel() {
    if (this.mode === 'global') {
      const dest = this.worldMapDest();
      return dest.w > 0 ? WORLD_MAP_WIDTH_METRES / dest.w : 1;
    }
    return this.metresPerPixel();
  }

  /** Round scale-bar length in metres for the current mode and unit system. */
  scaleBarMetres() {
    const target = this.scaleMetresPerPixel() * Math.min(this.width, this.height) * 0.28;
    if (this.mode === 'global') return worldMapScaleBarMetres(target, isMetric());
    return cleanScale(target);
  }

  /**
   * Centre of the camera in world XZ (player + pan).
   */
  cameraWorld() {
    if (this.mode === 'global') {
      const cx = (this.globalBounds.minX + this.globalBounds.maxX) * 0.5 + this.panX;
      const cz = (this.globalBounds.minZ + this.globalBounds.maxZ) * 0.5 + this.panZ;
      return { x: cx, z: cz };
    }
    return { x: this.focusX + this.panX, z: this.focusZ + this.panZ };
  }

  worldToPixel(x, z) {
    const cam = this.cameraWorld();
    const mpp = this.metresPerPixel();
    return {
      x: this.width * 0.5 + (x - cam.x) / mpp,
      y: this.height * 0.5 - (z - cam.z) / mpp,
    };
  }

  /**
   * @param {number} px
   * @param {number} py
   */
  pixelToWorld(px, py) {
    const cam = this.cameraWorld();
    const mpp = this.metresPerPixel();
    return {
      x: cam.x + (px - this.width * 0.5) * mpp,
      z: cam.z - (py - this.height * 0.5) * mpp,
    };
  }

  /**
   * Hit-test markers near a canvas pixel.
   * @param {number} px
   * @param {number} py
   */
  /**
   * Pin / unit icon scale with map zoom.
   * Global: zoom 1 = base size. Local: default zoom keeps base size.
   */
  pinScale() {
    if (this.mode === 'global') return Math.max(1, this.zoom);
    // Icons stay large enough to find when a whole square is in view.
    return Math.max(0.5, this.zoom / LOCAL_ZOOM_DEFAULT);
  }

  /** Legend type of a map icon. Settlement pins on the global map are forts. */
  iconTypeOf(hit) {
    if (hit?.id === 'truck' || hit?.id === 'player') return hit.id;
    if (hit?.legendType) return hit.legendType;
    if (hit?.mapSpace === 'world') return 'fort';
    return hit?.category || 'marker';
  }

  iconTypeVisible(hit) {
    return !this.hiddenIconTypes?.has(this.iconTypeOf(hit));
  }

  pickMarker(px, py) {
    const scale = this.pinScale();
    const reach = this.mode === 'global'
      ? GLOBAL_ICON_SIZE * scale * 0.65
      : Math.max(10, 14 * scale);
    let best = null;
    let bestDist = reach;
    for (const marker of this.markers) {
      if (this.mode === 'global' && marker.mapSpace === 'world' && !this.iconTypeVisible({ ...marker, legendType: 'fort' })) continue;
      const p = marker.mapSpace === 'world'
        ? this.uvToPixel(marker.u, marker.v)
        : this.worldToPixel(marker.x, marker.z);
      const d = Math.hypot(p.x - px, p.y - py);
      if (d < bestDist) {
        best = marker;
        bestDist = d;
      }
    }
    return best;
  }

  /**
   * Hit-test map icons (base / truck / player) for hover tooltips.
   * Prefers truck / player over the settlement pin when both overlap.
   * @param {number} px
   * @param {number} py
   */
  pickIcon(px, py) {
    /** @type {typeof this.iconHits[number] | null} */
    let bestUnit = null;
    let bestUnitDist = Infinity;
    /** @type {typeof this.iconHits[number] | null} */
    let bestOther = null;
    let bestOtherDist = Infinity;
    for (const hit of this.iconHits) {
      const isUnit = hit.id === 'truck' || hit.id === 'player';
      // Tighter box on large settlement pins so unit icons below stay clickable.
      const half = hit.size * (isUnit ? 0.55 : 0.4);
      const dx = px - hit.x;
      const dy = py - hit.y;
      if (Math.abs(dx) > half || Math.abs(dy) > half) continue;
      const d = Math.hypot(dx, dy);
      if (isUnit) {
        if (d < bestUnitDist) {
          bestUnit = hit;
          bestUnitDist = d;
        }
      } else if (d < bestOtherDist) {
        bestOther = hit;
        bestOtherDist = d;
      }
    }
    return bestUnit || bestOther;
  }

  /**
   * Push icons apart so their boxes do not overlap.
   * @param {Array<{ id?: string, x: number, y: number, size: number }>} icons
   * @param {{ allowOverlap?: (a: object, b: object) => boolean }} [opts]
   */
  separateIcons(icons, opts = {}) {
    const allowOverlap = opts.allowOverlap;
    for (let pass = 0; pass < 10; pass += 1) {
      let moved = false;
      for (let i = 0; i < icons.length; i += 1) {
        for (let j = i + 1; j < icons.length; j += 1) {
          const a = icons[i];
          const b = icons[j];
          if (allowOverlap?.(a, b)) continue;
          const gap = ICON_GAP * ((a.size + b.size) * 0.5 / UNIT_ICON_SIZE);
          const minDist = (a.size + b.size) * 0.5 + gap;
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          if (dist < 1e-4) {
            dx = 1;
            dy = 0;
            dist = 1;
          }
          if (dist >= minDist) continue;
          const push = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return icons;
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.iconHits = [];
    const dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.fillStyle = INK.frame;
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.save();
    ctx.beginPath();
    ctx.rect(1, 1, this.width - 2, this.height - 2);
    ctx.clip();

    if (this.mode === 'global') {
      this.drawWorldMap(ctx);
    } else {
      // Same display path as the HUD minimap: live overhead capture.
      if (this.worldMapSource) {
        this.drawWorldCapture(ctx);
      } else {
        const cam = this.cameraWorld();
        fillTerrainGround(ctx, {
          width: this.width,
          height: this.height,
          metresPerPixel: this.metresPerPixel(),
          worldToPixel: (x, z) => this.worldToPixel(x, z),
          camX: cam.x,
          camZ: cam.z,
          stepMetres: Math.max(4, this.metresPerPixel() * 3),
        });
        this.drawPad(ctx);
        this.drawCompound(ctx);
        this.drawDriveRoad(ctx);
        this.drawPlacements(ctx);
        this.drawMilitaryGrid(ctx);
      }

      this.drawRegionLabels(ctx);
      this.drawPlaceLabels(ctx);
      this.drawLocalUnits(ctx);
    }

    const selectedVisible = this.selected
      && !(this.mode === 'global' && this.selected.mapSpace === 'world' && this.hiddenIconTypes?.has('fort'));
    if (this.selected && selectedVisible) {
      const p = this.selected.mapSpace === 'world'
        ? this.uvToPixel(this.selected.u, this.selected.v)
        : this.worldToPixel(this.selected.x, this.selected.z);
      ctx.beginPath();
      ctx.arc(
        p.x,
        p.y,
        this.mode === 'global'
          ? GLOBAL_ICON_SIZE * 0.55 * this.pinScale()
          : Math.max(8, 10 * this.pinScale()),
        0,
        Math.PI * 2,
      );
      ctx.strokeStyle = INK.player;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore();

    ctx.strokeStyle = INK.rim;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(1.5, 1.5, this.width - 3, this.height - 3);

    this.drawHudChrome(ctx);
  }

  /**
   * Blit the shared orthographic world capture into the Local Map frame.
   * The capture centre and half-extent match cameraWorld() / viewHalf / zoom.
   * @param {CanvasRenderingContext2D} ctx
   */
  drawWorldCapture(ctx) {
    const src = this.worldMapSource;
    if (!src || !(src.width > 0) || !(src.height > 0)) {
      ctx.fillStyle = INK.paper;
      ctx.fillRect(0, 0, this.width, this.height);
      return;
    }
    // Fill the frame edge-to-edge. Local CSS keeps the frame square to the region.
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, this.width, this.height);
  }

  drawWorldMap(ctx) {
    const dest = this.worldMapDest();
    if (this.worldMapReady) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.worldMapImage, dest.x, dest.y, dest.w, dest.h);
    } else {
      ctx.fillStyle = INK.paper;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.fillStyle = INK.labelMuted;
      ctx.font = '12px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Loading regional map…', this.width * 0.5, this.height * 0.5);
    }

    this.drawRegionGrid(ctx);

    for (const marker of this.markers) {
      if (marker.mapSpace !== 'world') this.drawMarker(ctx, marker);
    }
    this.drawWorldUnits(ctx);
  }

  /** Region borders covering the global map. */
  drawRegionGrid(ctx) {
    const dest = this.worldMapDest();
    const zoom = Math.max(WORLD_ZOOM_MIN, this.zoom);
    const outline = 2.4 * zoom;
    ctx.save();
    ctx.beginPath();
    ctx.rect(dest.x - outline, dest.y - outline, dest.w + outline * 2, dest.h + outline * 2);
    ctx.clip();
    ctx.lineJoin = 'miter';
    for (const region of REGIONS) {
      const corners = regionCorners(region).map((corner) => {
        const uv = worldToGlobalMapUv(corner.x, corner.z);
        return this.uvToPixel(uv.u, uv.v);
      });
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
      ctx.closePath();
      ctx.strokeStyle = 'rgba(18, 14, 8, 0.55)';
      ctx.lineWidth = outline;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(236, 206, 112, 0.9)';
      ctx.lineWidth = 1.15 * zoom;
      ctx.stroke();
    }
    this.drawRegionGridLabels(ctx, zoom);
    ctx.restore();
  }

  /**
   * Column and row of each region, counted from the north-west cell.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} zoom
   */
  drawRegionGridLabels(ctx, zoom) {
    const fontPx = Math.max(8, Math.round(11 * zoom));
    const pad = Math.max(3, 4 * zoom);
    ctx.font = `700 ${fontPx}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, 2.4 * zoom);
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.82)';
    ctx.fillStyle = 'rgba(255, 236, 176, 0.96)';
    for (const region of REGIONS) {
      const uv = worldToGlobalMapUv(region.minX, region.maxZ);
      const corner = this.uvToPixel(uv.u, uv.v);
      const label = `${region.column + 1},${REGION_ROWS - region.row}`;
      const x = corner.x + pad;
      const y = corner.y + pad;
      ctx.strokeText(label, x, y);
      ctx.fillText(label, x, y);
    }
  }

  /**
   * Local recon: truck + player icons, spaced so they never overlap.
   * @param {CanvasRenderingContext2D} ctx
   */
  drawLocalUnits(ctx) {
    /** @type {Array<{ id: string, label: string, icon: string, x: number, y: number, size: number }>} */
    const icons = [];
    const unitSize = UNIT_ICON_SIZE * this.pinScale();
    const showVehicle = this.truckAcquired;
    const inTruck = showVehicle && !this.showTruck;
    const vehicleLabel = this.vehicleName || 'Hellhound';
    const playerLabel = this.playerName || 'Soldier';
    if (inTruck) {
      // Embarked: one truck icon; hover names both vehicle and player.
      const p = this.worldToPixel(this.playerX, this.playerZ);
      icons.push({
        id: 'truck',
        label: `${vehicleLabel} · ${playerLabel}`,
        icon: MAP_ICON_TRUCK,
        x: p.x,
        y: p.y,
        size: unitSize,
      });
    } else {
      if (
        showVehicle
        && Number.isFinite(this.truckX)
        && Number.isFinite(this.truckZ)
      ) {
        const t = this.worldToPixel(this.truckX, this.truckZ);
        icons.push({
          id: 'truck',
          label: vehicleLabel,
          icon: MAP_ICON_TRUCK,
          x: t.x,
          y: t.y,
          size: unitSize,
        });
      }
      const p = this.worldToPixel(this.playerX, this.playerZ);
      icons.push({
        id: 'player',
        label: playerLabel,
        icon: MAP_ICON_PLAYER,
        x: p.x,
        y: p.y,
        size: unitSize,
      });
    }
    this.separateIcons(icons);
    for (const hit of icons) {
      if (!this.iconTypeVisible(hit)) continue;
      this.drawUnitIcon(ctx, hit.x, hit.y, hit.icon, hit.size, hit.id);
      this.iconHits.push(hit);
    }
  }

  /**
   * World map: settlements plus truck / player, spaced with no overlap.
   * @param {CanvasRenderingContext2D} ctx
   */
  drawWorldUnits(ctx) {
    /** @type {Array<{ id: string, label: string, icon: string, x: number, y: number, size: number }>} */
    const icons = [];
    const scale = this.pinScale();
    const pinSize = GLOBAL_ICON_SIZE * scale;
    const unitSize = UNIT_ICON_SIZE * scale;
    let home = null;
    for (const marker of this.markers) {
      if (marker.mapSpace !== 'world') continue;
      const p = this.uvToPixel(marker.u, marker.v);
      const hit = {
        id: marker.id,
        label: marker.label || '',
        icon: marker.icon,
        x: p.x,
        y: p.y,
        size: pinSize,
        legendType: 'fort',
      };
      icons.push(hit);
      if (marker.id === 'fort-sable') home = hit;
    }
    if (home) {
      const showVehicle = this.truckAcquired;
      const inTruck = showVehicle && !this.showTruck;
      const vehicleLabel = this.vehicleName || 'Hellhound';
      const playerLabel = this.playerName || 'Soldier';
      // Each unit pin is at its world position, relative to the Fort Sable location centre.
      const placeAt = (x, z) => {
        const uv = worldToGlobalMapUv(x, z);
        return this.uvToPixel(uv.u, uv.v);
      };
      if (inTruck) {
        // Embarked: one truck icon at the shared position; hover names both.
        const p = placeAt(this.playerX, this.playerZ);
        icons.push({
          id: 'truck',
          label: `${vehicleLabel} · ${playerLabel}`,
          icon: MAP_ICON_TRUCK,
          x: p.x,
          y: p.y,
          size: unitSize,
          fastTravel: true,
        });
      } else {
        if (
          showVehicle
          && Number.isFinite(this.truckX)
          && Number.isFinite(this.truckZ)
        ) {
          const t = placeAt(this.truckX, this.truckZ);
          icons.push({
            id: 'truck',
            label: vehicleLabel,
            icon: MAP_ICON_TRUCK,
            x: t.x,
            y: t.y,
            size: unitSize,
            fastTravel: true,
          });
        }
        const p = placeAt(this.playerX, this.playerZ);
        icons.push({
          id: 'player',
          label: playerLabel,
          icon: MAP_ICON_PLAYER,
          x: p.x,
          y: p.y,
          size: unitSize,
        });
      }
    }
    for (const hit of icons) {
      if (!this.iconTypeVisible(hit)) continue;
      this.drawUnitIcon(ctx, hit.x, hit.y, hit.icon, hit.size, hit.id);
      this.iconHits.push(hit);
    }
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} x
   * @param {number} y
   * @param {string} url
   * @param {number} [size]
   * @param {string} [id]
   */
  drawUnitIcon(ctx, x, y, url, size = UNIT_ICON_SIZE, id = '') {
    const icon = this.iconImage(url);
    const flashing = id
      && this.flashIconId === id
      && performance.now() < this.flashUntil;
    const pulse = flashing
      ? 1 + 0.22 * (0.5 + 0.5 * Math.sin(performance.now() / 75))
      : 1;
    const drawSize = size * pulse;
    ctx.save();
    ctx.translate(x, y);
    // No filled plate — keep PNG alpha clear (e.g. milbase.png).
    if (flashing) {
      ctx.beginPath();
      ctx.rect(-drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.strokeStyle = INK.player;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    if (icon) {
      ctx.drawImage(icon, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
    }
    ctx.restore();
  }

  drawPaperGrain(ctx) {
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = INK.paperGrain;
    for (let i = 0; i < 48; i += 1) {
      const x = (i * 97) % this.width;
      const y = (i * 53) % this.height;
      ctx.fillRect(x, y, 18 + (i % 5), 1);
    }
    ctx.restore();
  }

  drawContours(ctx) {
    ctx.strokeStyle = INK.contour;
    ctx.lineWidth = 1;
    const cam = this.cameraWorld();
    const mpp = this.metresPerPixel();
    const halfW = this.width * 0.5 * mpp;
    const halfH = this.height * 0.5 * mpp;
    const step = 40;
    const minX = cam.x - halfW;
    const maxX = cam.x + halfW;
    const minZ = cam.z - halfH;
    const maxZ = cam.z + halfH;
    for (let z = Math.floor(minZ / step) * step; z <= maxZ; z += step) {
      const a = this.worldToPixel(minX, z);
      const b = this.worldToPixel(maxX, z);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (let x = Math.floor(minX / step) * step; x <= maxX; x += step) {
      const a = this.worldToPixel(x, minZ);
      const b = this.worldToPixel(x, maxZ);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  drawMilitaryGrid(ctx) {
    const step = 100;
    const cam = this.cameraWorld();
    const mpp = this.metresPerPixel();
    const halfW = this.width * 0.5 * mpp;
    const halfH = this.height * 0.5 * mpp;
    const minX = cam.x - halfW;
    const maxX = cam.x + halfW;
    const minZ = cam.z - halfH;
    const maxZ = cam.z + halfH;
    for (let x = Math.floor(minX / step) * step; x <= maxX; x += step) {
      const a = this.worldToPixel(x, minZ);
      const b = this.worldToPixel(x, maxZ);
      ctx.strokeStyle = x % 200 === 0 ? INK.gridStrong : INK.grid;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (let z = Math.floor(minZ / step) * step; z <= maxZ; z += step) {
      const a = this.worldToPixel(minX, z);
      const b = this.worldToPixel(maxX, z);
      ctx.strokeStyle = z % 200 === 0 ? INK.gridStrong : INK.grid;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  drawPad(ctx) {
    const fill = this.mode === 'local' ? TERRAIN_FEATURE.pad : INK.pad;
    this.fillWorldRect(ctx, PAD.minX, PAD.minZ, PAD.maxX - PAD.minX, PAD.maxZ - PAD.minZ, 0, fill);
  }

  drawCompound(ctx) {
    const a = this.worldToPixel(COMPOUND.minX, COMPOUND.minZ);
    const b = this.worldToPixel(COMPOUND.maxX, COMPOUND.maxZ);
    ctx.strokeStyle = this.mode === 'local' ? TERRAIN_FEATURE.compound : INK.compound;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(
      Math.min(a.x, b.x),
      Math.min(a.y, b.y),
      Math.abs(b.x - a.x),
      Math.abs(b.y - a.y),
    );
  }

  drawDriveRoad(ctx) {
    const fill = this.mode === 'local' ? TERRAIN_FEATURE.road : INK.road;
    drawFortSableApproaches(ctx, (x, z) => this.worldToPixel(x, z), this.metresPerPixel(), fill);
  }

  drawPlacements(ctx) {
    const local = this.mode === 'local';
    for (const record of this.placements) {
      const hit = record.collider ?? record;
      const sx = hit.size?.x ?? record.size?.x;
      const sz = hit.size?.z ?? record.size?.z;
      if (!Number.isFinite(sx) || !Number.isFinite(sz)) continue;
      const x = hit.position?.x ?? record.position.x;
      const z = hit.position?.z ?? record.position.z;
      const yaw = hit.rotationY ?? record.rotationY ?? 0;
      if (local) {
        this.fillWorldRect(ctx, x - sx / 2, z - sz / 2, sx, sz, yaw, featureFill(record));
        continue;
      }
      if (record.type === 'road') {
        this.fillWorldRect(ctx, x - sx / 2, z - sz / 2, sx, sz, yaw, INK.road);
        continue;
      }
      if (record.type === 'ground') {
        this.fillWorldRect(ctx, x - sx / 2, z - sz / 2, sx, sz, yaw, '#4a453c');
        continue;
      }
      this.fillWorldRect(ctx, x - sx / 2, z - sz / 2, sx, sz, yaw, INK.building);
    }
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {object} marker
   * @param {boolean} [registerHit]  Also register for hover tooltips.
   */
  drawMarker(ctx, marker, registerHit = false) {
    const color = markerColor(marker.category);
    const p = this.worldToPixel(marker.x, marker.z);
    if (p.x < -20 || p.y < -20 || p.x > this.width + 20 || p.y > this.height + 20) return;
    const s = this.mode === 'local' ? this.pinScale() : 1;
    const r = 3.2 * s;
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (marker.category === 'unknown') {
      ctx.rect(p.x - 3 * s, p.y - 3 * s, 6 * s, 6 * s);
    } else if (marker.category === 'mission') {
      ctx.moveTo(p.x, p.y - 5 * s);
      ctx.lineTo(p.x + 4 * s, p.y + 4 * s);
      ctx.lineTo(p.x - 4 * s, p.y + 4 * s);
      ctx.closePath();
    } else {
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    if (registerHit && marker.label) {
      this.iconHits.push({
        id: marker.id || `site-${marker.label}`,
        label: String(marker.label),
        icon: marker.icon || '',
        x: p.x,
        y: p.y,
        size: 14 * s,
      });
    }
  }

  drawPip(ctx, x, z, color, size, chevron, heading = 0) {
    const p = this.worldToPixel(x, z);
    ctx.save();
    ctx.translate(p.x, p.y);
    if (chevron) ctx.rotate(-heading);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.85)';
    ctx.lineWidth = 1;
    if (chevron) {
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.7, size * 0.65);
      ctx.lineTo(0, size * 0.25);
      ctx.lineTo(-size * 0.7, size * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /** District title only (Fort Sable). */
  drawRegionLabels(ctx) {
    const labels = this.regionLabels;
    if (!labels?.length) return;
    ctx.save();
    ctx.font = '700 13px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '0.12em';
    for (const label of labels) {
      const p = this.worldToPixel(label.x, label.z);
      if (p.x < -40 || p.y < -20 || p.x > this.width + 40 || p.y > this.height + 20) continue;
      const text = String(label.text).toUpperCase();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(16, 13, 11, 0.75)';
      ctx.strokeText(text, p.x, p.y);
      ctx.fillStyle = INK.label;
      ctx.fillText(text, p.x, p.y);
    }
    ctx.restore();
  }

  /**
   * Discovered building / site names on the Local map (markers already filtered).
   * @param {CanvasRenderingContext2D} ctx
   */
  drawPlaceLabels(ctx) {
    if (this.mode !== 'local' || this.zoom < PLACE_LABEL_ZOOM_MIN || !this.markers?.length) return;
    const s = this.pinScale();
    const fontPx = Math.max(9, Math.round(11 * s));
    ctx.save();
    ctx.font = `600 ${fontPx}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.letterSpacing = '0.04em';
    for (const marker of this.markers) {
      if (marker.mapSpace === 'world' || !marker.label) continue;
      const p = this.worldToPixel(marker.x, marker.z);
      if (p.x < -60 || p.y < -30 || p.x > this.width + 60 || p.y > this.height + 30) continue;
      const text = String(marker.label);
      const y = p.y + 6 * s;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(16, 13, 11, 0.8)';
      ctx.strokeText(text, p.x, y);
      ctx.fillStyle = INK.label;
      ctx.fillText(text, p.x, y);
    }
    ctx.restore();
  }

  drawHudChrome(ctx) {
    if (this.mode === 'local') {
      ctx.fillStyle = INK.player;
      ctx.font = '10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('N', this.width * 0.5, 14);
      this.drawScaleBar(ctx);
      return;
    }
    ctx.fillStyle = INK.labelMuted;
    ctx.font = '10px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('WORLD', 10, this.height - 10);
    ctx.textAlign = 'right';
    ctx.fillText('GLOBAL', this.width - 10, this.height - 10);
    this.drawScaleBar(ctx, 16);
  }

  /**
   * Map scale bar in the bottom-right of the recon frame (Local and World).
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} [lift] Extra distance above the bottom edge in pixels.
   */
  drawScaleBar(ctx, lift = 0) {
    const metres = this.scaleBarMetres();
    const mpp = Math.max(1e-6, this.scaleMetresPerPixel());
    const barW = Math.max(28, Math.min(this.width * 0.28, metres / mpp));
    const barH = 4;
    const margin = 12;
    const x1 = this.width - margin - barW;
    const x2 = this.width - margin;
    const y = this.height - margin - 14 - lift;
    const label = formatDistance(metres).text;

    ctx.save();
    ctx.fillStyle = 'rgba(16, 13, 11, 0.55)';
    ctx.fillRect(x1 - 8, y - 16, barW + 16, 28);
    ctx.strokeStyle = 'rgba(226, 177, 90, 0.95)';
    ctx.fillStyle = 'rgba(226, 177, 90, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y - barH);
    ctx.lineTo(x1, y + barH);
    ctx.moveTo(x2, y - barH);
    ctx.lineTo(x2, y + barH);
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
    ctx.font = '600 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.85)';
    ctx.strokeText(label, (x1 + x2) * 0.5, y - 6);
    ctx.fillStyle = '#f3ecdf';
    ctx.fillText(label, (x1 + x2) * 0.5, y - 6);
    ctx.restore();
  }

  fillWorldRect(ctx, minX, minZ, width, depth, yaw, fill) {
    if (!(width > 0) || !(depth > 0)) return;
    const cx = minX + width * 0.5;
    const cz = minZ + depth * 0.5;
    const p = this.worldToPixel(cx, cz);
    const mpp = this.metresPerPixel();
    const w = width / mpp;
    const h = depth / mpp;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (yaw) ctx.rotate(-yaw);
    ctx.fillStyle = fill;
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }
}
