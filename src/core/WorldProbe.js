import * as THREE from 'three';
import { rangeScore } from '../world/fortSableRange.js';
import { pickRangeButton } from '../world/rangeSwitch.js';
import { hangarDoorRevision, pickHangarButton, setHangarDoors } from '../world/hangarDoors.js';
import { hangarBayAt } from '../world/fortSableLayout.js';
import { activeWorkbenches, associationForWorkbench } from '../world/workshopAssociations.js';
import { HELLHOUND_ID } from '../vehicle/VehicleEquipment.js';
import { truckHasBeenAcquired } from './workshopAccess.js';

/**
 * True when the vehicle associated with the workbench is inside the hangar of that workbench.
 * @param {any} truck
 * @param {THREE.Object3D | null | undefined} bench
 */
export function truckIsInWorkbenchGarage(truck, bench) {
  if (!truck?.object || !bench) return false;
  // The workbench cannot be used before the player enters the truck for the first time.
  if (!truckHasBeenAcquired(truck)) return false;
  const association = associationForWorkbench(bench.name);
  if (!association?.vehicleId) return false;
  if (association.vehicleId === HELLHOUND_ID && truck.name && truck.name !== 'Hellhound') return false;
  const benchPosition = bench.getWorldPosition(new THREE.Vector3());
  const benchBay = hangarBayAt(benchPosition.x, benchPosition.z);
  if (!benchBay || benchBay.id !== association.hangarId) return false;
  const truckPosition = truck.object.position;
  return hangarBayAt(truckPosition.x, truckPosition.z) === benchBay;
}

/** Workbench whose associated vehicle is in the same hangar, or null. */
export function workbenchWithVehicle(blockout, truck) {
  if (!blockout) return null;
  for (const association of activeWorkbenches()) {
    const bench = blockout.getObjectByName(association.workbenchId);
    if (bench && truckIsInWorkbenchGarage(truck, bench)) return bench;
  }
  return null;
}

function belongsTo(object, root) {
  for (let node = object; node; node = node.parent) {
    if (node === root) return true;
  }
  return false;
}

/** On-foot distance (metres) to the truck bounds within which the truck can be entered. */
export const ENTER_RANGE = 5;

/**
 * Aim assist of the controller: radius of the area around the aim point, in half screen heights
 * (NDC units of the vertical axis). A target inside the area counts as under the aim point.
 * The mouse does not use it.
 */
export const PAD_ASSIST_RADIUS = 0.1;

/** Sample offsets of the aim assist: a fraction of the radius and an angle in radians. */
export const ASSIST_SAMPLES = [
  ...[0, 1, 2, 3].map((k) => ({ fraction: 0.5, angle: (k * Math.PI) / 2 })),
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ fraction: 1, angle: (k * Math.PI) / 4 })),
];

/** @typedef {'start' | 'reset' | 'truck' | 'workshop' | { id: string, next: 'open' | 'closed' } | null} ProbeResult */

/**
 * The thing under the cursor in the world: switches, the range buttons and the truck.
 * It casts the ray, it caches the answer, it sets the hand cursor and the Interact hint,
 * and it starts the action of a click or of the pad Interact action.
 *
 * @typedef {object} WorldProbeDeps
 * @property {() => (HTMLCanvasElement | null)} getCanvas
 * @property {any} cameraRig
 * @property {any} truck
 * @property {any} player
 * @property {any} world
 * @property {any} hud
 * @property {any} input
 * @property {import('./PadAimCursor.js').PadAimCursor} padAim
 * @property {HTMLElement | null} centreCursor  Shared with the Field Kit pad cursor.
 * @property {HTMLElement | null} [mouseReticle]
 * @property {HTMLElement | null} interactHint
 * @property {() => boolean} isPlaying
 * @property {() => boolean} isLeaving  True during the sequence of leaving the truck.
 * @property {() => boolean} isBlocked  True when a menu, the pause or the Field Kit hides the world.
 * @property {() => void} beginDrive  Start boarding without an enter prompt.
 * @property {{
 *   hideEnter: () => void,
 *   hideReset: () => void,
 *   hideStart: () => void,
 *   showReset: () => void,
 *   showStart: () => void,
 *   hideWorkshop?: () => void,
 *   showWorkshop?: () => void,
 * }} prompts
 */
