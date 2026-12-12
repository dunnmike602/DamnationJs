import * as THREE from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';

const MIN_PITCH = -1.2;
const MAX_PITCH = 1.52;
const MIN_DISTANCE = 2.2;
const MAX_DISTANCE = 48;
const DEFAULT_PITCH = 0.38;
const DEFAULT_DISTANCE = 14;
const DEFAULT_FOV = 58;
const COCKPIT_FOV = 58;
const COCKPIT_NEAR = 0.05;
const MIN_FOV = 32;
const MAX_FOV = 75;
const CHASE_YAW_RESPONSE = 8;
const ORBIT_SPEED = 0.005;
const EYE_CLEARANCE = 0.85;
const LOOK_CLEARANCE = 0.3;
const MODEL_CLEARANCE = 1.15;
const WALL_SAFE = 0.55; // keep outside near-clip (camera.near is 0.15)
const MIN_ORBIT = 0.35;
const MIN_BLOCKED_ORBIT = 1.15;
const ORBIT_SIDE_TRIES = [0, 0.35, -0.35, 0.7, -0.7, 1.15, -1.15, 1.6, -1.6];
const PUSH_DIRS = [
  [1, 0, 0], [-1, 0, 0],
  [0, 1, 0], [0, -1, 0],
  [0, 0, 1], [0, 0, -1],
];
const FIRST_SOCKET = new THREE.Vector3(0, 6.4, 1.2);
const FIRST_YAW_LIMIT = 1.15;
const FIRST_PITCH_MIN = -0.55;
const FIRST_PITCH_MAX = 0.42;

/** Driver seat eye in truck.object local space — look forward through the windscreen.
 *  Prefer Truck.cockpitSeat (measured from the console) when available.
 */
export const COCKPIT_SOCKET = new THREE.Vector3(0.22, 1.32, -0.2);
export const COCKPIT_LOOK_AHEAD = 20;
const COCKPIT_PITCH_DEFAULT = -0.02;
/** Zoom in only — mesh-fitted base FOV is the widest allowed. */
const COCKPIT_MIN_FOV = 32;
const COCKPIT_MAX_FIT_FOV = 75;
/** Slight inset so mesh edges sit just inside the viewport. */
const COCKPIT_FIT_MARGIN = 1.04;

/** Clamp extreme display aspects; outside this range we letterbox/pillarbox. */
export const VIEW_ASPECT = {
  min: 9 / 16,
  max: 21 / 9,
};

