import * as THREE from 'three';
import { consumeAction } from '../input/KeyBindingsRuntime.js';

/**
 * Interior camera: POV_1 driver, POV_2 passenger (windscreen).
 * Pivots are parented under those empties so eye height matches the model.
 */
export const CABIN_VIEW = {
  /** Extra offset in the POV empty's local space (metres). */
  seats: {
    POV_1: { offset: [0, 0, 0] },
    POV_2: { offset: [0, 0, 0] },
  },
  /** Fallback empties on truck.object if the GLB has no POV_* nodes. */
  fallback: {
    POV_1: [0.32, 1.45, 0.35],
    POV_2: [-0.32, 1.45, 0.35],
  },
  views: {
    1: { seat: 'POV_1' },
    2: { seat: 'POV_2' },
  },
  /** Zoom along the empty's forward axis. Positive = toward the dash. */
  zoom: {
    /** Hard caps; measured rays also clamp so the eye stays inside the cabin. */
    min: -0.12,
    max: 0.28,
    step: 0.04,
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
const AXIS_CANDIDATES = [
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, -1, 0),
];
const _world = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _truckFwd = new THREE.Vector3();
const _console = new THREE.Vector3();
const _ray = new THREE.Raycaster();
const _inv = new THREE.Matrix4();

function findNamed(root, name) {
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
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** Local axis on `node` that best matches truck +Z (windscreen). */
function localForwardAxis(node, truckRoot) {
  truckRoot.updateMatrixWorld(true);
  node.updateWorldMatrix(true, false);
  _truckFwd.set(0, 0, 1).transformDirection(truckRoot.matrixWorld).normalize();
  let best = AXIS_CANDIDATES[0];
  let bestDot = -Infinity;
  for (const axis of AXIS_CANDIDATES) {
    _dir.copy(axis).transformDirection(node.matrixWorld).normalize();
    const dot = _dir.dot(_truckFwd);
    if (dot > bestDot) {
      bestDot = dot;
      best = axis;
    }
  }
  return best.clone();
}

export class CabinView {
  constructor() {
    this.truck = null;
    this.active = false;
    this.viewId = 1;
    this.zoom = 0;
    this.zoomMin = CABIN_VIEW.zoom.min;
    this.zoomMax = CABIN_VIEW.zoom.max;
    /** After first cabin entry, keep zoom + view across seat switches and re-entry. */
    this.hasZoomPreference = false;
    this.seats = new Map();
    this.blockers = [];
    this.blend = 1;
    this.fromPos = new THREE.Vector3();
    this.fromLook = new THREE.Vector3();
    this.toPos = new THREE.Vector3();
    this.toLook = new THREE.Vector3();
    this.marker = null;
    this.markerArrow = null;
  }

  mount(truck) {
    this.truck = truck;
    const root = truck.object;
    root.updateMatrixWorld(true);

    this.seats.clear();
    const cabinRoot = truck.interiorModel || truck.model;
    for (const id of ['POV_1', 'POV_2']) {
      let node = findNamed(cabinRoot, id)
        || findNamed(truck.model, id)
        || findNamed(root, id);
      if (!node) {
        node = new THREE.Object3D();
        node.name = id;
        node.position.fromArray(CABIN_VIEW.fallback[id]);
        (cabinRoot || root).add(node);
      }

      const seatCfg = CABIN_VIEW.seats[id] || {};
      const extra = seatCfg.offset;
      const pivot = new THREE.Group();
      pivot.name = `${id}_PIVOT`;
      pivot.rotation.order = 'YXZ';
      if (extra) pivot.position.set(extra[0], extra[1], extra[2]);
      node.add(pivot);

      const forward = localForwardAxis(node, root);
      const baseQuat = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        forward,
      );
      this.seats.set(id, {
        node,
        pivot,
        forward,
        baseQuat,
        lookAtConsole: false,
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

  /** Direction in `node` local space from the empty toward the console centre. */
  localAxisTowardConsole(node, truckRoot, truck) {
    node.updateWorldMatrix(true, false);
    node.getWorldPosition(_world);
    this.consoleAimPoint(truck, _console);
    _dir.copy(_console).sub(_world);
    if (_dir.lengthSq() < 1e-8) return localForwardAxis(node, truckRoot);
    _dir.normalize();
    _inv.copy(node.matrixWorld).invert();
    _dir.transformDirection(_inv);
    if (_dir.lengthSq() < 1e-8) return localForwardAxis(node, truckRoot);
    return _dir.clone().normalize();
  }

  consoleAimPoint(truck, out) {
    const bounds = truck.consoleBounds;
    if (bounds) {
      // Aim at the instrument face — mid height, forward of the seat empties.
      out.set(
        bounds.center.x,
        bounds.eyeY ?? (bounds.min.y + bounds.size.y * 0.55),
        bounds.max.z - bounds.size.z * 0.15,
      );
    } else {
      out.set(0, 1.05, 0.85);
    }
    truck.object.localToWorld(out);
    return out;
  }

  collectBlockers(truck) {
    this.blockers = [];
    const roots = [truck.interiorModel, truck.model, truck.console].filter(Boolean);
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
    _ray.set(origin, direction);
    if (!this.blockers.length) return maxDist;
    const hits = _ray.intersectObjects(this.blockers, false);
    return hits.length ? hits[0].distance : maxDist;
  }

  measureZoomLimits() {
    const { dashClearance, rearClearance, min, max } = CABIN_VIEW.zoom;
    for (const seat of this.seats.values()) {
      seat.node.updateWorldMatrix(true, false);
      seat.node.getWorldPosition(_world);
      _dir.copy(seat.forward).transformDirection(seat.node.matrixWorld).normalize();

      const forwardHit = this.castAlong(_world, _dir, max + dashClearance + 0.5);
      seat.zoomMax = clamp(forwardHit - dashClearance, 0.02, max);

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
    const spec = CABIN_VIEW.views[this.viewId];
    return spec ? this.seats.get(spec.seat) : null;
  }

  activate(cameraRig) {
    this.active = true;
    this.blend = 1;
    cameraRig.camera.near = CABIN_VIEW.near;
    cameraRig.camera.fov = CABIN_VIEW.fov;
    cameraRig.camera.updateProjectionMatrix();
    const keep = CABIN_VIEW.views[this.viewId] ? this.viewId : 1;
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
  }

  deactivate(cameraRig) {
    this.active = false;
    cameraRig?.resetFov();
  }

  select(viewId, snap = false, camera = null) {
    const spec = CABIN_VIEW.views[viewId];
    if (!spec || !this.seats.has(spec.seat)) return false;
    if (!snap && camera) {
      this.fromPos.copy(camera.position);
      camera.getWorldDirection(_dir);
      this.fromLook.copy(camera.position).addScaledVector(_dir, CABIN_VIEW.lookAhead);
    }
    this.viewId = viewId;
    this.refreshZoomClamp();
    this.poseTarget();
    if (snap) {
      this.fromPos.copy(this.toPos);
      this.fromLook.copy(this.toLook);
      this.blend = 1;
    } else {
      this.blend = 0;
    }
    return true;
  }

  applyWheel(deltaY) {
    if (!this.active) return;
    const notches = deltaY > 0 ? 1 : -1;
    // Wheel up (negative delta) moves toward the dash; never past cabin walls.
    this.zoom = clamp(this.zoom - notches * CABIN_VIEW.zoom.step, this.zoomMin, this.zoomMax);
    this.hasZoomPreference = true;
  }

  /**
   * Put the cabin view back as saved. The camera uses it at the next cabin entry.
   * @param {{ viewId: number, zoom: number, preference: boolean }} state
   */
  restoreState(state) {
    if (CABIN_VIEW.views[state.viewId]) this.viewId = state.viewId;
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

  poseTarget() {
    const spec = CABIN_VIEW.views[this.viewId];
    const seat = this.currentSeat();
    if (!spec || !seat) return;

    const zoom = clamp(this.zoom, seat.zoomMin, seat.zoomMax);
    seat.pivot.position.copy(seat.forward).multiplyScalar(zoom);
    const extra = CABIN_VIEW.seats[spec.seat]?.offset;
    if (extra) {
      seat.pivot.position.x += extra[0];
      seat.pivot.position.y += extra[1];
      seat.pivot.position.z += extra[2];
    }
    seat.pivot.quaternion.copy(seat.baseQuat);
    seat.pivot.updateMatrixWorld(true);

    seat.pivot.getWorldPosition(this.toPos);
    if (seat.lookAtConsole) {
      this.consoleAimPoint(this.truck, this.toLook);
    } else {
      _dir.set(0, 0, 1).transformDirection(seat.pivot.matrixWorld).normalize();
      this.toLook.copy(this.toPos).addScaledVector(_dir, CABIN_VIEW.lookAhead);
    }
    this.syncMarker();
  }

  update(cameraRig, dt, snap = false) {
    if (!this.active) return;
    this.poseTarget();
    const camera = cameraRig.camera;
    if (snap) {
      camera.position.copy(this.toPos);
      cameraRig.look.copy(this.toLook);
      this.blend = 1;
    } else if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / Math.max(CABIN_VIEW.transition, 0.05));
      const t = this.blend * this.blend * (3 - 2 * this.blend);
      camera.position.lerpVectors(this.fromPos, this.toPos, t);
      cameraRig.look.lerpVectors(this.fromLook, this.toLook, t);
    } else {
      camera.position.copy(this.toPos);
      cameraRig.look.copy(this.toLook);
    }
    camera.up.copy(WORLD_UP);
    camera.lookAt(cameraRig.look);
    cameraRig.placed = true;
  }

  handleKeys(input, camera) {
    if (!this.active || typingInField()) return false;
    if (consumeAction(input, 'cabinSeat1')) {
      this.select(1, false, camera);
      return true;
    }
    if (consumeAction(input, 'cabinSeat2')) {
      this.select(2, false, camera);
      return true;
    }
    return false;
  }
}

export { typingInField };
