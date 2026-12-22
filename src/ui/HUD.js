import * as THREE from 'three';
import { DEFAULT_NAV_HUD, NAV_SIZE_ORDER, TerrainMap } from './TerrainMap.js';
import {
  formatFuel,
  formatOdometer,
  getUnitSystem,
  mpsToDisplaySpeed,
  mpsToMph,
  speedUnitLabel,
} from '../systems/UnitSystem.js';
import { formatBindingLabel } from '../input/KeyBindings.js';
import { codeFor } from '../input/KeyBindingsRuntime.js';
import { padCodeFor } from '../input/PadBindingsRuntime.js';

const NOTICE_TIME = 3000;
const NAV_STORAGE_KEY = 'damnation-nav-hud-v2';
const DASH_SIZE_STORAGE_KEY = 'damnation-dash-size-v1';
/** Dashboard sizes: full size, or 60 percent. */
const DASH_SIZES = ['full', 'small'];
const GEAR_ORDER = ['P', 'R', 'N', 'D'];
const GEAR_LABELS = { P: 'Park', R: 'Reverse', N: 'Neutral', D: 'Drive' };

function readStoredDashSize() {
  try {
    const raw = localStorage.getItem(DASH_SIZE_STORAGE_KEY);
    return DASH_SIZES.includes(raw) ? raw : 'full';
  } catch {
    return 'full';
  }
}

function writeStoredDashSize(size) {
  try {
    localStorage.setItem(DASH_SIZE_STORAGE_KEY, size);
  } catch {
    /* ignore quota / private mode */
  }
}
/** Dial full-scale: 100 mph == 160 km/h. */
const DIAL_MAX_MPH = 100;
const DIAL_MAX_KMH = 160;
const DIAL_START_DEG = -120;
const DIAL_SWEEP_DEG = 240;
const TACHO_MAX_RPM = 6000;
const TACHO_REDLINE_RPM = 4500;

/**
 * Gearbox lamp from the truck's authoritative selector (P / R / N / D).
 * @param {{ gear?: string }} truck
 * @returns {'P' | 'R' | 'N' | 'D'}
 */
function resolveGear(truck) {
  const gear = truck?.gear;
  if (gear === 'P' || gear === 'R' || gear === 'N' || gear === 'D') return gear;
  return 'N';
}

function bindDashRocker(button, onChange) {
  button?.addEventListener('click', (event) => {
    const state = event.detail ? event.target.closest('[data-switch-state]')?.dataset.switchState : undefined;
    if (event.detail) button.blur();
    onChange(state === undefined ? undefined : state === 'on');
  });
}

const TARGET_PAD_SYMBOLS = {
  PadCross: '✕',
  PadCircle: '○',
  PadSquare: '□',
  PadTriangle: '△',
};

function targetPadSymbol() {
  const code = padCodeFor('padJump');
  if (!code) return '—';
  return TARGET_PAD_SYMBOLS[code] || code.replace(/^Pad/, '').toUpperCase();
}

function setRockerState(button, on) {
  const checked = String(!!on);
  if (button && button.getAttribute('aria-checked') !== checked) {
    button.setAttribute('aria-checked', checked);
  }
}

function headingOf(quaternion) {
  const x = quaternion.x;
  const y = quaternion.y;
  const z = quaternion.z;
  const w = quaternion.w;
  const fx = 2 * (w * y + z * x);
  const fz = 1 - 2 * (x * x + y * y);
  return Math.atan2(fx, fz);
}

