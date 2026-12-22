import * as THREE from 'three';
import { consumeAction } from '../input/KeyBindingsRuntime.js';

export const POV_3_VIEW_ID = 5;

export const CABIN_VIEW = {
  /** Fallback empties on truck.object if the GLB has no POV_* nodes. */
  fallback: {
    POV_1: [0.32, 1.45, 0.35],
    POV_2: [-0.32, 1.45, 0.35],
  },
  // Keep view ID 2 for the passenger view in existing saves. Key slots are independent.
  views: [
    { id: 1, action: 'cabinSeat1', marker: 'POV_1', yaw: 0 },
    { id: 3, action: 'cabinSeat2', marker: 'POV_1', yaw: Math.PI / 2 },
    { id: 2, action: 'cabinSeat3', marker: 'POV_2', yaw: 0 },
    { id: 4, action: 'cabinSeat4', marker: 'POV_2', yaw: -Math.PI / 2 },
    { id: POV_3_VIEW_ID, action: 'cabinSeat5', marker: 'POV_3' },
  ],
  /** Zoom along the selected view direction. Positive = closer to the window. */
  zoom: {
    /** Hard caps; measured rays also clamp so the eye stays inside the cabin. */
    min: -0.12,
    max: 0.28,
    step: 0.04,
    stickRate: 0.36,
    dashClearance: 0.22,
    rearClearance: 0.18,
  },
  transition: 0.28,
  lookAhead: 18,
  near: 0.05,
  fov: 62,
  /** Debug gizmo at the eye — sphere + look arrow (exterior view). */
  marker: {
    enabled: false,
    size: 0.08,
    length: 0.55,
  },
};

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const SKIP_BLOCK = /^(WHEEL_|GUN_|LIGHT_|SPOT_|MUZZLE|WINDOW_|DOOR_|POV_)/i;
const STICK_VIEWS = [3, 1, 4, POV_3_VIEW_ID]; // Left window, windscreen, right window, console.
const STICK_SWITCH = 0.55;
const STICK_RELEASE = 0.25;
const STICK_ZOOM = 0.15;
const _world = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _ray = new THREE.Raycaster();
const _inv = new THREE.Matrix4();