export class WorldProbe {
  /**
   * @param {WorldProbeDeps} deps
   */
  constructor(deps) {
    this.deps = deps;
    this.pointer = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.enterPoint = new THREE.Vector3();
    this.enterClosest = new THREE.Vector3();
    this.enterBox = new THREE.Box3();
    this.worldCursorHand = false;
    this.hoverCursorX = 0;
    this.hoverCursorY = 0;
    this.hoverTarget = null;
    this.hoverPending = false;
    this.mouseInside = false;
    /** Last world probe: inputs (key) and result, reused while the inputs are unchanged. */
    this.probeKey = new Float64Array(32);
    this.probeKeyNext = new Float64Array(32);
    this.probeKeyValid = false;
    /** @type {ProbeResult} */
    this.probeResult = null;
    /** Largest distance from the truck origin to its model bounds (metres), cached per model. */
    this.truckReach = 0;
    this.truckReachModel = null;
    this.onPointerMove = (event) => this.updateHover(event);
    this.onPointerLeave = (event) => {
      // Dashboard, side panel and minimap sit over the canvas, so leaving onto them stays in play.
      if (this.pointerOverPlayChrome(event?.relatedTarget)) return;
      this.hideMouseCursor();
    };
    this.onSurfacePointer = (event) => {
      if (this.pointerOverPlayChrome(event?.target)) this.updateHover(event);
    };
    this.onChromeLeave = (event) => {
      const next = event?.relatedTarget;
      const canvas = this._canvas;
      if (next && canvas && (next === canvas || canvas.contains?.(next))) return;
      if (this.pointerOverPlayChrome(next)) return;
      this.hideMouseCursor();
    };
  }

  /** In-game overlays that should keep the same mouse reticle as the canvas. */
  playChromeRoots() {
    const doc = globalThis.document;
    if (!doc?.querySelector) return [];
    return [
      '#hud',
      '#touch-controls',
      '#nav-hud',
      '#view-toggle',
      '#enter-prompt',
      '#reset-range-prompt',
      '#start-exercise-prompt',
      '#workshop-prompt',
      '#fast-travel-prompt',
      '.cockpit-dashboard-screen',
    ].map((selector) => doc.querySelector(selector)).filter(Boolean);
  }

  /** @param {EventTarget | null | undefined} node */
  pointerOverPlayChrome(node) {
    if (this.pointerOverExteriorDashboard(node)) return true;
    if (!node) return false;
    if (typeof node.closest === 'function') {
      return !!node.closest('#hud, #touch-controls, #nav-hud, #view-toggle, #enter-prompt, #reset-range-prompt, #start-exercise-prompt, #workshop-prompt, #fast-travel-prompt, .cockpit-dashboard-screen');
    }
    return this.playChromeRoots().some((root) => node === root || root.contains?.(node));
  }

  /** Exterior dashboard, or null when it is hidden or shown on the cockpit screen. */
  exteriorDashboard() {
    const hud = this.deps.hud;
    const dash = hud?.dashboard;
    if (!dash || dash.hidden) return null;
    if (hud.displayMode && hud.displayMode !== 'exterior') return null;
    if (hud.root?.hidden) return null;
    if (hud.root?.dataset?.displayMode && hud.root.dataset.displayMode !== 'exterior') return null;
    return dash;
  }

  /** @param {EventTarget | null | undefined} node */
  pointerOverExteriorDashboard(node) {
    const dash = this.exteriorDashboard();
    return !!(dash && node && (node === dash || dash.contains?.(node)));
  }

  hideMouseCursor() {
    this.mouseInside = false;
    this.hoverPending = false;
    this.syncMouseReticle();
    if (!this.deps.padAim.active) this.setCursor(false, null);
  }

  /** Listen to the pointer on the canvas and the in-game overlays. */
  bind() {
    const canvas = this.deps.getCanvas();
    if (!canvas) return;
    this._canvas = canvas;
    canvas.addEventListener('pointerenter', this.onPointerMove);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    this._chrome = this.playChromeRoots();
    for (const root of this._chrome) root.addEventListener?.('pointerleave', this.onChromeLeave);
    const dash = this.deps.hud?.dashboard;
    if (dash && !this._chrome.includes(dash)) dash.addEventListener?.('pointerleave', this.onChromeLeave);
    globalThis.document?.addEventListener?.('pointermove', this.onSurfacePointer);
  }