/** Cockpit canvas cap — larger windows get a centered viewport with black borders. */
export const COCKPIT_MAX_VIEW = {
  width: 3000,
  height: 2000,
};

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function wrapAngle(value) {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

function headingOf(quaternion) {
  const { x, y, z, w } = quaternion;
  const fx = 2 * (w * y + z * x);
  const fz = 1 - 2 * (x * x + y * y);
  return Math.atan2(fx, fz);
}

export class Camera {
  constructor(dom) {
    this.camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.15, 2000);
    // Layer 1 = cockpit console studio lights (see Truck.cabinLight).
    this.camera.layers.enable(1);
    this.placed = false;
    this.mode = 'third';
    /** @type {'exterior' | 'cockpit'} */
    this.displayMode = 'exterior';
    this.review = 'follow';
    this.onFoot = false;
    this.onLook = null;
    this.lookYaw = 0;
    this.lookPitch = -0.22;
    this.yaw = Math.PI;
    this.chaseYaw = 0;
    this.truckHeading = 0;
    this.pitch = DEFAULT_PITCH;
    this.distance = DEFAULT_DISTANCE;
    this.pivot = new THREE.Vector3(0, 1.75, 0.6);

    this.desired = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.targetLook = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.camUp = new THREE.Vector3();
    this.panWorld = new THREE.Vector3();
    this.panLocal = new THREE.Vector3();
    this.truckInverse = new THREE.Quaternion();
    this.orbitDir = new THREE.Vector3();
    this.socket = new THREE.Vector3();
    this.rayOrigin = new THREE.Vector3();
    this.truckBox = new THREE.Box3();
    this.meshBox = new THREE.Box3();
    this.raycaster = new THREE.Raycaster();
    this.raycaster.camera = this.camera;
    this.pointers = new Map();
    /** Widest cockpit FOV after fitting the console mesh to the viewport. */
    this.cockpitBaseFov = COCKPIT_FOV;
    this._cockpitCorner = new THREE.Vector3();
    this._cockpitRight = new THREE.Vector3();
    this._cockpitUp = new THREE.Vector3();

    this.onPointerDown = (event) => {
      if (event.button > 2) return;
      event.preventDefault();
      this.pointers.set(event.pointerId, {
        button: event.button,
        x: event.clientX,
        y: event.clientY,
        originX: event.clientX,
        originY: event.clientY,
        shift: event.shiftKey,
      });
      if (dom.hasPointerCapture?.(event.pointerId) === false) {
        try {
          dom.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is unavailable for this event.
        }
      }
    };
    this.onPointerMove = (event) => {
      const drag = this.pointers.get(event.pointerId);
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.shift = event.shiftKey;
      this.applyDrag(drag, dx, dy);
    };
    this.onPointerUp = (event) => {
      const drag = this.pointers.get(event.pointerId);
      this.pointers.delete(event.pointerId);
      if (!drag || drag.button !== 0) return;
      const dx = event.clientX - drag.originX;
      const dy = event.clientY - drag.originY;
      if (dx * dx + dy * dy > 36) return;
      this.onTap?.(event);
    };
    this.onWheel = (event) => {
      event.preventDefault();
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      if (event.deltaMode === 2) delta *= 400;
      if (this.displayMode === 'cockpit') {
        // Zoom in toward COCKPIT_MIN_FOV; never wider than the mesh-fitted FOV.
        this.camera.fov = clamp(
          this.camera.fov * Math.exp(delta * 0.0011),
          COCKPIT_MIN_FOV,
          this.cockpitBaseFov,
        );
        this.camera.updateProjectionMatrix();
        return;
      }
      if (this.onFoot) {
        this.camera.fov = clamp(this.camera.fov * Math.exp(delta * 0.0011), MIN_FOV, MAX_FOV);
        this.camera.updateProjectionMatrix();
        return;
      }
      if (this.mode === 'first') return;
      this.distance = clamp(this.distance * Math.exp(delta * 0.0011), MIN_DISTANCE, MAX_DISTANCE);
    };
    this.onContextMenu = (event) => event.preventDefault();

    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
  }

  resize(width, height) {
    // Aspect must match the render viewport exactly (fitViewport already clamps extremes).
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
  }

  resetFov() {
    this.camera.fov = this.displayMode === 'cockpit' ? this.cockpitBaseFov : DEFAULT_FOV;
    this.camera.near = this.displayMode === 'cockpit' ? COCKPIT_NEAR : 0.15;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Aim at the windscreen face and set vertical FOV from mesh height so the
   * roof/floor line up with the viewport (no sky strip above the cabin).
   */
  frameCockpit(truck) {
    if (!truck) return;
    this.followCockpit(truck, 0, true);

    const bounds = truck.consoleBounds;
    if (!bounds) {
      this.cockpitBaseFov = COCKPIT_FOV;
      this.resetFov();
      return;
    }

    const object = truck.object;
    const { min, max } = bounds;
    this._cockpitRight.crossVectors(this.forward, WORLD_UP).normalize();
    if (this._cockpitRight.lengthSq() < 1e-8) this._cockpitRight.set(1, 0, 0);
    this._cockpitUp.crossVectors(this._cockpitRight, this.forward).normalize();

    // Vertical fit against the near and far vertical edges of the mesh only.
    // Do not widen FOV for width — that was leaving a sky band above the roof.
    let maxHalfV = 0;
    const zs = [min.z, max.z];
    for (const z of zs) {
      for (let iy = 0; iy < 2; iy += 1) {
        this._cockpitCorner.set(
          bounds.center.x,
          iy ? max.y : min.y,
          z,
        ).applyQuaternion(object.quaternion).add(object.position);
        this._cockpitCorner.sub(this.camera.position);
        const depth = this._cockpitCorner.dot(this.forward);
        if (depth < 0.05) continue;
        const y = this._cockpitCorner.dot(this._cockpitUp);
        maxHalfV = Math.max(maxHalfV, Math.atan(Math.abs(y) / depth));
      }
    }

    const fitted = maxHalfV > 1e-4
      ? (maxHalfV * 2 * 180) / Math.PI * COCKPIT_FIT_MARGIN
      : COCKPIT_FOV;
    this.cockpitBaseFov = clamp(fitted, 36, COCKPIT_MAX_FIT_FOV);
    this.resetFov();
  }

  /**
   * Fit a render viewport inside the container without stretching past
   * VIEW_ASPECT limits (letterbox / pillarbox when needed).
   */
  static fitViewport(containerWidth, containerHeight) {
    const width = Math.max(1, containerWidth);
    const height = Math.max(1, containerHeight);
    let viewW = width;
    let viewH = height;
    const aspect = width / height;
    if (aspect > VIEW_ASPECT.max) {
      viewW = height * VIEW_ASPECT.max;
    } else if (aspect < VIEW_ASPECT.min) {
      viewH = width / VIEW_ASPECT.min;
    }
    return {
      width: viewW,
      height: viewH,
      offsetX: (width - viewW) * 0.5,
      offsetY: (height - viewH) * 0.5,
      containerWidth: width,
      containerHeight: height,
    };
  }

  /**
   * Cockpit keeps a fixed 3000:2000 (3:2) aspect, scales to fit the window
   * (never larger than 3000×2000), and centers with black borders.
   * Exterior views should not use this.
   */
  static fitCockpitViewport(containerWidth, containerHeight) {
    const width = Math.max(1, containerWidth);
    const height = Math.max(1, containerHeight);
    const aspect = COCKPIT_MAX_VIEW.width / COCKPIT_MAX_VIEW.height;
    const fitW = Math.min(width, COCKPIT_MAX_VIEW.width);
    const fitH = Math.min(height, COCKPIT_MAX_VIEW.height);

    let viewW = fitW;
    let viewH = viewW / aspect;
    if (viewH > fitH) {
      viewH = fitH;
      viewW = viewH * aspect;
    }

    return {
      width: viewW,
      height: viewH,
      offsetX: (width - viewW) * 0.5,
      offsetY: (height - viewH) * 0.5,
      containerWidth: width,
      containerHeight: height,
    };
  }

  recenter(truck) {
    if (this.displayMode === 'cockpit') {
      this.lookYaw = 0;
      this.lookPitch = COCKPIT_PITCH_DEFAULT;
      this.resetFov();
      return;
    }
    const heading = headingOf(truck.object.quaternion);
    this.truckHeading = heading;
    this.chaseYaw = 0;
    this.yaw = heading + Math.PI;
    this.pitch = DEFAULT_PITCH;
    this.distance = DEFAULT_DISTANCE;
    this.pivot.set(0, 1.75, 0.6);
  }

  get dragging() {
    return this.pointers.size > 0;
  }

  cycleReview() {
    if (this.displayMode === 'cockpit') return;
    const order = ['follow', 'top', 'iso'];
    const index = Math.max(0, order.indexOf(this.review));
    this.review = order[(index + 1) % order.length];
    this.placed = false;
  }

  toggleMode() {
    this.setDisplayMode(this.displayMode === 'cockpit' ? 'exterior' : 'cockpit');
  }

  setDisplayMode(mode) {
    const next = mode === 'cockpit' ? 'cockpit' : 'exterior';
    this.displayMode = next;
    this.review = 'follow';
    this.mode = 'third';
    // Cockpit is a fixed windscreen mount — no free-look offsets.
    this.lookYaw = 0;
    this.lookPitch = next === 'cockpit' ? COCKPIT_PITCH_DEFAULT : -0.22;
    this.pointers.clear();
    this.resetFov();
    this.placed = false;
  }

  followPlayer(player, dt, snap = false) {
    player.eye(this.socket);
    const planar = Math.cos(player.pitch);
    this.forward.set(Math.sin(player.yaw) * planar, Math.sin(player.pitch), Math.cos(player.yaw) * planar);
    this.desired.copy(this.socket);
    this.targetLook.copy(this.socket).addScaledVector(this.forward, 12);
    this.camera.up.copy(WORLD_UP);

    if (!this.placed || snap) {
      this.camera.position.copy(this.desired);
      this.look.copy(this.targetLook);
      this.placed = true;
    } else {
      const glide = 1 - Math.exp(-18 * dt);
      this.camera.position.lerp(this.desired, glide);
      this.look.lerp(this.targetLook, glide);
    }

    this.aim();
  }

  follow(truck, dt, snap = false) {
    if (this.displayMode === 'cockpit') {
      this.followCockpit(truck, dt, snap);
      return;
    }
    if (this.review !== 'follow') {
      this.followReview(dt, snap);
      return;
    }
    if (this.mode === 'first') {
      this.followFirst(truck, dt, snap);
      return;
    }
    if (!this.placed) this.recenter(truck);

    const object = truck.object;
    const heading = headingOf(object.quaternion);
    this.truckHeading = heading;
    const behind = wrapAngle(heading + Math.PI + this.chaseYaw);
    if (!this.placed || snap || this.dragging) {
      this.yaw = behind;
    } else {
      const turn = wrapAngle(behind - this.yaw);
      this.yaw = wrapAngle(this.yaw + turn * (1 - Math.exp(-CHASE_YAW_RESPONSE * dt)));
    }
    const speed = Math.abs(truck.physics?.speed ?? 0);
    const distance = this.distance + Math.min(speed * 0.06, 2.5);

    this.truckInverse.copy(object.quaternion).invert();
    this.targetLook.copy(this.pivot).applyQuaternion(object.quaternion).add(object.position);
    this.liftLook();
    this.placeOrbit(distance);
    this.keepAboveGround(distance);
    this.keepOutsideModels(truck);

    const ctx = this.cameraPhysics(truck);
    const inside = ctx && this.pointInSolid(ctx, this.camera.position);
    const blocked = this.desired.distanceTo(this.targetLook) < distance * 0.55;
    if (!this.placed || snap || inside) {
      this.camera.position.copy(this.desired);
      this.look.copy(this.targetLook);
      this.placed = true;
    } else {
      // Stay smooth even when a wall shortens the orbit (hangar spawn, etc.).
      const response = this.dragging ? 22 : blocked ? 16 : 10;
      const glide = 1 - Math.exp(-response * dt);
      this.camera.position.lerp(this.desired, glide);
      this.look.lerp(this.targetLook, glide);
    }

    this.clampEyeToWorld(truck);
    this.liftEye();
    this.aim();
  }

  followReview(dt, snap) {
    if (this.review === 'top') {
      this.camera.up.set(0, 0, 1);
      this.desired.set(0, 344, 0);
      this.targetLook.set(0, 4, 0);
    } else {
      this.camera.up.set(0, 1, 0);
      this.desired.set(168, 148, -196);
      this.targetLook.set(0, 6, 0);
    }
    if (!this.placed || snap) {
      this.camera.position.copy(this.desired);
      this.look.copy(this.targetLook);
      this.placed = true;
    } else {
      const glide = 1 - Math.exp(-8 * dt);
      this.camera.position.lerp(this.desired, glide);
      this.look.lerp(this.targetLook, glide);
    }
    this.camera.lookAt(this.look);
  }

  followFirst(truck, dt, snap = false) {
    const object = truck.object;
    this.socket.copy(FIRST_SOCKET).applyQuaternion(object.quaternion).add(object.position);
    const heading = headingOf(object.quaternion) + this.lookYaw;
    const pitch = this.lookPitch;
    const planar = Math.cos(pitch);
    this.forward.set(Math.sin(heading) * planar, Math.sin(pitch), Math.cos(heading) * planar);
    this.desired.copy(this.socket);
    this.targetLook.copy(this.socket).addScaledVector(this.forward, 12);
    this.clearFirstPerson(truck);

    if (!this.placed || snap) {
      this.camera.position.copy(this.desired);
      this.look.copy(this.targetLook);
      this.placed = true;
    } else {
      const glide = 1 - Math.exp(-14 * dt);
      this.camera.position.lerp(this.desired, glide);
      this.look.lerp(this.targetLook, glide);
    }

    this.liftEye();
    this.aim();
  }

  followCockpit(truck, _dt, _snap = false) {
    const object = truck.object;
    const seat = truck.cockpitSeat || COCKPIT_SOCKET;
    // Locked mount: no free-look. Wheel may zoom in; C resets FOV.
    this.lookYaw = 0;
    this.lookPitch = COCKPIT_PITCH_DEFAULT;
    this.socket.copy(seat).applyQuaternion(object.quaternion).add(object.position);

    const bounds = truck.consoleBounds;
    if (bounds) {
      // Look straight through the windscreen at driver eye height (no pitch down).
      const eyeY = bounds.eyeY ?? seat.y;
      this.targetLook.set(
        bounds.center.x,
        eyeY,
        bounds.max.z,
      ).applyQuaternion(object.quaternion).add(object.position);
      this.forward.copy(this.targetLook).sub(this.socket);
      if (this.forward.lengthSq() < 1e-8) {
        const heading = headingOf(object.quaternion);
        this.forward.set(Math.sin(heading), 0, Math.cos(heading));
      } else {
        this.forward.normalize();
      }
      // Keep look far ahead at the same eye height so the horizon stays level.
      this.targetLook.copy(this.socket).addScaledVector(this.forward, COCKPIT_LOOK_AHEAD);
    } else {
      const heading = headingOf(object.quaternion);
      const pitch = COCKPIT_PITCH_DEFAULT;
      const planar = Math.cos(pitch);
      this.forward.set(Math.sin(heading) * planar, Math.sin(pitch), Math.cos(heading) * planar);
      this.targetLook.copy(this.socket).addScaledVector(this.forward, COCKPIT_LOOK_AHEAD);
    }

    this.camera.position.copy(this.socket);
    this.look.copy(this.targetLook);
    this.camera.up.copy(WORLD_UP);
    this.placed = true;
    this.aim();
  }

  clearFirstPerson(truck) {
    const root = truck.object.parent;
    if (!root) return;
    this.rayOrigin.copy(this.desired);
    this.raycaster.set(this.rayOrigin, this.forward);
    this.raycaster.far = 1.2;
    const hits = this.raycaster.intersectObject(root, true);
    for (const hit of hits) {
      if (!this.blocksCamera(hit.object, truck)) continue;
      if (hit.distance < 0.8) this.desired.addScaledVector(this.forward, hit.distance - 0.85);
      break;
    }
  }

  placeOrbit(distance) {
    const planar = Math.cos(this.pitch);
    this.desired.set(
      Math.sin(this.yaw) * planar * distance,
      Math.sin(this.pitch) * distance,
      Math.cos(this.yaw) * planar * distance,
    ).add(this.targetLook);
  }

  liftLook() {
    const minY = terrainHeight(this.targetLook.x, this.targetLook.z) + LOOK_CLEARANCE;
    if (this.targetLook.y < minY) this.targetLook.y = minY;
  }

  keepOutsideModels(truck) {
    this.resolveCamera(truck, this.targetLook, this.desired);
  }

  cameraPhysics(truck) {
    const physics = truck.physics?.physics;
    const body = truck.physics?.body;
    if (!physics || !body) return null;
    return { physics, body, RAPIER: physics.RAPIER, world: physics.world };
  }

  isCameraSolid(collider, truckBody, RAPIER) {
    if (collider.shapeType() === RAPIER.ShapeType.HeightField) return false;
    const parent = collider.parent();
    if (parent && parent.handle === truckBody.handle) return false;
    return true;
  }

  pointInSolid(ctx, point) {
    let inside = false;
    ctx.world.intersectionsWithPoint(
      { x: point.x, y: point.y, z: point.z },
      (collider) => {
        if (!this.isCameraSolid(collider, ctx.body, ctx.RAPIER)) return true;
        inside = true;
        return false;
      },
    );
    return inside;
  }

  castSolid(ctx, origin, direction, distance) {
    const hit = ctx.world.castRay(
      new ctx.RAPIER.Ray(
        { x: origin.x, y: origin.y, z: origin.z },
        { x: direction.x, y: direction.y, z: direction.z },
      ),
      distance,
      true,
      undefined,
      undefined,
      undefined,
      ctx.body,
      (collider) => this.isCameraSolid(collider, ctx.body, ctx.RAPIER),
    );
    return hit ? hit.timeOfImpact : null;
  }

  /** Physics-only orbit resolve — no full-scene mesh raycasts. */
  resolveCamera(truck, look, point) {
    const ctx = this.cameraPhysics(truck);
    this.pushOutOfSolids(truck, look, ctx);
    // Prefer swinging beside a blocking wall (hangar spawn) over pinning/lifting.
    if (!this.findClearOrbit(truck, look, point, ctx)) {
      this.pullOrbitClear(truck, look, point, ctx);
      this.liftWhenPinned(truck, look, point, ctx);
    }
    this.pushOutOfSolids(truck, point, ctx);
    this.keepAwayFromWalls(truck, point, ctx);
  }

  /**
   * If the preferred orbit shoots into a nearby wall, try neighbouring yaw
   * offsets so zoom still has room and the eye is not glued to the facade.
   */
  findClearOrbit(truck, look, point, ctx) {
    if (!ctx) return false;
    this.orbitDir.subVectors(point, look);
    const reach = this.orbitDir.length();
    if (reach < 0.001) return false;
    this.forward.copy(this.orbitDir).multiplyScalar(1 / reach);

    const preferredHit = this.castSolid(ctx, look, this.forward, reach);
    // Preferred path is open enough — let pullOrbitClear handle the fine trim.
    if (preferredHit === null || preferredHit > Math.max(reach * 0.6, MIN_BLOCKED_ORBIT + MODEL_CLEARANCE)) {
      return false;
    }

    const baseYaw = Math.atan2(this.orbitDir.x, this.orbitDir.z);
    const basePitch = Math.asin(clamp(this.orbitDir.y / reach, -1, 1));
    let bestClear = 0;
    let bestOffset = 0;
    let found = false;

    for (const offset of ORBIT_SIDE_TRIES) {
      const yaw = baseYaw + offset;
      const planar = Math.cos(basePitch);
      this.forward.set(
        Math.sin(yaw) * planar,
        Math.sin(basePitch),
        Math.cos(yaw) * planar,
      );
      const hit = this.castSolid(ctx, look, this.forward, reach);
      const clear = Math.max((hit === null ? reach : hit) - MODEL_CLEARANCE, 0);
      if (clear < MIN_BLOCKED_ORBIT) continue;
      // Prefer longer clear distance, then angles closer to the chase camera.
      const score = clear - Math.abs(offset) * 1.6;
      const bestScore = bestClear - Math.abs(bestOffset) * 1.6;
      if (!found || score > bestScore) {
        found = true;
        bestClear = clear;
        bestOffset = offset;
      }
    }

    if (!found) return false;

    const yaw = baseYaw + bestOffset;
    const planar = Math.cos(basePitch);
    const clear = Math.min(bestClear, reach);
    point.set(
      look.x + Math.sin(yaw) * planar * clear,
      look.y + Math.sin(basePitch) * clear,
      look.z + Math.cos(yaw) * planar * clear,
    );
    return true;
  }

  /** If the eye is inside a building collider, shove it to the nearest exterior. */
  pushOutOfSolids(truck, point, ctx = this.cameraPhysics(truck)) {
    if (!ctx || !this.pointInSolid(ctx, point)) return;

    let best = Infinity;
    let bestDir = null;
    for (const [dx, dy, dz] of PUSH_DIRS) {
      const dir = { x: dx, y: dy, z: dz };
      // solid=false: from inside a shape, returns distance to the exit face.
      const hit = ctx.world.castRay(
        new ctx.RAPIER.Ray(
          { x: point.x, y: point.y, z: point.z },
          dir,
        ),
        12,
        false,
        undefined,
        undefined,
        undefined,
        ctx.body,
        (collider) => this.isCameraSolid(collider, ctx.body, ctx.RAPIER),
      );
      if (!hit) continue;
      if (hit.timeOfImpact < best) {
        best = hit.timeOfImpact;
        bestDir = dir;
      }
    }
    if (!bestDir || !Number.isFinite(best)) {
      point.copy(truck.object.position);
      point.y += 2.4;
      return;
    }
    point.addScaledVector(
      this.orbitDir.set(bestDir.x, bestDir.y, bestDir.z),
      best + MODEL_CLEARANCE,
    );
  }

  /** One cheap physics pass so the near clip cannot sit inside a facade. */
  keepAwayFromWalls(truck, point, ctx = this.cameraPhysics(truck)) {
    if (!ctx) return;
    for (const [dx, dy, dz] of PUSH_DIRS) {
      this.orbitDir.set(dx, dy, dz);
      const hit = this.castSolid(ctx, point, this.orbitDir, MODEL_CLEARANCE);
      if (hit === null || hit >= MODEL_CLEARANCE - 1e-3) continue;
      point.addScaledVector(this.orbitDir, hit - MODEL_CLEARANCE);
    }
  }

  /**
   * When reversing into a wall collapses the orbit, don't park the eye
   * centimetres from the facade (near-clip shows the interior). Climb up.
   */
  liftWhenPinned(truck, look, point, ctx = this.cameraPhysics(truck)) {
    const pinned = point.distanceTo(look);
    if (pinned >= MIN_BLOCKED_ORBIT) return;

    this.orbitDir.subVectors(point, look);
    if (this.orbitDir.lengthSq() < 1e-6) this.orbitDir.set(0, 0, 1);
    else this.orbitDir.normalize();

    point.copy(look);
    point.y += Math.max(3.8, this.distance * 0.28);

    let awayX = 0;
    let awayZ = 0;
    if (ctx) {
      for (const [dx, , dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
        const hit = this.castSolid(ctx, look, { x: dx, y: 0, z: dz }, 6);
        if (hit === null || hit > 3.5) continue;
        awayX -= dx * (3.5 - hit);
        awayZ -= dz * (3.5 - hit);
      }
    }
    if (awayX !== 0 || awayZ !== 0) {
      const len = Math.hypot(awayX, awayZ) || 1;
      point.x += (awayX / len) * 2.2;
      point.z += (awayZ / len) * 2.2;
    } else {
      point.addScaledVector(this.orbitDir, 1.2);
    }
  }

  /** Pull `point` toward `look` until the segment is clear of solid colliders. */
  pullOrbitClear(truck, look, point, ctx = this.cameraPhysics(truck)) {
    this.orbitDir.subVectors(point, look);
    let reach = this.orbitDir.length();
    if (reach < 0.001) return;
    this.orbitDir.multiplyScalar(1 / reach);

    this.rayOrigin.copy(look);

    // If the look pivot is inside a wall (truck jammed into a building),
    // rays from inside only find the far face — anchor from the truck body.
    if (ctx && this.pointInSolid(ctx, this.rayOrigin)) {
      this.rayOrigin.copy(truck.object.position);
      this.rayOrigin.y += 1.8;
      this.pushOutOfSolids(truck, this.rayOrigin, ctx);
      this.orbitDir.subVectors(point, this.rayOrigin);
      reach = this.orbitDir.length();
      if (reach < 0.001) {
        point.copy(this.rayOrigin);
        return;
      }
      this.orbitDir.multiplyScalar(1 / reach);
    }

    let solidLimit = reach;
    let blocked = false;

    if (ctx) {
      const hit = this.castSolid(ctx, this.rayOrigin, this.orbitDir, reach);
      if (hit !== null && hit < reach - 1e-4) {
        solidLimit = Math.min(solidLimit, Math.max(hit - MODEL_CLEARANCE, WALL_SAFE));
        blocked = true;
      }
    }

    let limit = solidLimit;

    // Cheap truck AABB from chassis size — avoid traversing meshes every frame.
    const pos = truck.object.position;
    const hx = 1.4 + MODEL_CLEARANCE;
    const hy = 1.6 + MODEL_CLEARANCE;
    const hz = 3.2 + MODEL_CLEARANCE;
    this.truckBox.min.set(pos.x - hx, pos.y - hy, pos.z - hz);
    this.truckBox.max.set(pos.x + hx, pos.y + hy, pos.z + hz);
    if (!blocked && this.truckBox.containsPoint(point)) {
      const exit = this.boxDistance(this.truckBox, this.rayOrigin, this.orbitDir, reach + 8);
      if (exit !== null) limit = Math.max(limit, Math.min(exit, reach));
    }

    if (!blocked) limit = Math.max(limit, MIN_ORBIT);
    else limit = Math.min(limit, solidLimit);

    point.copy(this.rayOrigin).addScaledVector(this.orbitDir, Math.max(limit, WALL_SAFE));
  }

  clampEyeToWorld(truck) {
    // Light final pass after lerp — physics only, no second full resolve stack.
    const ctx = this.cameraPhysics(truck);
    this.desired.copy(this.camera.position);
    this.pushOutOfSolids(truck, this.desired, ctx);
    this.keepAwayFromWalls(truck, this.desired, ctx);
    this.camera.position.copy(this.desired);

    const minY = terrainHeight(this.camera.position.x, this.camera.position.z) + EYE_CLEARANCE;
    if (this.camera.position.y < minY) this.camera.position.y = minY;
  }

  boxDistance(box, origin, direction, maxDistance) {
    let near = 0;
    let far = maxDistance;
    for (const axis of ['x', 'y', 'z']) {
      const originAxis = origin[axis];
      const directionAxis = direction[axis];
      if (Math.abs(directionAxis) < 1e-8) {
        if (originAxis < box.min[axis] || originAxis > box.max[axis]) return null;
        continue;
      }
      let enter = (box.min[axis] - originAxis) / directionAxis;
      let exit = (box.max[axis] - originAxis) / directionAxis;
      if (enter > exit) {
        const swap = enter;
        enter = exit;
        exit = swap;
      }
      if (enter > near) near = enter;
      if (exit < far) far = exit;
      if (near > far) return null;
    }
    if (far < 0) return null;
    return near <= 0 ? far : near;
  }

  blocksCamera(object, truck) {
    let node = object;
    while (node) {
      if (node === truck.object || node === truck.tracers) return false;
      node = node.parent;
    }
    if (!object.visible || !object.isMesh) return false;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    return !(material?.transparent && material.depthWrite === false && material.opacity < 0.25);
  }

  keepAboveGround(distance) {
    const minY = terrainHeight(this.desired.x, this.desired.z) + EYE_CLEARANCE;
    if (this.desired.y >= minY) return;

    const rise = (minY - this.targetLook.y) / Math.max(distance, 0.001);
    this.pitch = clamp(Math.max(this.pitch, Math.asin(clamp(rise, -1, 1))), MIN_PITCH, MAX_PITCH);
    this.placeOrbit(distance);

    const lifted = terrainHeight(this.desired.x, this.desired.z) + EYE_CLEARANCE;
    if (this.desired.y < lifted) this.desired.y = lifted;
  }

  liftEye() {
    const minY = terrainHeight(this.camera.position.x, this.camera.position.z) + EYE_CLEARANCE;
    if (this.camera.position.y < minY) this.camera.position.y = minY;
  }

  applyDrag(drag, dx, dy) {
    // Cockpit view is a fixed windscreen mount — no orbit / look.
    if (this.displayMode === 'cockpit') return;
    if (this.onFoot && this.review === 'follow') {
      if (drag.button !== 0 || drag.shift) return;
      this.onLook?.(dx, dy);
      return;
    }
    if (drag.button === 2) return;
    if (this.mode === 'first') {
      if (drag.button !== 0 || drag.shift) return;
      this.lookYaw = clamp(this.lookYaw - dx * ORBIT_SPEED, -FIRST_YAW_LIMIT, FIRST_YAW_LIMIT);
      this.lookPitch = clamp(this.lookPitch - dy * ORBIT_SPEED, FIRST_PITCH_MIN, FIRST_PITCH_MAX);
      return;
    }
    if (drag.button === 0 && !drag.shift) {
      if (!drag.chaseLatched) {
        drag.chaseLatched = true;
        this.chaseYaw = wrapAngle(this.yaw - (this.truckHeading + Math.PI));
      }
      this.chaseYaw = wrapAngle(this.chaseYaw - dx * ORBIT_SPEED);
      this.pitch = clamp(this.pitch - dy * ORBIT_SPEED, MIN_PITCH, MAX_PITCH);
      return;
    }
    this.pan(dx, dy);
  }

  pan(dx, dy) {
    const scale = this.distance * 0.0018;
    this.right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.camUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.panWorld.copy(this.right).multiplyScalar(-dx * scale).addScaledVector(this.camUp, dy * scale);
    this.panLocal.copy(this.panWorld).applyQuaternion(this.truckInverse);
    this.pivot.add(this.panLocal);
    this.pivot.x = clamp(this.pivot.x, -4, 4);
    this.pivot.y = clamp(this.pivot.y, 0.15, 5);
    this.pivot.z = clamp(this.pivot.z, -4.5, 5);
  }

  aim() {
    this.camera.up.copy(WORLD_UP);
    this.camera.lookAt(this.look);
  }
}
