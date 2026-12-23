import { COMPOUND, PLACEMENTS } from '../world/fortSableLayout.js';
import { PAD, regionLocalHalf } from '../world/fortSable.js';
import { drawFortSableApproaches } from './map/fortSableRoadOverlay.js';
import { districtMapLabels } from '../world/districts.js';
import { formatDistance } from '../systems/UnitSystem.js';
import { featureFill, fillTerrainGround, TERRAIN_FEATURE } from './map/mapTerrainInk.js';
import { MAP_ICON_PLAYER } from '../systems/map/WorldMapCatalog.js';

const SIZES = {
  small: 140,
  medium: 240,
  large: 320,
  /** Full Game UI map panel (not part of HUD size cycle). */
  panel: 560,
};

const SIZE_ORDER = ['small', 'medium', 'large'];
const ZOOM_MIN = 0.4;
/** Max HUD zoom — Local Field Kit default matches this world coverage. */
const ZOOM_MAX = 4;
const ZOOM_STEP = 0.2;
/** Must match MAP_RENDER_CONFIG.halfExtent / regionLocalHalf(REGION). */
const BASE_RADIUS_M = regionLocalHalf();
const ZOOM_LERP = 0.18;
const HEADING_LERP = 0.14;
const SKIP_TYPES = new Set(['prop', 'fence']);
const SCALE_STEPS = [10, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];
const BEZEL = 0.12;

const COLORS = {
  player: '#e2b15a',
  friendly: '#2a6b52',
  hostile: '#d45c4a',
  rim: 'rgba(214, 186, 146, 0.55)',
  bezel: 'rgba(16, 13, 11, 0.92)',
  tick: 'rgba(243, 236, 223, 0.75)',
  tickCardinal: '#e2b15a',
  label: '#f3ecdf',
  labelSoft: '#c4a574',
  needleNorth: '#e2b15a',
  needleSouth: '#e8e2d6',
  compassFace: '#6e6a64',
};