  /** Stop listening to the canvas pointer. */
  unbind() {
    const canvas = this._canvas;
    if (!canvas) return;
    canvas.removeEventListener('pointerenter', this.onPointerMove);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    for (const root of this._chrome || []) root.removeEventListener?.('pointerleave', this.onChromeLeave);
    const dash = this.deps.hud?.dashboard;
    if (dash && !(this._chrome || []).includes(dash)) dash.removeEventListener?.('pointerleave', this.onChromeLeave);
    this._chrome = [];
    globalThis.document?.removeEventListener?.('pointermove', this.onSurfacePointer);
    this.mouseInside = false;
    this.syncMouseReticle();
    this._canvas = null;
    this.hoverPending = false;
    this.worldCursorHand = false;
  }

  /**
   * @param {boolean} hand
   * @param {{ clientX?: number, clientY?: number } | null} [pointer]
   */
  setCursor(hand, pointer = null) {
    const { centreCursor, mouseReticle, padAim } = this.deps;
    const next = !!hand;
    // Only the world pad-aim pip owns #centre-cursor hand state.
    // Field Kit drives the same node separately; do not clear is-hand every frame.
    if (centreCursor && padAim.active) {
      centreCursor.classList.toggle('is-hand', next);
    }
    if (!padAim.active) mouseReticle?.classList.toggle('is-hand', next);
    this.syncHint(next, pointer);
    if (next === this.worldCursorHand) return;
    this.worldCursorHand = next;
    if (padAim.active) return;
    const canvas = this.deps.getCanvas();
    if (!canvas) return;
    canvas.style.cursor = next ? 'var(--cursor-hand)' : 'var(--cursor-rad)';
  }

  /**
   * Show Interact hint beside the active cursor.
   * @param {boolean} visible
   * @param {{ clientX?: number, clientY?: number } | null} [pointer]
   */
  syncHint(visible, pointer = null) {
    const hint = this.deps.interactHint;
    if (!hint) return;
    if (!visible) {
      hint.hidden = true;
      hint.setAttribute('aria-hidden', 'true');
      return;
    }
    const { padAim, player } = this.deps;
    const pad = this.deps.input.activeDevice === 'gamepad';
    // Cross exits the truck, so the pad interact hint belongs to the player on foot.
    if (pad && !player.active) {
      hint.hidden = true;
      hint.setAttribute('aria-hidden', 'true');
      return;
    }
    hint.textContent = pad ? 'Interact · ✕' : 'Interact · Click';
    hint.hidden = false;
    hint.setAttribute('aria-hidden', 'false');
    const x = Number.isFinite(pointer?.clientX)
      ? pointer.clientX
      : (pad && Number.isFinite(padAim.x) ? padAim.x : this.hoverCursorX);
    const y = Number.isFinite(pointer?.clientY)
      ? pointer.clientY
      : (pad && Number.isFinite(padAim.y) ? padAim.y : this.hoverCursorY);
    hint.style.left = `${x}px`;
    hint.style.top = `${y}px`;
  }