function readStoredNavHud() {
  try {
    const raw = localStorage.getItem(NAV_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeStoredNavHud(prefs) {
  try {
    localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore quota / private mode */
  }
}

export class HUD {
  constructor() {
    this.root = document.querySelector('#hud');
    this.dashboard = document.querySelector('#dashboard');
    this.dashGauges = document.querySelector('#dash-gauges');
    this.engineSwitch = document.querySelector('#dash-engine');
    this.lightsSwitch = document.querySelector('#dash-lights');
    this.onEngineChange = null;
    this.onLightsChange = null;
    this.onGearChange = null;
    this.onTruckAction = null;
    this.cruiseSwitch = document.querySelector('#dash-cruise');
    this.targetSwitch = document.querySelector('#dash-target');
    /** Active input device, used for the Target control identifier. */
    this.inputDevice = 'keyboard';
    this.uprightButton = document.querySelector('#dash-upright');
    this.truckActions = [...document.querySelectorAll('#dash-control-bank [data-dash-action]')].map((button) => ({
      button,
      action: button.dataset.dashAction,
      keyLabel: button.closest('.dash-switch')?.querySelector('.dash-key-hint'),
    }));
    this.speed = document.querySelector('#speed');
    this.speedUnit = document.querySelector('#speedo-digital-unit');
    this.cruiseIndicator = document.querySelector('#speedo-cruise-indicator');
    this.speedoNeedle = document.querySelector('#speedo-needle');
    this.odometer = document.querySelector('#odometer');
    this.gearSelector = document.querySelector('#gear-selector');
    this.gearLever = document.querySelector('#gear-lever');
    this.gearLamps = [...document.querySelectorAll('#gear-selector .gear-lamp')];
    this.gearDragging = false;
    this.gearPointerId = null;
    this.gearPreview = 'P';
    this.rpmEl = document.querySelector('#rpm');
    this.tachoNeedle = document.querySelector('#tacho-needle');
    this.oilWarn = document.querySelector('#oil-warn');
    this.fuelSegments = document.querySelector('#fuel-segments');
    this.fuelSegEls = [...document.querySelectorAll('#fuel-segments .fuel-seg')];
    this.fuelPump = document.querySelector('#fuel-pump');
    this.fuelReadout = document.querySelector('#fuel-readout');
    this.fuelGauge = document.querySelector('#fuel-gauge');
    this.district = document.querySelector('#district');
    this.dateEl = document.querySelector('#hud-date');
    this.clock = document.querySelector('#clock');
    /** @type {string} */
    this.districtShown = '';
    this.districtBooted = false;
    this.warning = document.querySelector('#hud-warning');
    this.notice = document.querySelector('#hud-notice');
    this.noticeUntil = 0;
    this.noticeStarted = 0;
    this.noticePoint = new THREE.Vector3();
    this.noticeWorld = null;
    this.navHud = document.querySelector('#nav-hud');
    this.compassMap = document.querySelector('#compass-map');
    this.navControls = document.querySelector('#nav-controls');
    this.navScale = document.querySelector('#nav-scale');
    this.navSizeButtons = [...document.querySelectorAll('#nav-size [data-nav-size]')];
    this.dashSizeSwitch = document.querySelector('#dash-size');
    /** @type {'full' | 'small'} */
    this.dashSize = 'full';
    /** True while the player is seated in the truck (set by Game each frame). */
    this.seated = false;
    this.heading = document.querySelector('#compass-heading');
    this.coords = document.querySelector('#compass-coords');
    this.target = document.querySelector('#target-hud');
    this.targetReticle = document.querySelector('#target-reticle');
    this.targetPoint = new THREE.Vector3();
    this.targetScreen = { x: 0, y: 0, ready: false };
    this.targetActive = false;
    this.displayMode = 'exterior';
    this.viewToggle = document.querySelector('#view-toggle');
    this.viewExterior = document.querySelector('#view-exterior');
    this.viewCockpit = document.querySelector('#view-cockpit');
    this.weaponHud = document.querySelector('#weapon-hud');
    this.weaponName = document.querySelector('#weapon-hud-name');
    this.weaponAmmo = document.querySelector('#weapon-hud-ammo');
    this.onDisplayMode = null;
    this.onNavPrefsChange = null;
    /** Live world capture inside the HUD compass (Video → HUD world map). */
    this.hudWorldMap = false;
    if (
      !this.root
      || !this.speed
      || !this.speedUnit
      || !this.speedoNeedle
      || !this.odometer
      || !this.gearSelector
      || !this.gearLever
      || this.gearLamps.length < 4
      || !this.rpmEl
      || !this.tachoNeedle
      || !this.oilWarn
      || !this.fuelSegments
      || this.fuelSegEls.length < 10
      || !this.fuelPump
      || !this.fuelReadout
      || !this.district
      || !this.dateEl
      || !this.clock
      || !this.warning
      || !this.notice
      || !this.navHud
      || !this.heading
      || !this.coords
      || !this.target
      || !this.targetReticle
      || !this.weaponHud
      || !this.weaponName
      || !this.weaponAmmo
      || !this.compassMap
      || !this.navControls
    ) {
      throw new Error('Vehicle HUD is missing from the page.');
    }
    this.buildSpeedoFace();
    this.buildTachoFace();
    this.terrainMap = new TerrainMap(this.compassMap, {
      scaleEl: this.navScale,
      root: this.navHud,
    });
    // Default matches VideoSettings.hudWorldMap (on); Game applies the saved preference next.
    this.hudWorldMap = true;
    this.terrainMap.setCompassOnly(false);
    /** @type {import('../systems/map/render/MapRenderingSystem.js').MapRenderingSystem | null} */
    this.mapRendering = null;
    this.viewExterior?.addEventListener('click', () => this.onDisplayMode?.('exterior'));
    this.viewCockpit?.addEventListener('click', () => this.onDisplayMode?.('cockpit'));
    for (const button of this.navSizeButtons) {
      button.addEventListener('click', () => this.setNavSize(button.dataset.navSize));
    }
    this.dashSizeSwitch?.addEventListener('click', (event) => {
      if (event.detail) this.dashSizeSwitch.blur();
      this.setDashSize(this.dashSize === 'full' ? 'small' : 'full');
    });
    const rockerHandlers = {
      engine: (on) => this.onEngineChange?.(on),
      headlights: (on) => this.onLightsChange?.(on),
      cruise: (on) => this.onTruckAction?.('cruise', on),
      hudTarget: (on) => this.onTruckAction?.('hudTarget', on),
    };
    for (const { button, action } of this.truckActions) {
      if (rockerHandlers[action]) {
        bindDashRocker(button, rockerHandlers[action]);
        continue;
      }
      button.addEventListener('click', (event) => {
        if (event.detail) button.blur();
        this.onTruckAction?.(action);
      });
    }
    // Labels sit outside the rocker, so a click on the name still reaches the control.
    for (const sw of document.querySelectorAll('#dash-control-bank .dash-switch')) {
      sw.addEventListener('click', (event) => {
        const button = sw.querySelector('button');
        if (!button || event.target === button || button.contains(event.target)) return;
        button.click();
      });
    }
    this.bindGearLever();
    this.paintGear('P');
    this.setDashSize(readStoredDashSize(), { persist: false });
    document.querySelector('#nav-zoom-in')?.addEventListener('click', () => this.adjustNavZoom(1));
    document.querySelector('#nav-zoom-out')?.addEventListener('click', () => this.adjustNavZoom(-1));
    this.setDisplayMode('exterior');
    // Always open at the smallest map size; keep stored zoom if valid.
    const stored = readStoredNavHud() || {};
    this.applyNavPrefs({
      size: DEFAULT_NAV_HUD.size,
      zoom: typeof stored.zoom === 'number' && Number.isFinite(stored.zoom)
        ? stored.zoom
        : DEFAULT_NAV_HUD.zoom,
    }, { emit: true });
  }

  /**
   * @param {SVGGElement} parent
   * @param {number} t
   * @param {number} innerR
   * @param {number} outerR
   */
  placeDialTick(parent, t, innerR, outerR) {
    const ang = ((DIAL_START_DEG + t * DIAL_SWEEP_DEG) * Math.PI) / 180;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', String(100 + cos * innerR));
    line.setAttribute('y1', String(100 + sin * innerR));
    line.setAttribute('x2', String(100 + cos * outerR));
    line.setAttribute('y2', String(100 + sin * outerR));
    parent.append(line);
    return line;
  }

  /**
   * @param {SVGGElement} parent
   * @param {number} t
   * @param {string | number} value
   * @param {number} radius
   */
  placeDialLabel(parent, t, value, radius) {
    const ang = ((DIAL_START_DEG + t * DIAL_SWEEP_DEG) * Math.PI) / 180;
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', String(100 + Math.cos(ang) * radius));
    text.setAttribute('y', String(100 + Math.sin(ang) * radius + 3));
    text.textContent = String(value);
    parent.append(text);
    return text;
  }

  buildSpeedoFace() {
    const ticksKmh = document.querySelector('#speedo-ticks-kmh');
    const ticksMph = document.querySelector('#speedo-ticks-mph');
    const labelsKmh = document.querySelector('#speedo-labels-kmh');
    const labelsMph = document.querySelector('#speedo-labels-mph');
    if (!ticksKmh || !ticksMph || !labelsKmh || !labelsMph) return;

    for (let kmh = 0; kmh <= DIAL_MAX_KMH; kmh += 10) {
      const t = kmh / DIAL_MAX_KMH;
      const major = kmh % 20 === 0;
      this.placeDialTick(ticksKmh, t, major ? 78 : 82, 88);
      if (major) this.placeDialLabel(labelsKmh, t, kmh, 70);
    }
    for (let mph = 0; mph <= DIAL_MAX_MPH; mph += 5) {
      const t = mph / DIAL_MAX_MPH;
      const major = mph % 10 === 0;
      this.placeDialTick(ticksMph, t, major ? 58 : 61, 66);
      if (major) this.placeDialLabel(labelsMph, t, mph, 50);
    }
  }

  buildTachoFace() {
    const ticks = document.querySelector('#tacho-ticks');
    const labels = document.querySelector('#tacho-labels');
    if (!ticks || !labels) return;
    const maxK = TACHO_MAX_RPM / 1000;
    for (let k = 0; k <= maxK; k += 0.5) {
      const t = k / maxK;
      const major = k === Math.floor(k);
      const tick = this.placeDialTick(ticks, t, major ? 72 : 78, 86);
      if (k * 1000 >= TACHO_REDLINE_RPM) {
        tick.setAttribute('stroke', '#ff3b30');
        tick.setAttribute('stroke-width', '2.4');
      }
      if (major) {
        const label = this.placeDialLabel(labels, t, k, 60);
        if (k * 1000 >= TACHO_REDLINE_RPM) label.setAttribute('fill', '#ff3b30');
      }
    }
    this.placeTachoRedline(document.querySelector('#tacho-redline'));
  }

  /**
   * Redline band that starts at 4500 rpm and runs to the end of the tachometer scale.
   * @param {SVGGElement | null} parent
   */
  placeTachoRedline(parent) {
    if (!parent || !(TACHO_MAX_RPM > 0)) return;
    const startT = Math.min(1, Math.max(0, TACHO_REDLINE_RPM / TACHO_MAX_RPM));
    // When the scale ends at the redline, keep a short band that still begins at 4500 rpm.
    const endT = startT >= 1 ? Math.min(1.06, startT + 14 / DIAL_SWEEP_DEG) : 1;
    const start = this.dialPoint(startT, 80);
    const end = this.dialPoint(endT, 80);
    const sweep = Math.max(0, (endT - startT) * DIAL_SWEEP_DEG);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M ${start.x} ${start.y} A 80 80 0 ${sweep > 180 ? 1 : 0} 1 ${end.x} ${end.y}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', '#ff3b30');
    path.setAttribute('stroke-width', '5');
    path.setAttribute('stroke-linecap', 'round');
    parent.append(path);
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    const labelAt = this.dialPoint(startT, 58);
    label.setAttribute('x', String(labelAt.x));
    label.setAttribute('y', String(labelAt.y + 3));
    label.setAttribute('fill', '#ff3b30');
    label.setAttribute('font-size', '9');
    label.textContent = '4.5';
    parent.append(label);
  }

  /**
   * @param {number} t
   * @param {number} radius
   */
  dialPoint(t, radius) {
    const ang = ((DIAL_START_DEG + t * DIAL_SWEEP_DEG) * Math.PI) / 180;
    return {
      x: 100 + Math.cos(ang) * radius,
      y: 100 + Math.sin(ang) * radius,
    };
  }

  /**
   * @param {import('../systems/map/render/MapRenderingSystem.js').MapRenderingSystem | null} system
   */
  setMapRendering(system) {
    this.mapRendering = system || null;
    this.syncHudWorldMapSource();
  }

  /**
   * Live overhead capture in the HUD compass. Local Field Kit map is separate.
   * @param {boolean} on
   */
  setHudWorldMap(on) {
    this.hudWorldMap = !!on;
    this.terrainMap.setCompassOnly(!this.hudWorldMap);
    this.syncHudWorldMapSource();
    this.terrainMap.updateScaleReadout();
  }

  syncHudWorldMapSource() {
    if (this.hudWorldMap && this.mapRendering) {
      this.terrainMap.setWorldMapSource(
        this.mapRendering.getMapCanvas(),
        () => this.mapRendering?.getCapturedView() ?? null,
      );
    } else {
      this.terrainMap.setWorldMapSource(null);
    }
  }

  /** @returns {boolean} */
  wantsHudWorldMap() {
    return !!this.hudWorldMap;
  }

  /** Refresh unit-dependent readouts after setUnitSystem. */
  refreshUnits() {
    this.terrainMap?.updateScaleReadout();
    void getUnitSystem();
  }

  /**
   * @param {number} odometerMiles
   */
  paintOdometer(odometerMiles) {
    const odo = formatOdometer(odometerMiles);
    this.odometer.textContent = odo.digits;
    this.odometer.setAttribute('aria-label', odo.label);
    this.odometer.dataset.unit = odo.unit;
  }

  bindGearLever() {
    const lever = this.gearLever;
    lever.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      event.stopPropagation();
      this.gearDragging = true;
      this.gearPointerId = event.pointerId;
      try { lever.setPointerCapture(event.pointerId); } catch { /* Cockpit capture stays on the canvas. */ }
      this.previewGear(this.gearFromClientY(event.clientY));
    });
    const follow = (event) => {
      if (!this.gearDragging || event.pointerId !== this.gearPointerId) return;
      event.preventDefault();
      this.previewGear(this.gearFromClientY(event.clientY));
    };
    const finish = (event) => {
      if (!this.gearDragging || event.pointerId !== this.gearPointerId) return;
      this.gearDragging = false;
      this.gearPointerId = null;
      if (event.type === 'pointerup') this.onGearChange?.(this.gearPreview);
      else this.paintGear(this.gearPreview);
    };
    lever.addEventListener('pointermove', follow);
    lever.addEventListener('pointerup', finish);
    lever.addEventListener('pointercancel', finish);
    lever.addEventListener('lostpointercapture', (event) => {
      if (!this.gearDragging || event.pointerId !== this.gearPointerId) return;
      this.gearDragging = false;
      this.gearPointerId = null;
      this.onGearChange?.(this.gearPreview);
    });
    lever.addEventListener('keydown', (event) => {
      const index = GEAR_ORDER.indexOf(this.gearPreview);
      let next = index;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = Math.min(GEAR_ORDER.length - 1, index + 1);
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = Math.max(0, index - 1);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = GEAR_ORDER.length - 1;
      else return;
      event.preventDefault();
      event.stopPropagation();
      this.onGearChange?.(GEAR_ORDER[next]);
    });
  }

  gearFromClientY(clientY) {
    const rect = this.gearLever.getBoundingClientRect();
    const t = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;
    const index = Math.max(0, Math.min(GEAR_ORDER.length - 1, Math.round(t * (GEAR_ORDER.length - 1))));
    return GEAR_ORDER[index];
  }

  previewGear(gear) {
    this.gearPreview = gear;
    this.paintGear(gear);
  }

  paintGear(gear) {
    const index = Math.max(0, GEAR_ORDER.indexOf(gear));
    this.gearPreview = GEAR_ORDER[index];
    this.gearSelector?.style.setProperty('--gear-slot', String(index));
    this.gearLever?.setAttribute('aria-valuenow', String(index));
    this.gearLever?.setAttribute('aria-valuetext', GEAR_LABELS[this.gearPreview]);
    for (const lamp of this.gearLamps) {
      const selected = lamp.dataset.gear === this.gearPreview;
      lamp.classList.toggle('is-on', selected);
    }
  }

  /**
   * @param {'P' | 'R' | 'N' | 'D' | null} gear
   */
  setGearLamp(gear) {
    if (this.gearDragging) return;
    this.paintGear(gear);
  }

  setDisplayMode(mode) {
    this.displayMode = mode === 'cockpit' ? 'cockpit' : 'exterior';
    this.root.dataset.displayMode = this.displayMode;
    this.applyDashVisibility();
    this.viewExterior?.classList.toggle('active', this.displayMode === 'exterior');
    this.viewCockpit?.classList.toggle('active', this.displayMode === 'cockpit');
    this.viewExterior?.setAttribute('aria-pressed', this.displayMode === 'exterior' ? 'true' : 'false');
    this.viewCockpit?.setAttribute('aria-pressed', this.displayMode === 'cockpit' ? 'true' : 'false');
  }

  setPhysicalDashboard(mounted) {
    this.physicalDashboard = mounted;
    this.applyDashVisibility();
  }

  /**
   * Dashboard controls show while seated. Gauges show in exterior view or on the physical screen.
   * @param {boolean} visible  True while the player is seated in the truck.
   */
  setDashVisible(visible) {
    this.seated = !!visible;
    this.applyDashVisibility();
  }

  applyDashVisibility() {
    const hidden = this.displayMode === 'cockpit' && !this.physicalDashboard;
    if (this.dashboard && this.dashboard.hidden === this.seated) this.dashboard.hidden = !this.seated;
    if (this.dashGauges && this.dashGauges.hidden !== hidden) this.dashGauges.hidden = hidden;
  }

  setEngineRunning(running) {
    setRockerState(this.engineSwitch, running);
    if (this.oilWarn.hidden === !!running) this.oilWarn.hidden = !running;
  }

  setLightsOn(on) {
    setRockerState(this.lightsSwitch, on);
  }

  updateTruckActions(physics, cruising) {
    setRockerState(this.cruiseSwitch, cruising);
    if (this.cruiseIndicator && this.cruiseIndicator.hidden === cruising) {
      this.cruiseIndicator.hidden = !cruising;
    }
    this.uprightButton?.classList.toggle('is-warning', !!physics.flipped);
    for (const { button, action, keyLabel } of this.truckActions) {
      const code = action === 'hudTarget' && this.inputDevice === 'gamepad'
        ? targetPadSymbol()
        : codeFor(action);
      if (!code) continue;
      const key = formatBindingLabel(code);
      const hint = `(${key})`;
      if (keyLabel && keyLabel.textContent !== hint) keyLabel.textContent = hint;
      if (button.title !== key) button.title = key;
    }
  }

  /** Cockpit is only available while seated in the truck. */
  setCockpitAvailable(available) {
    if (!this.viewCockpit) return;
    this.viewCockpit.hidden = !available;
    if (!available && this.displayMode === 'cockpit') {
      this.setDisplayMode('exterior');
    }
  }

  toggleTarget() {
    this.setTargetVisible(!this.targetActive);
    return this.targetActive;
  }

  setTargetVisible(on) {
    this.targetActive = !!on;
    setRockerState(this.targetSwitch, this.targetActive);
    this.target.hidden = !this.targetActive;
    if (!this.targetActive) {
      this.targetReticle.hidden = true;
      this.targetScreen.ready = false;
    }
  }

  flash(message, worldPoint = null, durationMs = NOTICE_TIME) {
    this.notice.textContent = message;
    this.notice.hidden = false;
    this.notice.style.visibility = 'visible';
    this.notice.style.opacity = '1';
    this.noticeStarted = performance.now();
    const hold = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : NOTICE_TIME;
    this.noticeUntil = this.noticeStarted + hold;
    this.noticeWorld = worldPoint
      ? { x: worldPoint.x, y: worldPoint.y, z: worldPoint.z }
      : null;
  }

  show() {
    this.root.hidden = false;
    this.navHud.hidden = false;
    this.weaponHud.hidden = false;
    if (this.viewToggle) this.viewToggle.hidden = false;
  }

  hide() {
    this.root.hidden = true;
    this.navHud.hidden = true;
    this.weaponHud.hidden = true;
    if (this.viewToggle) this.viewToggle.hidden = true;
    this.notice.hidden = true;
    this.noticeUntil = 0;
    this.noticeStarted = 0;
    this.notice.textContent = '';
    this.notice.style.opacity = '';
    this.noticeWorld = null;
    this.setTargetVisible(false);
  }

  getNavPrefs() {
    return {
      size: this.terrainMap.sizeMode,
      zoom: this.terrainMap.zoom,
    };
  }

  applyNavPrefs(prefs, { emit = false } = {}) {
    const size = NAV_SIZE_ORDER.includes(prefs?.size) ? prefs.size : DEFAULT_NAV_HUD.size;
    const zoom = typeof prefs?.zoom === 'number' && Number.isFinite(prefs.zoom)
      ? prefs.zoom
      : DEFAULT_NAV_HUD.zoom;
    this.terrainMap.setSizeMode(size);
    this.terrainMap.setZoom(zoom);
    this.syncNavSizeButtons();
    this.terrainMap.updateScaleReadout();
    if (emit) this.emitNavPrefs();
    return this.getNavPrefs();
  }

  emitNavPrefs() {
    const prefs = this.getNavPrefs();
    writeStoredNavHud(prefs);
    this.onNavPrefsChange?.(prefs);
  }

  setNavSize(mode) {
    this.terrainMap.setSizeMode(mode);
    this.syncNavSizeButtons();
    this.emitNavPrefs();
    return this.terrainMap.sizeMode;
  }

  cycleNavSize() {
    this.terrainMap.cycleSizeMode();
    this.syncNavSizeButtons();
    this.emitNavPrefs();
    return this.terrainMap.sizeMode;
  }

  adjustNavZoom(delta) {
    this.terrainMap.adjustZoom(delta);
    this.emitNavPrefs();
    return this.terrainMap.zoom;
  }

  /**
   * Scale the dashboard: 'full' or 'small' (60 percent).
   * @param {string} size
   * @param {{ persist?: boolean }} [options]
   * @returns {'full' | 'small'}
   */
  setDashSize(size, options = {}) {
    this.dashSize = size === 'small' ? 'small' : 'full';
    this.root.dataset.dashSize = this.dashSize;
    const full = this.dashSize === 'full';
    setRockerState(this.dashSizeSwitch, full);
    if (this.dashSizeSwitch) {
      this.dashSizeSwitch.title = full ? 'Use smaller dashboard' : 'Use larger dashboard';
    }
    if (options.persist !== false) writeStoredDashSize(this.dashSize);
    return this.dashSize;
  }

  syncNavSizeButtons() {
    const active = this.terrainMap.sizeMode;
    for (const button of this.navSizeButtons) {
      const on = button.dataset.navSize === active;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  /**
   * Region title under the clock. Shows only inside a named region.
   * Enter: title appears under the clock, and the name scrolls up like other HUD notices.
   * Leave unnamed land: clear the title (no leave notice).
   * @param {string} [districtName]
   */
  setDistrictTitle(districtName = '') {
    if (!this.district) return;
    const next = String(districtName || '').trim();
    if (!this.districtBooted) {
      this.districtBooted = true;
      this.districtShown = next;
      this.district.textContent = next;
      this.district.classList.toggle('is-visible', !!next);
      this.district.classList.remove('is-entering');
      return;
    }
    if (next === this.districtShown) return;
    const prev = this.districtShown;
    this.districtShown = next;
    this.district.classList.remove('is-entering');
    if (!next) {
      this.district.textContent = '';
      this.district.classList.remove('is-visible');
      return;
    }
    this.district.textContent = next;
    this.district.classList.add('is-visible');
    if (!prev) {
      // Force restart of the enter animation when crossing into a region.
      void this.district.offsetWidth;
      this.district.classList.add('is-entering');
      // Same rising notice used for place labels / range / fuel alerts.
      this.flash(next);
    }
  }

  /**
   * @param {import('../combat/Combatant.js').Combatant | null | undefined} combatant
   */
  setWeaponReadout(combatant) {
    const weapon = combatant?.selectedWeapon || null;
    this.weaponHud.classList.toggle('empty', !weapon);
    this.weaponHud.classList.toggle('dry', !!weapon && weapon.currentAmmo <= 0);
    if (!weapon) {
      this.weaponName.textContent = 'None';
      this.weaponAmmo.hidden = true;
      this.weaponAmmo.textContent = '';
      return;
    }
    this.weaponName.textContent = weapon.name;
    const bullet = weapon.bulletType?.name || '—';
    const rounds = Math.max(0, weapon.currentAmmo | 0);
    this.weaponAmmo.textContent = `${bullet} · ${rounds.toLocaleString('en-US')}`;
    this.weaponAmmo.hidden = false;
  }

  update(truck, districtName = '', clockLabel = '', camera = null, position = null, impact = null, combatant = null, nav = null, dateLabel = '') {
    this.setEngineRunning(truck.engineOn);
    this.setLightsOn(truck.headlightsOn);
    const speedMps = truck.physics.speed ?? 0;
    const absMps = Math.abs(speedMps);
    const mph = mpsToMph(absMps);
    const display = Math.round(mpsToDisplaySpeed(absMps));
    const cruising = truck.physics.cruise != null;
    this.updateTruckActions(truck.physics, cruising);
    this.speed.textContent = String(display);
    this.speedUnit.textContent = speedUnitLabel();
    this.setGearLamp(resolveGear(truck));

    this.paintOdometer(truck.odometerMiles);

    const needleT = Math.min(1, Math.max(0, mph / DIAL_MAX_MPH));
    // Needle polygon points up at rotate(0); SVG positive rotate is clockwise.
    // Dial ticks use math angles (0° = right), so convert: svg = math + 90.
    const needleDeg = DIAL_START_DEG + 90 + needleT * DIAL_SWEEP_DEG;
    this.speedoNeedle.setAttribute('transform', `rotate(${needleDeg} 100 100)`);

    const rpm = Math.max(0, truck.rpm || 0);
    this.rpmEl.textContent = (rpm / 1000).toFixed(1);
    const tachoT = Math.min(1, Math.max(0, rpm / TACHO_MAX_RPM));
    const tachoDeg = DIAL_START_DEG + 90 + tachoT * DIAL_SWEEP_DEG;
    this.tachoNeedle.setAttribute('transform', `rotate(${tachoDeg} 100 100)`);

    this.oilWarn.classList.toggle('is-fault', !!truck.engineOn && !!truck.oilWarn);

    const fuel = truck.fuel;
    if (fuel) {
      const frac = Math.min(1, Math.max(0, fuel.fraction));
      const lit = Math.round(frac * this.fuelSegEls.length);
      for (const seg of this.fuelSegEls) {
        const index = Number(seg.dataset.index) || 0;
        seg.classList.toggle('is-lit', index < lit);
      }
      this.fuelSegments.setAttribute('aria-valuenow', String(lit));
      this.fuelReadout.textContent = formatFuel(fuel.amount).text;
      this.fuelPump.classList.toggle('is-low-flash', !!truck.engineOn && fuel.isLow);
      // Petrol / Diesel reuse this gauge; other fuel kinds keep a generic label for now.
      const typeLabel = fuel.fuelType === 'Petrol' || fuel.fuelType === 'Diesel'
        ? fuel.fuelType
        : 'Fuel';
      this.fuelGauge?.setAttribute('aria-label', typeLabel);
    } else {
      this.fuelPump.classList.remove('is-low-flash');
    }

    this.setDistrictTitle(districtName);
    if (dateLabel) this.dateEl.textContent = dateLabel;
    this.clock.textContent = clockLabel;
    // The overturned warning shows in both views while seated in the truck.
    this.warning.hidden = !truck.physics.flipped || !this.dashGauges || !this.seated;
    this.setWeaponReadout(combatant ?? truck?.combatant);
    if (this.noticeUntil && performance.now() >= this.noticeUntil) {
      this.noticeUntil = 0;
      this.notice.hidden = true;
      this.notice.textContent = '';
      this.notice.style.visibility = '';
      this.notice.style.opacity = '';
      this.noticeStarted = 0;
      this.noticeWorld = null;
    } else if (!this.notice.hidden && (camera || !this.noticeWorld)) {
      // Status flashes do not need a camera; world callouts do.
      this.placeNotice(truck, camera);
    }

    const truckHeading = headingOf(truck.object.quaternion);
    const mapHeading = Number.isFinite(nav?.heading) ? nav.heading : truckHeading;
    const degrees = Math.round((mapHeading * 180) / Math.PI);
    const heading = (degrees + 360) % 360;
    this.heading.textContent = String(heading).padStart(3, '0');
    const at = position ?? truck.object.position;
    this.coords.textContent = `${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}`;

    const truckPos = truck.object.position;
    this.syncHudWorldMapSource();
    this.terrainMap.update({
      focusX: at.x,
      focusY: at.y,
      focusZ: at.z,
      heading: mapHeading,
      truckX: truckPos.x,
      truckZ: truckPos.z,
      showTruck: !!nav?.showTruck,
      hostiles: Array.isArray(nav?.hostiles) ? nav.hostiles : undefined,
    });

    if (this.targetActive && camera) this.placeTarget(camera, impact);
    else if (!this.target.hidden) this.targetReticle.hidden = true;
  }

  placeTarget(camera, impact) {
    if (!impact?.point) {
      this.targetReticle.hidden = true;
      this.targetScreen.ready = false;
      return;
    }

    this.targetPoint.copy(impact.point);
    this.targetPoint.project(camera);
    const behind = this.targetPoint.z > 1;
    const x = (this.targetPoint.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.targetPoint.y * 0.5 + 0.5) * window.innerHeight;
    const onScreen = !behind
      && x > 24 && x < window.innerWidth - 24
      && y > 24 && y < window.innerHeight - 24;

    if (!onScreen) {
      this.targetReticle.hidden = true;
      this.targetScreen.ready = false;
      return;
    }
    if (!this.targetScreen.ready) {
      this.targetScreen.x = x;
      this.targetScreen.y = y;
      this.targetScreen.ready = true;
    } else {
      this.targetScreen.x += (x - this.targetScreen.x) * 0.14;
      this.targetScreen.y += (y - this.targetScreen.y) * 0.14;
    }
    this.targetReticle.style.left = `${this.targetScreen.x}px`;
    this.targetReticle.style.top = `${this.targetScreen.y}px`;
    this.targetReticle.hidden = false;
  }

  placeNotice(truck, camera) {
    const duration = this.noticeUntil > this.noticeStarted
      ? this.noticeUntil - this.noticeStarted
      : NOTICE_TIME;
    const elapsed = Math.min(1, (performance.now() - this.noticeStarted) / duration);
    const rise = elapsed * elapsed * (3 - 2 * elapsed);
    const fade = elapsed < 0.35 ? 1 : 1 - (elapsed - 0.35) / 0.65;

    // Status flashes (quicksave, mute, fuel…) stay fixed on screen.
    // Only place-labels / world callouts are anchored in 3D — those vanish when
    // their anchor is behind the camera.
    if (!this.noticeWorld) {
      const x = window.innerWidth * 0.5;
      const y = window.innerHeight * 0.26 - rise * window.innerHeight * 0.1;
      this.notice.style.visibility = 'visible';
      this.notice.style.opacity = String(Math.max(0, fade));
      this.notice.style.left = `${x}px`;
      this.notice.style.top = `${y}px`;
      this.notice.style.transform = 'translate(-50%, -50%)';
      return;
    }

    this.noticePoint.set(this.noticeWorld.x, this.noticeWorld.y, this.noticeWorld.z);
    this.noticePoint.project(camera);
    if (this.noticePoint.z > 1) {
      this.notice.style.visibility = 'hidden';
      return;
    }
    const x = (this.noticePoint.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.noticePoint.y * 0.5 + 0.5) * window.innerHeight - rise * window.innerHeight * 0.58;
    this.notice.style.visibility = 'visible';
    this.notice.style.opacity = String(Math.max(0, fade));
    this.notice.style.left = `${x}px`;
    this.notice.style.top = `${y}px`;
    this.notice.style.transform = 'translate(-50%, -50%)';
  }
}