function clampZoom(value) {
  if (!Number.isFinite(value)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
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

/**
 * Place a HUD capture so the circle keeps the display zoom when the capture is wider
 * than the view, and so the image follows the player between captures.
 * @param {{
 *   cx: number,
 *   cy: number,
 *   inner: number,
 *   displayHalf: number,
 *   captureHalf: number,
 *   captureX: number,
 *   captureZ: number,
 *   focusX: number,
 *   focusZ: number,
 * }} opts
 */
export function hudCapturePlacement(opts) {
  const displayHalf = opts.displayHalf > 0 ? opts.displayHalf : 1;
  const captureHalf = opts.captureHalf > 0 ? opts.captureHalf : displayHalf;
  const pixelsPerMetre = opts.inner / displayHalf;
  const radius = opts.inner * (captureHalf / displayHalf);
  return {
    dx: opts.cx - radius + (opts.captureX - opts.focusX) * pixelsPerMetre,
    dy: opts.cy - radius - (opts.captureZ - opts.focusZ) * pixelsPerMetre,
    size: radius * 2,
  };
}

function lerpAngle(from, to, t) {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

/** @type {{ x: number, z: number, id?: string, kind?: string }[]} */
let detectedHostiles = [];

/** Replace the current hostile contacts shown on the HUD minimap. */
export function setDetectedHostiles(list) {
  detectedHostiles = Array.isArray(list) ? list : [];
  return detectedHostiles;
}

/** Hostile contacts for the HUD minimap (red spots). */
export function getDetectedHostiles() {
  return detectedHostiles;
}

export class TerrainMap {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ scaleEl?: HTMLElement | null, root?: HTMLElement | null }} [opts]
   */
  constructor(canvas, opts = {}) {
    if (!canvas) throw new Error('Terrain map canvas is missing.');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scaleEl = opts.scaleEl ?? null;
    this.root = opts.root ?? canvas.parentElement;
    this.sizeMode = 'small';
    this.zoom = 1;
    this.displayZoom = 1;
    this.focusX = 0;
    this.focusY = 0;
    this.focusZ = 0;
    this.heading = 0;
    this.displayHeading = 0;
    this.truckX = null;
    this.truckZ = null;
    this.showTruck = false;
    /** @type {{ x: number, y?: number, z: number, id?: string, kind?: string }[]} */
    this.hostiles = [];
    /** @type {HTMLCanvasElement | null} */
    this.worldMapSource = null;
    /** @type {(() => { centerX: number, centerZ: number, halfExtent: number } | null) | null} */
    this.worldMapView = null;
    /** When true, skip the live world capture and draw a gray compass face. */
    this.compassOnly = false;
    /** @type {Map<string, HTMLImageElement>} */
    this.iconImages = new Map();
    /** Local minimap region titles (districts.js mapLabel). */
    this.regionLabels = districtMapLabels();
    this.applySizeCss();
    this.syncCanvasBuffer();
  }

  /**
   * @param {boolean} on
   */
  setCompassOnly(on) {
    this.compassOnly = !!on;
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
   * @param {HTMLCanvasElement | null} canvas
   * @param {(() => { centerX: number, centerZ: number, halfExtent: number } | null) | null} [getView]
   *   Returns the world area of the capture. The HUD map is captured less often than it is
   *   drawn, so the capture is drawn with an offset that follows the focus point.
   */
  setWorldMapSource(canvas, getView = null) {
    this.worldMapSource = canvas || null;
    this.worldMapView = typeof getView === 'function' ? getView : null;
  }

  get diameter() {
    return SIZES[this.sizeMode] ?? SIZES.small;
  }

  get mapRadius() {
    return this.diameter * 0.5 * (1 - BEZEL);
  }

  get metresPerPixel() {
    const radiusPx = this.mapRadius;
    if (radiusPx <= 0) return 1;
    return BASE_RADIUS_M / (this.displayZoom * radiusPx);
  }

  setSizeMode(mode) {
    const next = mode === 'panel' || SIZE_ORDER.includes(mode) ? mode : 'small';
    this.sizeMode = next;
    this.applySizeCss();
    this.syncCanvasBuffer();
    this.draw();
    return this.sizeMode;
  }

  cycleSizeMode() {
    const index = SIZE_ORDER.indexOf(this.sizeMode);
    const next = SIZE_ORDER[(index + 1) % SIZE_ORDER.length];
    return this.setSizeMode(next);
  }

  setZoom(zoom) {
    this.zoom = clampZoom(zoom);
    return this.zoom;
  }

  adjustZoom(delta) {
    return this.setZoom(this.zoom + delta * ZOOM_STEP);
  }

  applySizeCss() {
    const value = `${this.diameter}px`;
    this.root?.style.setProperty('--nav-map-size', value);
    this.canvas.style.setProperty('--nav-map-size', value);
    // Date / clock / location sit left of the compass and need the same width.
    document.documentElement.style.setProperty('--nav-map-size', value);
  }

  syncCanvasBuffer() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = this.diameter;
    const pixels = Math.max(1, Math.round(size * dpr));
    if (this.canvas.width !== pixels || this.canvas.height !== pixels) {
      this.canvas.width = pixels;
      this.canvas.height = pixels;
    }
    this.dpr = dpr;
  }

  /**
   * @param {{
   *   focusX: number,
   *   focusY?: number,
   *   focusZ: number,
   *   heading?: number,
   *   truckX?: number | null,
   *   truckZ?: number | null,
   *   showTruck?: boolean,
   *   hostiles?: { x: number, y?: number, z: number, id?: string, kind?: string }[],
   * }} state
   */
  update(state) {
    this.focusX = state.focusX ?? 0;
    this.focusY = Number.isFinite(state.focusY) ? state.focusY : 0;
    this.focusZ = state.focusZ ?? 0;
    this.heading = state.heading ?? 0;
    this.truckX = state.truckX ?? null;
    this.truckZ = state.truckZ ?? null;
    this.showTruck = !!state.showTruck;
    this.hostiles = Array.isArray(state.hostiles) ? state.hostiles : getDetectedHostiles();
    this.displayZoom += (this.zoom - this.displayZoom) * ZOOM_LERP;
    if (Math.abs(this.zoom - this.displayZoom) < 0.001) this.displayZoom = this.zoom;
    this.displayHeading = lerpAngle(this.displayHeading, this.heading, HEADING_LERP);
    let headingError = this.heading - this.displayHeading;
    while (headingError > Math.PI) headingError -= Math.PI * 2;
    while (headingError < -Math.PI) headingError += Math.PI * 2;
    if (Math.abs(headingError) < 0.001) this.displayHeading = this.heading;
    this.syncCanvasBuffer();
    this.draw();
    this.updateScaleReadout();
  }

  updateScaleReadout() {
    if (!this.scaleEl) return;
    if (this.compassOnly) {
      this.scaleEl.textContent = '';
      return;
    }
    const metres = cleanScale(this.metresPerPixel * this.diameter * 0.35);
    this.scaleEl.textContent = formatDistance(metres).text;
  }

  worldToPixel(x, z) {
    const mpp = this.metresPerPixel;
    const cx = this.diameter * 0.5;
    const cy = this.diameter * 0.5;
    return {
      x: cx + (x - this.focusX) / mpp,
      y: cy - (z - this.focusZ) / mpp,
    };
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const size = this.diameter;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const outer = size * 0.5 - 0.5;
    const inner = this.mapRadius;
    const swing = -this.displayHeading;
    const dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.bezel;
    ctx.fill();

    // Heading-up: map, markers, and rose share one swing so the lubber matches map-forward.
    // (A north-up map under a rotating rose made “up” on the disc disagree with N/S labels.)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, inner, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate(swing);
    ctx.translate(-cx, -cy);

    if (this.compassOnly) {
      ctx.beginPath();
      ctx.arc(cx, cy, inner, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.compassFace;
      ctx.fill();
      this.drawCompassNeedle(ctx, cx, cy, inner);
    } else if (this.worldMapSource && this.worldMapSource.width > 0) {
      const src = this.worldMapSource;
      const view = this.worldMapView?.();
      const displayHalf = BASE_RADIUS_M / Math.max(this.displayZoom, 1e-3);
      const placed = hudCapturePlacement({
        cx,
        cy,
        inner,
        displayHalf,
        captureHalf: view?.halfExtent > 0 ? view.halfExtent : displayHalf,
        captureX: view?.centerX ?? this.focusX,
        captureZ: view?.centerZ ?? this.focusZ,
        focusX: this.focusX,
        focusZ: this.focusZ,
      });
      ctx.drawImage(src, 0, 0, src.width, src.height, placed.dx, placed.dy, placed.size, placed.size);
    } else {
      fillTerrainGround(ctx, {
        width: size,
        height: size,
        metresPerPixel: this.metresPerPixel,
        worldToPixel: (x, z) => this.worldToPixel(x, z),
        camX: this.focusX,
        camZ: this.focusZ,
        stepMetres: Math.max(5, this.metresPerPixel * 4),
      });
      this.drawPad(ctx);
      this.drawCompound(ctx);
      this.drawDriveRoad(ctx);
      this.drawPlacements(ctx);
    }
    if (!this.compassOnly) {
      this.drawRegionLabels(ctx);
      // Height order: contacts below the player pin draw first (under the pin).
      this.drawHostileMarkers(ctx, 'below');
    }

    ctx.restore();

    // Player pin is screen-upright at the centre; altitude decides whether dots sit under or over it.
    if (!this.compassOnly) this.drawHudUnitIcons(ctx, cx, cy);

    if (!this.compassOnly) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, inner, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(cx, cy);
      ctx.rotate(swing);
      ctx.translate(-cx, -cy);
      this.drawHostileMarkers(ctx, 'above');
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(swing);
    ctx.translate(-cx, -cy);
    this.drawCompassCard(ctx, cx, cy, outer, inner);
    ctx.restore();

    this.drawFixedRim(ctx, cx, cy, outer, inner);
    this.drawLubber(ctx, cx, cy, outer, inner);
  }

  /**
   * Draw hostile red dots sorted by height relative to the player focus.
   * @param {CanvasRenderingContext2D} ctx
   * @param {'below' | 'above' | 'all'} band
   */
  drawHostileMarkers(ctx, band = 'all') {
    const focusY = this.focusY;
    const sorted = this.hostiles
      .filter((hostile) => Number.isFinite(hostile?.x) && Number.isFinite(hostile?.z))
      .slice()
      .sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
    for (const hostile of sorted) {
      const y = Number.isFinite(hostile.y) ? hostile.y : focusY;
      if (band === 'below' && y >= focusY) continue;
      if (band === 'above' && y < focusY) continue;
      this.drawMarker(ctx, hostile.x, hostile.z, 0, COLORS.hostile, 10, false);
    }
  }

  /**
   * Full N/S needle on the compass face (rotates with the rose).
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} cx
   * @param {number} cy
   * @param {number} inner
   */
  drawCompassNeedle(ctx, cx, cy, inner) {
    const halfW = Math.max(4, inner * 0.08);
    const north = inner * 0.78;
    const south = inner * 0.62;
    const hub = Math.max(2.5, inner * 0.06);

    ctx.beginPath();
    ctx.moveTo(cx, cy - north);
    ctx.lineTo(cx + halfW, cy);
    ctx.lineTo(cx, cy + hub);
    ctx.lineTo(cx - halfW, cy);
    ctx.closePath();
    ctx.fillStyle = COLORS.needleNorth;
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy + south);
    ctx.lineTo(cx + halfW, cy);
    ctx.lineTo(cx, cy - hub);
    ctx.lineTo(cx - halfW, cy);
    ctx.closePath();
    ctx.fillStyle = COLORS.needleSouth;
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, hub * 0.85, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.bezel;
    ctx.fill();
    ctx.strokeStyle = COLORS.rim;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  /**
   * Same truck / player icons as the Local Map.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} cx
   * @param {number} cy
   */
  drawHudUnitIcons(ctx, cx, cy) {
    // Player icon only while on foot; in the truck the 3D vehicle is enough.
    if (!this.showTruck) return;
    const size = Math.max(12, Math.round(this.diameter * 0.1));
    this.drawUnitIcon(ctx, cx, cy, MAP_ICON_PLAYER, size);
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} x
   * @param {number} y
   * @param {string} url
   * @param {number} size
   */
  drawUnitIcon(ctx, x, y, url, size) {
    const icon = this.iconImage(url);
    ctx.save();
    ctx.translate(x, y);
    // No filled plate — keep PNG alpha clear.
    if (icon) {
      ctx.drawImage(icon, -size * 0.5, -size * 0.5, size, size);
    }
    ctx.restore();
  }

  drawCompassCard(ctx, cx, cy, outer, inner) {
    const tickOuter = outer - 2;
    for (let step = 0; step < 72; step += 1) {
      const bearing = (step * 5 * Math.PI) / 180;
      const cardinal = step % 18 === 0;
      const major = step % 6 === 0;
      const tickInner = cardinal ? inner + 2 : major ? inner + (outer - inner) * 0.35 : inner + (outer - inner) * 0.55;
      const sin = Math.sin(bearing);
      const cos = Math.cos(bearing);
      ctx.beginPath();
      ctx.moveTo(cx + sin * tickInner, cy - cos * tickInner);
      ctx.lineTo(cx + sin * tickOuter, cy - cos * tickOuter);
      ctx.strokeStyle = cardinal ? COLORS.tickCardinal : COLORS.tick;
      ctx.lineWidth = cardinal ? 2.2 : major ? 1.4 : 1;
      ctx.stroke();
    }

    const labelR = (inner + outer) * 0.5;
    const fontPx = Math.max(9, Math.round(this.diameter * 0.065));
    const softPx = Math.max(7, Math.round(this.diameter * 0.045));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const cardinals = [
      { text: 'N', angle: 0, color: COLORS.tickCardinal, size: fontPx + 2 },
      { text: 'E', angle: Math.PI / 2, color: COLORS.label, size: fontPx },
      { text: 'S', angle: Math.PI, color: COLORS.label, size: fontPx },
      { text: 'W', angle: -Math.PI / 2, color: COLORS.label, size: fontPx },
    ];
    for (const mark of cardinals) {
      ctx.fillStyle = mark.color;
      ctx.font = `600 ${mark.size}px "Segoe UI", sans-serif`;
      ctx.fillText(
        mark.text,
        cx + Math.sin(mark.angle) * labelR,
        cy - Math.cos(mark.angle) * labelR,
      );
    }

    const ordinals = [
      { text: 'NE', angle: Math.PI / 4 },
      { text: 'SE', angle: (3 * Math.PI) / 4 },
      { text: 'SW', angle: (5 * Math.PI) / 4 },
      { text: 'NW', angle: (7 * Math.PI) / 4 },
    ];
    ctx.fillStyle = COLORS.labelSoft;
    ctx.font = `500 ${softPx}px "Segoe UI", sans-serif`;
    for (const mark of ordinals) {
      ctx.fillText(
        mark.text,
        cx + Math.sin(mark.angle) * labelR,
        cy - Math.cos(mark.angle) * labelR,
      );
    }
  }

  drawFixedRim(ctx, cx, cy, outer, inner) {
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.strokeStyle = COLORS.rim;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, inner, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(243, 236, 223, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  drawCenterPip(ctx, cx, cy) {
    const size = Math.max(3.5, this.diameter * 0.022);
    ctx.beginPath();
    ctx.arc(cx, cy, size, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.player;
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** Fixed forward mark at the top; the rose swings under it. */
  drawLubber(ctx, cx, cy, outer, inner) {
    const mid = (inner + outer) * 0.5;
    const span = Math.max(5, (outer - inner) * 0.9);
    const half = Math.max(3.5, this.diameter * 0.025);
    ctx.beginPath();
    ctx.moveTo(cx, cy - (mid + span * 0.5));
    ctx.lineTo(cx + half, cy - (mid - span * 0.2));
    ctx.lineTo(cx, cy - (mid - span * 0.4));
    ctx.lineTo(cx - half, cy - (mid - span * 0.2));
    ctx.closePath();
    ctx.fillStyle = COLORS.needleNorth;
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 13, 11, 0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  drawPad(ctx) {
    this.fillWorldRect(
      ctx,
      PAD.minX,
      PAD.minZ,
      PAD.maxX - PAD.minX,
      PAD.maxZ - PAD.minZ,
      0,
      TERRAIN_FEATURE.pad,
    );
  }

  drawCompound(ctx) {
    const a = this.worldToPixel(COMPOUND.minX, COMPOUND.minZ);
    const b = this.worldToPixel(COMPOUND.maxX, COMPOUND.maxZ);
    ctx.strokeStyle = TERRAIN_FEATURE.compound;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      Math.min(a.x, b.x),
      Math.min(a.y, b.y),
      Math.abs(b.x - a.x),
      Math.abs(b.y - a.y),
    );
  }

  drawDriveRoad(ctx) {
    drawFortSableApproaches(ctx, (x, z) => this.worldToPixel(x, z), this.metresPerPixel, TERRAIN_FEATURE.road);
  }

  drawPlacements(ctx) {
    for (const record of PLACEMENTS) {
      if (!record || SKIP_TYPES.has(record.type)) continue;
      const hit = record.collider ?? record;
      const sx = hit.size?.x ?? record.size?.x;
      const sz = hit.size?.z ?? record.size?.z;
      if (!Number.isFinite(sx) || !Number.isFinite(sz)) continue;
      const x = hit.position?.x ?? record.position.x;
      const z = hit.position?.z ?? record.position.z;
      const yaw = hit.rotationY ?? record.rotationY ?? 0;
      this.fillWorldRect(ctx, x - sx / 2, z - sz / 2, sx, sz, yaw, featureFill(record));
    }
  }

  /** District title only (Fort Sable, Sable Training Area). Sub-areas never appear on the HUD map. */
  drawRegionLabels(ctx) {
    const labels = this.regionLabels;
    if (!labels?.length) return;
    const size = this.diameter;
    ctx.save();
    ctx.font = '700 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const label of labels) {
      const p = this.worldToPixel(label.x, label.z);
      if (p.x < -30 || p.y < -20 || p.x > size + 30 || p.y > size + 20) continue;
      const text = String(label.text).toUpperCase();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(16, 13, 11, 0.75)';
      ctx.strokeText(text, p.x, p.y);
      ctx.fillStyle = COLORS.label;
      ctx.fillText(text, p.x, p.y);
    }
    ctx.restore();
  }

  drawMarker(ctx, x, z, heading, color, size, chevron) {
    const p = this.worldToPixel(x, z);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-heading);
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

  fillWorldRect(ctx, minX, minZ, width, depth, yaw, fill) {
    if (!(width > 0) || !(depth > 0)) return;
    const cx = minX + width * 0.5;
    const cz = minZ + depth * 0.5;
    const p = this.worldToPixel(cx, cz);
    const mpp = this.metresPerPixel;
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

export const NAV_SIZE_ORDER = SIZE_ORDER;
export const NAV_ZOOM_MAX = ZOOM_MAX;
export const DEFAULT_NAV_HUD = { size: 'small', zoom: 1 };