  /**
   * @param {{ clientX: number, clientY: number }} event
   * @returns {{ x: number, y: number } | null}
   */
  pointerToNdc(event) {
    const canvas = this.deps.getCanvas();
    const bounds = canvas.getBoundingClientRect();
    if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      y: -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    };
  }

  /**
   * Skip light / searchlight beam volumes: they extend past solid geometry.
   * @param {THREE.Object3D} object
   */
  isTruckClickMesh(object) {
    if (!object) return false;
    const name = String(object.name || '');
    if (name.endsWith('_BEAM') || name === 'SPOT_BEAM') return false;
    if (object.isLight) return false;
    return true;
  }

  /**
   * True when the ray hits the truck and nothing in the fort blockout is closer
   * (so hangar doors / walls cannot "click through" to the vehicle).
   * The raycaster must already be set from the camera.
   */
  isTruckRayUnobstructed() {
    const { truck, world } = this.deps;
    if (!truck?.object) return false;
    const truckHits = this.raycaster
      .intersectObject(truck.object, true)
      .filter((hit) => this.isTruckClickMesh(hit.object));
    if (!truckHits.length) return false;
    const truckDist = truckHits[0].distance;
    const blockout = world?.blockout;
    let worldHits = [];
    let blocked = false;
    if (blockout) {
      worldHits = this.raycaster.intersectObject(blockout, true);
      if (worldHits.length && worldHits[0].distance < truckDist - 0.02) {
        blocked = true;
      }
    }
    if (blocked) return false;
    return true;
  }

  /**
   * @param {number} ndcX
   * @param {number} ndcY
   * @param {{ fresh?: boolean }} [opts] `fresh` ignores the cached result (used for clicks).
   * @returns {ProbeResult}
   */
  probe(ndcX, ndcY, opts = {}) {
    if (!this.deps.isPlaying() || this.deps.isLeaving() || this.deps.isBlocked()) {
      this.probeKeyValid = false;
      return null;
    }
    // Same aim, camera, player, truck, and doors as the last probe: same answer.
    const assist = this.assistRadius();
    const unchanged = this.storeProbeKey(ndcX, ndcY, assist);
    if (unchanged && this.probeKeyValid && !opts.fresh) return this.probeResult;
    this.probeResult = this.compute(ndcX, ndcY, assist);
    this.probeKeyValid = true;
    return this.probeResult;
  }

  /**
   * Radius of the aim assist now. It is zero for the mouse.
   * @returns {number}
   */
  assistRadius() {
    return this.deps.padAim.active ? PAD_ASSIST_RADIUS : 0;
  }

  /**
   * Record every input of the world probe. The key and its result are cached together.
   * @param {number} ndcX
   * @param {number} ndcY
   * @param {number} [assist]  Radius of the aim assist.
   * @returns {boolean} True when the inputs match the previous probe.
   */
  storeProbeKey(ndcX, ndcY, assist = 0) {
    const { cameraRig, truck: truckActor, player, world } = this.deps;
    const key = this.probeKeyNext;
    const camera = cameraRig.camera;
    const truck = truckActor.object;
    const body = player.body;
    const at = body ? body.translation() : null;
    let i = 0;
    key[i++] = ndcX;
    key[i++] = ndcY;
    key[i++] = camera.position.x;
    key[i++] = camera.position.y;
    key[i++] = camera.position.z;
    key[i++] = camera.quaternion.x;
    key[i++] = camera.quaternion.y;
    key[i++] = camera.quaternion.z;
    key[i++] = camera.quaternion.w;
    key[i++] = camera.fov;
    key[i++] = camera.aspect;
    key[i++] = camera.zoom;
    key[i++] = at ? at.x : 0;
    key[i++] = at ? at.y : 0;
    key[i++] = at ? at.z : 0;
    key[i++] = truck.position.x;
    key[i++] = truck.position.y;
    key[i++] = truck.position.z;
    key[i++] = truck.quaternion.x;
    key[i++] = truck.quaternion.y;
    key[i++] = truck.quaternion.z;
    key[i++] = truck.quaternion.w;
    key[i++] = player.active ? 1 : 0;
    key[i++] = truckActor.model ? 1 : 0;
    key[i++] = truckHasBeenAcquired(truckActor) ? 1 : 0;
    key[i++] = rangeScore.running ? 1 : 0;
    key[i++] = hangarDoorRevision(world.blockout);
    key[i++] = assist;
    let same = true;
    for (let k = 0; k < i; k += 1) {
      if (key[k] !== this.probeKey[k]) {
        same = false;
        break;
      }
    }
    if (!same) {
      this.probeKey.set(key);
    }
    return same;
  }

  /**
   * Largest distance from the truck origin to any corner of its model bounds.
   * Measured once per truck model; the truck only rotates about its origin.
   * @returns {number}
   */
  truckProbeReach() {
    const { truck } = this.deps;
    const model = truck.model;
    if (this.truckReachModel !== model) {
      this.truckReachModel = model;
      this.enterBox.setFromObject(model);
      const { min, max } = this.enterBox;
      const origin = truck.object.position;
      let reach = 0;
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) {
            this.enterClosest.set(x, y, z);
            reach = Math.max(reach, this.enterClosest.distanceTo(origin));
          }
        }
      }
      this.truckReach = reach;
    }
    return this.truckReach;
  }

  /**
   * The target at the aim point. With an assist radius, it also looks at points around the aim
   * point, near points first, and it returns the first target that it finds.
   * @param {number} ndcX
   * @param {number} ndcY
   * @param {number} [assist]  Radius of the aim assist, 0 for none.
   * @returns {ProbeResult}
   */
  compute(ndcX, ndcY, assist = 0) {
    const centre = this.computeAt(ndcX, ndcY);
    if (centre || !(assist > 0)) return centre;
    const aspect = this.deps.cameraRig.camera?.aspect;
    const horizontal = Number.isFinite(aspect) && aspect > 0 ? 1 / aspect : 1;
    for (const sample of ASSIST_SAMPLES) {
      const reach = assist * sample.fraction;
      const found = this.computeAt(
        ndcX + Math.cos(sample.angle) * reach * horizontal,
        ndcY + Math.sin(sample.angle) * reach,
      );
      if (found) return found;
    }
    return null;
  }

  /**
   * The target on the ray through one point.
   * @param {number} ndcX
   * @param {number} ndcY
   * @returns {ProbeResult}
   */
  computeAt(ndcX, ndcY) {
    const { cameraRig, player, truck, world } = this.deps;
    this.pointer.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointer, cameraRig.camera);

    // Hangar switch: on foot only.
    if (player.active) {
      const hangar = pickHangarButton(this.raycaster, world.blockout);
      if (hangar) return hangar;
    }

    const button = pickRangeButton(this.raycaster, world.blockout);
    if (button === 'start') return 'start';
    if (button === 'reset' && !rangeScore.running) return 'reset';

    if (this.pickWorkbench()) return 'workshop';

    if (!player.active || !truck.model || !player.body) return null;
    const at = player.body.translation();
    this.enterPoint.set(at.x, at.y, at.z);
    // Cheap distance tests first; ray casts against the truck and blockout come last.
    const reach = this.truckProbeReach() + ENTER_RANGE + 2;
    if (this.enterPoint.distanceTo(truck.object.position) > reach) return null;
    this.enterBox.setFromObject(truck.model);
    this.enterBox.clampPoint(this.enterPoint, this.enterClosest);
    if (this.enterPoint.distanceTo(this.enterClosest) > ENTER_RANGE) return null;
    if (!this.isTruckRayUnobstructed()) return null;
    return 'truck';
  }

  /** True when the associated vehicle is inside the hangar that contains its workbench. */
  truckInWorkbenchGarage() {
    return !!workbenchWithVehicle(this.deps.world?.blockout, this.deps.truck);
  }

  /**
   * True when the ray hits a workbench before any other solid object,
   * and the vehicle associated with that workbench is inside its hangar.
   */
  pickWorkbench() {
    const { world, truck } = this.deps;
    const blockout = world?.blockout;
    if (!blockout) return false;
    const benches = activeWorkbenches()
      .map((association) => blockout.getObjectByName(association.workbenchId))
      .filter((bench) => bench && truckIsInWorkbenchGarage(truck, bench));
    if (!benches.length) return false;
    const hits = this.raycaster.intersectObject(blockout, true).filter((hit) => {
      const object = hit.object;
      if (!object.visible || object.isLight) return false;
      if (String(object.name || '').endsWith('_BEAM')) return false;
      if (object.userData?.designIgnore) return false;
      return true;
    });
    return hits.length > 0 && benches.some((bench) => belongsTo(hits[0].object, bench));
  }

  /**
   * @param {number} ndcX
   * @param {number} ndcY
   */
  isTargetAt(ndcX, ndcY) {
    return this.probe(ndcX, ndcY) !== null;
  }

  /**
   * @param {{ clientX: number, clientY: number }} event
   */
  isTarget(event) {
    if (this.deps.cameraRig?.dragging) return false;
    const ndc = this.pointerToNdc(event);
    if (!ndc) return false;
    return this.isTargetAt(ndc.x, ndc.y);
  }

  /**
   * @param {{ clientX: number, clientY: number, pointerType?: string }} event
   */
  updateHover(event) {
    this.hoverCursorX = event.clientX;
    this.hoverCursorY = event.clientY;
    this.hoverTarget = event.target ?? null;
    this.mouseInside = (event.pointerType !== 'touch');
    if (this.deps.padAim.active) return;
    // Pointer events can arrive many times per frame; probe once, in the frame loop.
    this.hoverPending = true;
  }

  /** Show the mouse reticle over the play view, including its controls. Returns true when it becomes visible. */
  syncMouseReticle() {
    const { mouseReticle, padAim, input, isPlaying, isLeaving, isBlocked } = this.deps;
    const canvas = this._canvas ?? this.deps.getCanvas();
    if (!mouseReticle) return false;
    const visible = !!canvas && this.mouseInside && !padAim.active && input.activeDevice !== 'gamepad'
      && isPlaying() && !isLeaving() && !isBlocked();
    if (mouseReticle.hidden === !visible) return false;
    mouseReticle.hidden = !visible;
    canvas?.classList.toggle('has-mouse-reticle', visible);
    globalThis.document?.documentElement?.classList?.toggle('has-mouse-reticle', visible);
    return visible;
  }

  /** Run the pending mouse hover probe (at most once per frame). */
  flushHover() {
    const showMouseReticle = this.syncMouseReticle();
    if (!this.hoverPending && !showMouseReticle) return;
    this.hoverPending = false;
    if (this.deps.padAim.active) return;
    const pointer = { clientX: this.hoverCursorX, clientY: this.hoverCursorY };
    const { mouseReticle } = this.deps;
    if (mouseReticle && !mouseReticle.hidden) {
      mouseReticle.style.left = `${pointer.clientX}px`;
      mouseReticle.style.top = `${pointer.clientY}px`;
    }
    // Controls keep the same reticle. World hover still marks an interactable under the canvas.
    const hand = this.pointerOverPlayChrome(this.hoverTarget) ? false : this.isTarget(pointer);
    this.setCursor(hand, pointer);
  }

  /**
   * Activate the world target under NDC (mouse click or pad centre aim).
   * @param {number} ndcX
   * @param {number} ndcY
   * @param {{ flashFar?: boolean }} [opts]
   */
  activate(ndcX, ndcY, opts = {}) {
    if (!this.deps.isPlaying() || this.deps.isLeaving()) return;
    const { prompts, hud, player, truck, cameraRig, world } = this.deps;
    const target = this.probe(ndcX, ndcY, { fresh: true });
    if (target && typeof target === 'object') {
      prompts.hideEnter();
      prompts.hideReset();
      prompts.hideStart();
      prompts.hideWorkshop?.();
      if (setHangarDoors(world.blockout, target.id, target.next)) {
        hud.flash(target.next === 'open' ? 'Hangar doors opening' : 'Hangar doors closing');
      }
      return;
    }
    if (target === 'start') {
      prompts.hideEnter();
      prompts.hideReset();
      prompts.hideWorkshop?.();
      prompts.showStart();
      return;
    }
    if (target === 'reset') {
      prompts.hideEnter();
      prompts.hideStart();
      prompts.hideWorkshop?.();
      prompts.showReset();
      return;
    }
    if (target === 'workshop') {
      prompts.hideEnter();
      prompts.hideReset();
      prompts.hideStart();
      prompts.showWorkshop?.();
      return;
    }
    if (target === 'truck') {
      prompts.hideEnter();
      prompts.hideReset();
      prompts.hideStart();
      prompts.hideWorkshop?.();
      this.deps.beginDrive();
      return;
    }
    if (opts.flashFar && player.active && truck.model && player.body) {
      this.pointer.set(ndcX, ndcY);
      this.raycaster.setFromCamera(this.pointer, cameraRig.camera);
      // Only when the truck is the first thing along the ray (not behind doors).
      const unobstructed = this.isTruckRayUnobstructed();
      if (unobstructed) {
        prompts.hideEnter();
        hud.flash('Too Far Away!');
      }
    }
  }

  /**
   * @param {{ clientX: number, clientY: number }} event
   */
  handleTap(event) {
    if (this.deps.padAim.active) return;
    const ndc = this.pointerToNdc(event);
    if (!ndc) return;
    this.activate(ndc.x, ndc.y, { flashFar: true });
  }
}