function findNamed(root, name) {
  if (!root) return undefined;
  const want = String(name).trim();
  let found = root.getObjectByName(name) || root.getObjectByName(want);
  if (found) return found;
  root.traverse((child) => {
    if (found) return;
    if (child.name && child.name.trim() === want) found = child;
  });
  return found;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isGlassMesh(mesh) {
  if (!mesh?.isMesh) return false;
  if (/^WINDOW_/i.test(mesh.name || '')) return true;
  const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return list.some((mat) => mat?.name && /^VEHICLE_GLASS$/i.test(mat.name.trim()));
}

function typingInField() {
  const el = globalThis.document?.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export class CabinView {
  constructor() {
    this.truck = null;
    this.active = false;
    this.viewId = 1;
    this.zoom = 0;
    /** View and zoom captured when the cockpit is entered. */
    this.entryViewId = 1;
    this.entryZoom = 0;
    this.zoomMin = CABIN_VIEW.zoom.min;
    this.zoomMax = CABIN_VIEW.zoom.max;
    /** After first cabin entry, keep zoom + view across seat switches and re-entry. */
    this.hasZoomPreference = false;
    this.views = new Map();
    this.blockers = [];
    this.stickArmed = true;
    this.blend = 1;
    this.fromPos = new THREE.Vector3();
    this.fromQuat = new THREE.Quaternion();
    this.toDirection = new THREE.Vector3();
    this.toPos = new THREE.Vector3();
    this.toLook = new THREE.Vector3();
    this.marker = null;
    this.markerArrow = null;
  }

  mount(truck) {
    this.truck = truck;
    const root = truck.object;
    root.updateMatrixWorld(true);

    const resolveMarker = (id) => {
      let node = findNamed(truck.interiorModel, id)
        || findNamed(truck.model, id)
        || findNamed(root, id);
      if (!node && CABIN_VIEW.fallback[id]) {
        node = new THREE.Object3D();
        node.name = id;
        node.position.fromArray(CABIN_VIEW.fallback[id]);
        root.add(node);
      }
      return node;
    };
    this.views.clear();
    for (const { id, marker, yaw } of CABIN_VIEW.views) {
      const node = resolveMarker(marker);
      if (!node) continue; // An older cabin export can omit the extra camera.
      // The window views turn relative to the truck. POV_3 uses its authored orientation.
      const basis = yaw == null ? node : root;
      const forward = yaw == null
        ? new THREE.Vector3(0, 0, node.isCamera ? -1 : 1)
        : new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      this.views.set(id, {
        node,
        basis,
        forward,
        zoomMin: CABIN_VIEW.zoom.min,
        zoomMax: CABIN_VIEW.zoom.max,
      });
    }

    this.buildMarker(root);
    this.collectBlockers(truck);
    this.measureZoomLimits();
    this.poseTarget();
    this.syncMarker();
  }

  buildMarker(root) {
    if (!CABIN_VIEW.marker.enabled) return;
    const { size, length } = CABIN_VIEW.marker;
    const group = new THREE.Group();
    group.name = 'CABIN_CAMERA_MARKER';

    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(size, 12, 10),
      new THREE.MeshBasicMaterial({
        color: 0xffcc00,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        opacity: 0.95,
      }),
    );
    ball.renderOrder = 999;
    group.add(ball);

    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, 0),
      length,
      0x00ff88,
      length * 0.28,
      length * 0.16,
    );
    arrow.cone.material.depthTest = false;
    arrow.line.material.depthTest = false;
    arrow.cone.material.depthWrite = false;
    arrow.line.material.depthWrite = false;
    arrow.cone.renderOrder = 1000;
    arrow.line.renderOrder = 1000;
    group.add(arrow);

    root.add(group);
    this.marker = group;
    this.markerArrow = arrow;
  }

  syncMarker() {
    if (!this.marker || !this.truck) return;
    const object = this.truck.object;
    object.updateMatrixWorld(true);
    this.marker.position.copy(this.toPos);
    object.worldToLocal(this.marker.position);

    _dir.copy(this.toLook).sub(this.toPos);
    if (_dir.lengthSq() < 1e-8) _dir.set(0, 0, 1);
    else _dir.normalize();
    _inv.copy(object.matrixWorld).invert();
    _dir.transformDirection(_inv);
    if (_dir.lengthSq() < 1e-8) _dir.set(0, 0, 1);
    else _dir.normalize();
    this.markerArrow?.setDirection(_dir);
    // Show only in exterior chase so the ball is not in the cabin eye.
    this.marker.visible = !this.active;
  }

  collectBlockers(truck) {
    this.blockers = [];
    const roots = truck.interiorModel ? [truck.interiorModel] : [truck.model, truck.console].filter(Boolean);
    for (const root of roots) {
      root.traverse((child) => {
        if (!child.isMesh) return;
        if (isGlassMesh(child)) return;
        if (SKIP_BLOCK.test(child.name || '')) return;
        this.blockers.push(child);
      });
    }
  }

  castAlong(origin, direction, maxDist) {
    _ray.near = 0.02;
    _ray.far = Math.max(maxDist, 0.05);
    _ray.layers.enable(1); // Cabin meshes use the cabin lighting layer.
    _ray.set(origin, direction);
    if (!this.blockers.length) return maxDist;
    const hits = _ray.intersectObjects(this.blockers, false);
    return hits.length ? hits[0].distance : maxDist;
  }

  measureZoomLimits() {
    const { dashClearance, rearClearance, min, max } = CABIN_VIEW.zoom;
    this.truck.object.updateMatrixWorld(true);
    for (const seat of this.views.values()) {
      seat.node.getWorldPosition(_world);
      _dir.copy(seat.forward).transformDirection(seat.basis.matrixWorld);

      const forwardHit = this.castAlong(_world, _dir, max + dashClearance + 0.5);
      seat.zoomMax = clamp(forwardHit - dashClearance, 0, max);

      _dir.multiplyScalar(-1);
      const rearHit = this.castAlong(_world, _dir, Math.abs(min) + rearClearance + 0.5);
      seat.zoomMin = clamp(-(rearHit - rearClearance), min, 0);
    }
    this.refreshZoomClamp();
  }

  refreshZoomClamp() {
    const seat = this.currentSeat();
    this.zoomMin = seat?.zoomMin ?? CABIN_VIEW.zoom.min;
    this.zoomMax = seat?.zoomMax ?? CABIN_VIEW.zoom.max;
    this.zoom = clamp(this.zoom, this.zoomMin, this.zoomMax);
  }

  currentSeat() {
    return this.views.get(this.viewId);
  }

  activate(cameraRig) {
    this.active = true;
    this.blend = 1;
    cameraRig.camera.near = CABIN_VIEW.near;
    cameraRig.camera.fov = CABIN_VIEW.fov;
    cameraRig.camera.updateProjectionMatrix();
    const keep = this.views.has(this.viewId) ? this.viewId : 1;
    this.viewId = keep;
    this.refreshZoomClamp();
    // First entry: sit at the POV empty (zoom 0). Later: restore last zoom + view.
    if (!this.hasZoomPreference) {
      this.zoom = 0;
      this.hasZoomPreference = true;
    } else {
      this.zoom = clamp(this.zoom, this.zoomMin, this.zoomMax);
    }
    this.select(keep, true);
    this.entryViewId = this.viewId;
    this.entryZoom = this.zoom;
  }

  deactivate(cameraRig) {
    this.active = false;
    this.stickArmed = true;
    cameraRig?.resetFov();
  }

  select(viewId, snap = false, camera = null) {
    if (!this.views.has(viewId)) return false;
    if (!snap && camera) {
      this.fromPos.copy(camera.position);
      this.fromQuat.copy(camera.quaternion);
    }
    this.viewId = viewId;
    this.refreshZoomClamp();
    this.poseTarget();
    this.blend = snap || !camera ? 1 : 0;
    return true;
  }

  applyWheel(deltaY) {
    if (deltaY) this.adjustZoom(-Math.sign(deltaY) * CABIN_VIEW.zoom.step);
  }

  adjustZoom(amount) {
    if (!this.active) return;
    this.zoom = clamp(this.zoom + amount, this.zoomMin, this.zoomMax);
    this.hasZoomPreference = true;
  }

  /**
   * Put the cabin view back as saved. The camera uses it at the next cabin entry.
   * @param {{ viewId: number, zoom: number, preference: boolean }} state
   */
  restoreState(state) {
    if (this.views.has(state.viewId)) this.viewId = state.viewId;
    this.zoom = state.zoom;
    this.hasZoomPreference = !!state.preference;
    this.refreshZoomClamp();
    if (this.active) this.select(this.viewId, true);
  }

  resetZoom() {
    // Return to the POV empty position for the current seat.
    this.refreshZoomClamp();
    this.zoom = clamp(0, this.zoomMin, this.zoomMax);
    this.hasZoomPreference = true;
  }

  /** Restore the view and zoom from the moment the cockpit was entered. */
  resetView(camera = null) {
    const viewId = this.views.has(this.entryViewId) ? this.entryViewId : 1;
    this.viewId = viewId;
    this.refreshZoomClamp();
    this.zoom = clamp(this.entryZoom, this.zoomMin, this.zoomMax);
    this.hasZoomPreference = true;
    this.select(viewId, false, camera);
  }

  poseTarget() {
    const seat = this.currentSeat();
    if (!seat) return;

    const zoom = clamp(this.zoom, seat.zoomMin, seat.zoomMax);
    seat.node.getWorldPosition(this.toPos);
    this.toDirection.copy(seat.forward).transformDirection(seat.basis.matrixWorld);
    this.toPos.addScaledVector(this.toDirection, zoom);
    this.toLook.copy(this.toPos).addScaledVector(this.toDirection, CABIN_VIEW.lookAhead);
    this.syncMarker();
  }

  update(cameraRig, dt, snap = false) {
    if (!this.active) return;
    this.poseTarget();
    const camera = cameraRig.camera;
    camera.up.copy(WORLD_UP);
    if (snap) this.blend = 1;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / Math.max(CABIN_VIEW.transition, 0.05));
      const t = this.blend * this.blend * (3 - 2 * this.blend);
      camera.position.lerpVectors(this.fromPos, this.toPos, t);
      // Interpolate rotations so opposite window views do not cancel at the midpoint.
      _dir.copy(camera.position).addScaledVector(this.toDirection, CABIN_VIEW.lookAhead);
      camera.lookAt(_dir);
      camera.quaternion.slerp(this.fromQuat, 1 - t);
      camera.getWorldDirection(_dir);
      cameraRig.look.copy(camera.position).addScaledVector(_dir, CABIN_VIEW.lookAhead);
    } else {
      camera.position.copy(this.toPos);
      cameraRig.look.copy(this.toLook);
      camera.lookAt(cameraRig.look);
    }
    cameraRig.placed = true;
  }

  handleKeys(input, camera) {
    if (!this.active || typingInField()) return false;
    for (const { id, action } of CABIN_VIEW.views) {
      if (consumeAction(input, action)) return this.select(id, false, camera);
    }
    return false;
  }

  handleStick(x, y, dt, camera) {
    if (!this.active || typingInField()) return;
    const horizontal = Math.abs(x);
    const vertical = Math.abs(y);
    if (horizontal <= STICK_RELEASE) this.stickArmed = true;
    if (horizontal >= STICK_SWITCH && horizontal > vertical) {
      if (!this.stickArmed) return;
      this.stickArmed = false;
      const views = STICK_VIEWS.filter((id) => this.views.has(id));
      const count = views.length;
      if (!count) return;
      const current = views.indexOf(this.viewId);
      // Enter the sweep from a side window when the passenger view is selected.
      const next = current < 0
        ? (x < 0 ? views[0] : (this.views.has(4) ? 4 : views.at(-1)))
        : views[(current + Math.sign(x) + count) % count];
      this.select(next, false, camera);
    } else if (vertical > STICK_ZOOM && vertical >= horizontal) {
      this.adjustZoom(-y * CABIN_VIEW.zoom.stickRate * dt);
    }
  }
}

export { typingInField };
