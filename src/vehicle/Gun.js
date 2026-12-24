import * as THREE from 'three';
import { noteRangeShot } from '../world/fortSableRange.js';
import {
  buildCollision,
  resolveCollision,
  isMovableCollision,
  handleMovableHit,
  movableStopResult,
  materialRegistry,
  simulationEventLogger,
  impactEffectManager,
} from '../ballistics/index.js';
import { impactSoundFor, MATERIAL_IMPACT_SOUNDS } from '../combat/index.js';
import { audioMixer } from '../audio/AudioMixer.js';
import { downAction } from '../input/KeyBindingsRuntime.js';
import { perfSetGunFrame } from '../systems/PerfStats.js';

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();
const _world = new THREE.Vector3();
const _localDir = new THREE.Vector3();
const _invParent = new THREE.Matrix4();
const _ray = new THREE.Raycaster();
const _normal = new THREE.Vector3();
const _bounce = new THREE.Vector3();
/** Ignore only true start-inside numerical hits. */
const NEAR_START = 0.08;
/** Sub-step cast length so 700 m/s rounds cannot tunnel thin props in one frame. */
const CAST_STEP = 0.75;
/**
 * Only mesh-test the truck hull when the round is near the chassis.
 * Outside this radius, world Rapier casts alone are enough.
 */
const HULL_TEST_RADIUS = 14;
const HULL_TEST_RADIUS_SQ = HULL_TEST_RADIUS * HULL_TEST_RADIUS;

/** Horizontal ballistic range before despawn (metres). */
const RANGE = 1000;
const MUZZLE_SPEED = 700;
const GRAVITY = 9.81;
const BURST = 5;
const BURST_GAP = 0.06;
const TRACER_LENGTH = 12;
/** Fallback ricochet knobs when a profile omits them. */
const RICOCHET_SPEED_KEEP = 0.3;
const RICOCHET_SPREAD = 0.65;
const MAX_BOUNCES = 3;
/** Elevation (muzzle up) and depression (muzzle down) limits. */
const PITCH_ELEVATION = Math.PI / 4; // 45°
const PITCH_DEPRESSION = (8 * Math.PI) / 180; // 8°
const YAW_SPEED = Math.PI / 5.2;
const PITCH_SPEED = Math.PI / 5.2;
const AIM_SMOOTH = 6.5;
const GUN_SOUND = `${import.meta.env.BASE_URL}sounds/Effects/gun1.mp3`;

/** Gun, impact, and empty-magazine sounds loaded with the truck. */
export function gunSoundUrls(combatant = null) {
  const urls = [GUN_SOUND, ...new Set(Object.values(MATERIAL_IMPACT_SOUNDS))];
  const emptyUrl = combatant?.selectedWeapon?.emptyAmmoSound;
  if (emptyUrl) urls.push(emptyUrl);
  return urls;
}
const SOUND_FADE = 0.05;

const Z_AXIS = new THREE.Vector3(0, 0, 1);

function tracerGeometry() {
  const geometry = new THREE.CylinderGeometry(0.07, 0.02, TRACER_LENGTH, 6, 1, true);
  geometry.translate(0, TRACER_LENGTH / 2, 0);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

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

function wrapAngle(value) {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

export class Gun {
  constructor(parent, physics) {
    this.parent = parent;
    this.physics = physics;
    this.muzzle = null;
    /** @type {THREE.Object3D | null} Yaw group (gimbal + pitch). */
    this.pivot = null;
    /** @type {THREE.Object3D | null} Pitch group (barrel + mag). */
    this.pitchPivot = null;
    /** @type {THREE.Object3D | null} Static base mesh. */
    this.base = null;
    this.aimYaw = 0;
    this.aimPitch = 0;
    this.smoothYaw = 0;
    this.smoothPitch = 0;
    this.localAim = new THREE.Vector3(0, 0, 1);
    this.queue = 0;
    this.gap = 0;
    this.rounds = [];
    this.pool = [];
    this.origin = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.step = new THREE.Vector3();
    this.next = new THREE.Vector3();
    this.flight = new THREE.Vector3();
    this.flat = new THREE.Vector3();
    this.impactPoint = new THREE.Vector3();
    this.geometry = tracerGeometry();
    this.material = new THREE.MeshBasicMaterial({
      color: 0xff3a14,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 6),
      new THREE.MeshBasicMaterial({
        color: 0xfff0c2,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.flash.visible = false;
    this.flashLife = 0;
    this.parent.add(this.flash);
    this.audio = null;
    this.gunBuffer = null;
    /** @type {Map<string, AudioBuffer>} URL → decoded buffer */
    this.soundBuffers = new Map();
    /** materialId → URL for the default BMG bank (loaded at start). */
    this.impactUrls = { ...MATERIAL_IMPACT_SOUNDS };
    this.shotSource = null;
    this.shotGain = null;
    /** @type {THREE.AnimationMixer | null} */
    this.mixer = null;
    /** @type {THREE.Object3D | null} */
    this.gunRoot = null;
    /** @type {THREE.Object3D | null} */
    this.vehicleModel = null;
    /** Visual hull meshes (gun parts excluded) for self-hit tests. */
    this.hullMeshes = [];
    /** True after vehicleModel world matrices were refreshed this gun update. */
    this._hullMatrixFresh = false;
    /** Reused Rapier ray (origin/dir mutated in place). */
    this._rapierRay = null;
    /** Scratch hit records — normals must be copied by callers before the next cast. */
    this._worldHit = { toi: 0, body: null, self: false, normal: new THREE.Vector3() };
    this._hullHit = { toi: 0, body: null, self: true, normal: new THREE.Vector3() };
    this.perfResolveHits = 0;
    this.perfHullCasts = 0;
    this.perfWorldCasts = 0;
    this.registry = materialRegistry;
    this.events = simulationEventLogger;
    this.effects = impactEffectManager;
    /** @type {import('../combat/Combatant.js').Combatant | null} */
    this.combatant = null;
  }

  async loadSound(report = async () => {}) {
    try {
      this.audio = audioMixer.ensure();
      await report('Loading gun sounds…');
      const urls = gunSoundUrls(this.combatant);
      const buffers = await Promise.all(urls.map((url) => this.loadBuffer(url)));
      this.gunBuffer = buffers[0] ?? null;
    } catch {
      this.gunBuffer = null;
    }
  }

  async loadBuffer(url, report = async () => {}) {
    if (!url || this.soundBuffers.has(url)) return this.soundBuffers.get(url) || null;
    try {
      await report(`Loading sound: ${String(url).split('/').pop()}`);
      const buffer = await audioMixer.decodeUrl(url);
      this.soundBuffers.set(url, buffer);
      return buffer;
    } catch {
      return null;
    }
  }

  playBuffer(buffer, volume = 0.85) {
    if (!buffer) return;
    audioMixer.playBuffer(buffer, 'effects', { volume });
  }

  /** Play a material hit sound by id, using the round's bullet type URLs when present. */
  playImpactSound(soundId, bulletType = null) {
    if (!soundId) return;
    const url = impactSoundFor(bulletType, soundId)
      || this.impactUrls[soundId]
      || null;
    if (!url) return;
    const buffer = this.soundBuffers.get(url);
    if (buffer) this.playBuffer(buffer);
  }

  /** Dry-fire click for the selected weapon (or provided URL). */
  playEmptyClick(url = null) {
    const soundUrl = url || this.combatant?.selectedWeapon?.emptyAmmoSound;
    if (!soundUrl) return;
    const buffer = this.soundBuffers.get(soundUrl);
    if (buffer) {
      this.playBuffer(buffer, 0.9);
      return;
    }
    this.loadBuffer(soundUrl).then((decoded) => {
      if (decoded) this.playBuffer(decoded, 0.9);
    });
  }

  startSound() {
    if (!this.gunBuffer) return;
    audioMixer.resume();
    this.stopSound();
    const context = audioMixer.ensure();
    const gain = context.createGain();
    const now = context.currentTime;
    gain.gain.setValueAtTime(1, now);
    gain.connect(audioMixer.busNode('effects'));
    const source = context.createBufferSource();
    source.buffer = this.gunBuffer;
    source.connect(gain);
    source.start();
    this.shotSource = source;
    this.shotGain = gain;
    this.audio = context;
    source.onended = () => {
      if (this.shotSource !== source) return;
      this.shotSource = null;
      this.shotGain = null;
    };
  }

  stopSound() {
    const source = this.shotSource;
    const gain = this.shotGain;
    if (!source || !gain) return;
    this.shotSource = null;
    this.shotGain = null;
    const context = audioMixer.context || this.audio;
    if (!context) {
      try { source.stop(); } catch { source.disconnect(); }
      return;
    }
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + SOUND_FADE);
    try {
      source.stop(now + SOUND_FADE);
    } catch {
      source.disconnect();
    }
  }

  /**
   * Rig the roof gun for aiming and use the whole vehicle for hull checks.
   * Hierarchy:
   *   GUN1_BASE (static)
   *   GUN_YAW → GIMBAL + GUN_PITCH → GUN_1 + MAGAZINE_1
   */
  mount(model, assembly = model) {
    model.updateWorldMatrix(true, true);

    const base = findNamed(assembly, 'GUN1_BASE') || findNamed(assembly, 'GUN_1_BASE');
    const gimbal = findNamed(assembly, 'GIMBAL') || findNamed(assembly, 'GUN_1_GIMBAL')
      || findNamed(assembly, 'GUN!_1_GIMBAL');
    const barrel = findNamed(assembly, 'GUN_1') || findNamed(assembly, 'GUN1');
    const mag = findNamed(assembly, 'MAGAZINE_1') || findNamed(assembly, 'GUN_1_MAG');

    if (!base) throw new Error('Gun model is missing GUN1_BASE.');
    if (!gimbal) throw new Error('Gun model is missing GIMBAL.');
    if (!barrel) throw new Error('Gun model is missing GUN_1.');

    if (gimbal.name === 'GUN!_1_GIMBAL') gimbal.name = 'GUN_1_GIMBAL';

    this.base = base;
    this.gunRoot = barrel;

    // Yaw pivot at the static base centre — swap-out reference.
    _box.setFromObject(base).getCenter(_world);
    const host = base.parent || model;
    host.worldToLocal(_world);

    const yaw = new THREE.Group();
    yaw.name = 'GUN_YAW';
    yaw.rotation.order = 'YXZ';
    yaw.position.copy(_world);
    host.add(yaw);
    yaw.attach(gimbal);

    // Pitch pivot at the gimbal centre; barrel + mag elevate here.
    yaw.updateMatrixWorld(true);
    _box.setFromObject(gimbal).getCenter(_world);
    yaw.worldToLocal(_world);

    const pitch = new THREE.Group();
    pitch.name = 'GUN_PITCH';
    pitch.rotation.order = 'YXZ';
    pitch.position.copy(_world);
    yaw.add(pitch);
    pitch.attach(barrel);
    if (mag) pitch.attach(mag);

    // Authored spawn empty — keep world pose, then parent so it tracks pitch/yaw.
    let muzzle = findNamed(assembly, 'MUZZLE_POINT')
      || findNamed(assembly, 'GUN_MUZZLE')
      || findNamed(assembly, 'GUN1_MUZZLE');
    if (muzzle) {
      pitch.attach(muzzle);
    } else {
      muzzle = this.createMuzzleMarker(barrel, gimbal);
      pitch.attach(muzzle);
    }
    this.muzzle = muzzle;
    this.pivot = yaw;
    this.pitchPivot = pitch;
    this.localAim.set(0, 0, 1);
    this.mixer = null;
    this.vehicleModel = model;
    this.rebuildHullMeshes();
  }

  /** Collect body meshes so depressed fire can stop on the truck, not the chassis cuboid. */
  rebuildHullMeshes() {
    this.hullMeshes = [];
    if (!this.vehicleModel) return;
    const skip = new Set();
    for (const part of [this.base, this.pivot, this.pitchPivot, this.muzzle, this.gunRoot]) {
      if (!part) continue;
      part.traverse((child) => {
        if (child.isMesh) skip.add(child);
      });
    }
    this.vehicleModel.traverse((child) => {
      if (child.isMesh && !skip.has(child) && child.visible) this.hullMeshes.push(child);
    });
  }

  /** Place a muzzle marker at the far tip of the barrel mesh. */
  createMuzzleMarker(gunMesh, gimbal) {
    const marker = new THREE.Object3D();
    marker.name = 'GUN_MUZZLE';
    gunMesh.updateWorldMatrix(true, true);
    _box.setFromObject(gunMesh);
    _box.getSize(_size);
    _box.getCenter(_center);

    const axis = _size.x >= _size.y && _size.x >= _size.z
      ? 'x'
      : _size.z >= _size.y ? 'z' : 'y';
    const half = _size[axis] * 0.5;
    const a = _center.clone();
    const b = _center.clone();
    a[axis] += half;
    b[axis] -= half;

    let best = a;
    if (gimbal) {
      const g = new THREE.Box3().setFromObject(gimbal).getCenter(new THREE.Vector3());
      best = a.distanceToSquared(g) >= b.distanceToSquared(g) ? a : b;
    }
    gunMesh.worldToLocal(best);
    marker.position.copy(best);
    return marker;
  }

  traverse(dt, input) {
    if (!this.pivot || !input) return;
    if (downAction(input, 'aimLeft')) this.aimYaw += YAW_SPEED * dt;
    if (downAction(input, 'aimRight')) this.aimYaw -= YAW_SPEED * dt;
    if (downAction(input, 'aimUp')) this.aimPitch -= PITCH_SPEED * dt;
    if (downAction(input, 'aimDown')) this.aimPitch += PITCH_SPEED * dt;

    this.aimYaw = wrapAngle(this.aimYaw);
    // +pitch tips the muzzle down (depression); -pitch elevates.
    this.aimPitch = Math.min(PITCH_DEPRESSION, Math.max(-PITCH_ELEVATION, this.aimPitch));

    const glide = 1 - Math.exp(-AIM_SMOOTH * dt);
    this.smoothYaw = wrapAngle(this.smoothYaw + wrapAngle(this.aimYaw - this.smoothYaw) * glide);
    this.smoothPitch += (this.aimPitch - this.smoothPitch) * glide;

    this.pivot.rotation.set(0, this.smoothYaw, 0);
    if (this.pitchPivot) {
      this.pitchPivot.rotation.set(this.smoothPitch, 0, 0);
    }
  }

  /**
   * Point the gun at a saved aim with no glide.
   * @param {number} yaw
   * @param {number} pitch
   */
  setAim(yaw, pitch) {
    this.aimYaw = wrapAngle(yaw);
    this.aimPitch = Math.min(PITCH_DEPRESSION, Math.max(-PITCH_ELEVATION, pitch));
    this.smoothYaw = this.aimYaw;
    this.smoothPitch = this.aimPitch;
    if (this.pivot) this.pivot.rotation.set(0, this.smoothYaw, 0);
    if (this.pitchPivot) this.pitchPivot.rotation.set(this.smoothPitch, 0, 0);
  }

  pull() {
    if (!this.muzzle || this.queue > 0) return;
    const weapon = this.combatant?.selectedWeapon;
    if (weapon && !weapon.canFire()) {
      this.playEmptyClick(weapon.emptyAmmoSound);
      return;
    }
    this.queue = BURST;
    this.gap = 0;
    this.startSound();
  }

  update(dt, truckBody, input) {
    if (this.mixer) this.mixer.update(dt);
    this.traverse(dt, input);
    // One hull matrix refresh shared by every cast chunk / round this frame.
    this._hullMatrixFresh = false;
    this.perfResolveHits = 0;
    this.perfHullCasts = 0;
    this.perfWorldCasts = 0;
    if (this.queue > 0) {
      this.gap -= dt;
      if (this.gap <= 0) {
        const fired = this.spawn(truckBody);
        this.queue -= 1;
        this.gap = BURST_GAP;
        if (!fired || this.queue === 0) {
          this.queue = 0;
          this.stopSound();
        }
      }
    }

    if (this.flashLife > 0) {
      this.flashLife -= dt;
      this.flash.visible = this.flashLife > 0;
      this.flash.material.opacity = Math.max(this.flashLife / 0.05, 0);
    }

    for (let index = this.rounds.length - 1; index >= 0; index -= 1) {
      const round = this.rounds[index];
      if (round.dead || !this.advance(round, dt, truckBody)) this.release(index);
    }
    perfSetGunFrame({
      rounds: this.rounds.length,
      resolveHits: this.perfResolveHits,
      hullCasts: this.perfHullCasts,
      worldCasts: this.perfWorldCasts,
    });
  }

  advance(round, dt, truckBody) {
    this.step.copy(round.velocity).multiplyScalar(dt);
    this.step.y -= GRAVITY * 0.5 * dt * dt;
    const segment = this.step.length();
    if (segment > 1e-5) {
      this.flight.copy(this.step).multiplyScalar(1 / segment);
      let traveled = 0;
      while (traveled < segment - 1e-6) {
        const chunk = Math.min(CAST_STEP, segment - traveled);
        const hit = this.resolveHit(round.position, this.flight, chunk, truckBody, round.ignore);
        if (hit && hit.toi <= chunk) {
          const flown = round.position.distanceTo(round.origin) + hit.toi;
          if (flown < NEAR_START) {
            round.position.addScaledVector(this.flight, hit.toi + 0.04);
            traveled += hit.toi + 0.04;
            continue;
          }
          round.position.addScaledVector(this.flight, hit.toi);
          return this.applyMaterialHit(round, hit);
        }
        round.position.addScaledVector(this.flight, chunk);
        traveled += chunk;
      }
    }

    round.velocity.y -= GRAVITY * dt;
    this.flat.copy(round.position).sub(round.origin);
    this.flat.y = 0;
    this.placeTracer(round);
    return this.flat.length() < RANGE && round.position.y > round.origin.y - 80;
  }

  /**
   * Classify hit material, honour movable stop priority, ricochet or terminate.
   * @returns {boolean} true if the round stays alive
   */
  applyMaterialHit(round, hit) {
    const collision = buildCollision(hit, round.position.clone().addScaledVector(this.flight, -hit.toi), this.flight, {
      registry: this.registry,
      movableHint: isMovableCollision(null, hit.body),
    });
    // Point is already at the face after advance; rebuild with accurate origin.
    collision.point.copy(round.position);
    collision.movable = isMovableCollision(collision, hit.body)
      || collision.tags.has('movable');

    if (collision.movable) {
      handleMovableHit(hit.body, this.flight);
      const result = movableStopResult(collision);
      this.finishCollision(round, collision, result);
      return false;
    }

    const result = resolveCollision(collision, {
      bounces: round.bounces || 0,
      maxBounces: MAX_BOUNCES,
      speed: round.velocity.length(),
      bulletTags: round.bulletType?.tags || [],
    });

    if (result.action === 'ricochet') {
      if (!this.bounceOff(round, hit, result)) {
        this.finishCollision(round, collision, { ...result, action: 'stop' });
        return false;
      }
      this.logCollision(collision, result);
      this.effects?.spawn(result.effectId, collision.point, collision.normal);
      this.placeTracer(round);
      return true;
    }

    this.finishCollision(round, collision, result);
    return false;
  }

  finishCollision(round, collision, result) {
    this.logCollision(collision, result);
    this.effects?.spawn(result.effectId, collision.point, collision.normal);
    if (result.playSound) this.playImpactSound(result.soundId, round.bulletType);
    this.placeTracer(round);
  }

  logCollision(collision, result) {
    this.events?.log({
      type: 'collision',
      materialId: result.materialId || collision.materialId,
      action: result.action,
      movable: !!result.movable || !!collision.movable,
      deformation: result.deformation,
      effectId: result.effectId,
      self: !!collision.self,
      point: {
        x: collision.point.x,
        y: collision.point.y,
        z: collision.point.z,
      },
    });
  }

  /** Reflect off a solid using material profile knobs. */
  bounceOff(round, hit, profile = null) {
    const speed = round.velocity.length();
    if (speed < 40) return false;

    _normal.copy(hit.normal || _world.set(0, 1, 0));
    if (_normal.lengthSq() < 1e-8) _normal.set(0, 1, 0);
    _normal.normalize();
    this.flight.copy(round.velocity).normalize();
    if (_normal.dot(this.flight) > 0) _normal.negate();

    const approach = this.flight.dot(_normal);
    _bounce.copy(this.flight).addScaledVector(_normal, -2 * approach);
    const spread = profile?.spread ?? RICOCHET_SPREAD;
    _bounce.x += (Math.random() - 0.5) * spread;
    _bounce.y += Math.random() * spread * 0.85;
    _bounce.z += (Math.random() - 0.5) * spread;
    if (_bounce.dot(_normal) < 0.2) {
      _bounce.addScaledVector(_normal, 0.2 - _bounce.dot(_normal));
    }
    if (_bounce.lengthSq() < 1e-8) return false;
    _bounce.normalize();

    const keep = profile?.speedKeep ?? RICOCHET_SPEED_KEEP;
    round.velocity.copy(_bounce).multiplyScalar(speed * keep);
    round.position.addScaledVector(_normal, 0.08);
    round.bounces = (round.bounces || 0) + (profile?.bounceCost ?? 1);
    if (profile?.playSound) this.playImpactSound(profile.soundId, round.bulletType);
    return true;
  }

  /**
   * World physics hits, ignoring the truck chassis cuboid (it covers the gun).
   * Self-hits use the visual hull meshes instead (only when near the truck).
   */
  resolveHit(origin, direction, distance, truckBody = null, ignore = null) {
    this.perfResolveHits += 1;
    const worldHit = this.cast(origin, direction, distance, truckBody, ignore);
    const hullHit = this.nearTruckHull(origin, truckBody)
      ? this.castHull(origin, direction, distance)
      : null;
    if (!worldHit) return hullHit;
    if (!hullHit) return worldHit;
    return hullHit.toi <= worldHit.toi ? hullHit : worldHit;
  }

  /**
   * @param {{ x: number, y: number, z: number }} origin
   * @param {{ translation?: () => { x: number, y: number, z: number } } | null} truckBody
   */
  nearTruckHull(origin, truckBody) {
    if (!this.hullMeshes.length) return false;
    if (!truckBody || typeof truckBody.translation !== 'function') return true;
    const at = truckBody.translation();
    const dx = origin.x - at.x;
    const dy = origin.y - at.y;
    const dz = origin.z - at.z;
    return dx * dx + dy * dy + dz * dz <= HULL_TEST_RADIUS_SQ;
  }

  ensureHullMatrix() {
    if (this._hullMatrixFresh) return;
    this.vehicleModel?.updateWorldMatrix(true, true);
    this._hullMatrixFresh = true;
  }

  /** Mesh ray against the truck body (gun meshes excluded). */
  castHull(origin, direction, distance) {
    if (!this.hullMeshes.length) return null;
    this.perfHullCasts += 1;
    this.ensureHullMatrix();
    _ray.near = 0;
    _ray.far = distance;
    _ray.set(origin, direction);
    const hits = _ray.intersectObjects(this.hullMeshes, false);
    for (const hit of hits) {
      if (hit.distance < NEAR_START || hit.distance > distance) continue;
      if (hit.face) {
        _normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
      } else if (hit.normal) {
        _normal.copy(hit.normal).normalize();
      } else {
        _normal.set(0, 1, 0);
      }
      if (_normal.dot(direction) > 0) _normal.negate();
      const out = this._hullHit;
      out.toi = hit.distance;
      out.body = null;
      out.self = true;
      out.normal.copy(_normal);
      return out;
    }
    return null;
  }

  cast(origin, direction, distance, excludeBody = null, ignore = null) {
    this.perfWorldCasts += 1;
    const { RAPIER, world } = this.physics;
    const filter = ignore?.size
      ? (collider) => {
        const body = collider?.parent?.() ?? null;
        return !(body && ignore.has(body.handle));
      }
      : undefined;
    let ray = this._rapierRay;
    if (!ray) {
      ray = new RAPIER.Ray(
        { x: origin.x, y: origin.y, z: origin.z },
        { x: direction.x, y: direction.y, z: direction.z },
      );
      this._rapierRay = ray;
    } else {
      const o = ray.origin;
      const d = ray.dir;
      o.x = origin.x;
      o.y = origin.y;
      o.z = origin.z;
      d.x = direction.x;
      d.y = direction.y;
      d.z = direction.z;
    }
    let hit = null;
    let normal = null;
    if (typeof world.castRayAndGetNormal === 'function') {
      hit = world.castRayAndGetNormal(
        ray,
        distance,
        true,
        undefined,
        undefined,
        undefined,
        excludeBody || undefined,
        filter,
      );
      if (hit?.normal) normal = hit.normal;
    } else {
      hit = world.castRay(
        ray,
        distance,
        true,
        undefined,
        undefined,
        undefined,
        excludeBody || undefined,
        filter,
      );
    }
    if (!hit) return null;
    const collider = typeof hit.collider?.parent === 'function'
      ? hit.collider
      : world.getCollider(hit.colliderHandle ?? hit.collider);
    const body = collider?.parent?.() ?? null;
    const out = this._worldHit;
    out.toi = hit.timeOfImpact;
    out.body = body;
    out.self = false;
    if (normal) {
      out.normal.set(normal.x, normal.y, normal.z);
      if (out.normal.dot(direction) > 0) out.normal.negate();
    } else {
      out.normal.copy(direction).multiplyScalar(-1);
    }
    return out;
  }

  /**
   * Aim from yaw + elevation relative to the truck's horizontal plane.
   */
  readAim(originOut, dirOut) {
    if (!this.pivot || !this.muzzle) return false;
    const model = this.pivot.parent;
    if (!model) return false;
    model.updateWorldMatrix(true, true);
    this.muzzle.getWorldPosition(originOut);

    const yaw = this.pivot.rotation.y;
    const elev = -(this.pitchPivot?.rotation.x ?? 0);

    dirOut.set(Math.sin(yaw), 0, Math.cos(yaw));
    dirOut.transformDirection(model.matrixWorld);
    dirOut.y = 0;
    if (dirOut.lengthSq() < 1e-6) dirOut.set(0, 0, 1);
    dirOut.normalize();

    const cos = Math.cos(elev);
    const sin = Math.sin(elev);
    dirOut.x *= cos;
    dirOut.z *= cos;
    dirOut.y = sin;
    dirOut.normalize();
    // Slight clearance past the muzzle empty so the round clears the barrel mesh.
    originOut.addScaledVector(dirOut, 0.05);
    return true;
  }

  /**
   * Cheap HUD aim: one world ray along the muzzle axis (no gravity / sub-steps).
   * @returns {{ point: THREE.Vector3 } | null}
   */
  aimPoint(truckBody) {
    if (!this.readAim(this.origin, this.direction)) return null;
    const hit = this.cast(this.origin, this.direction, RANGE, truckBody, null);
    const dist = hit && hit.toi >= NEAR_START ? hit.toi : RANGE;
    this.impactPoint.copy(this.origin).addScaledVector(this.direction, dist);
    return { point: this.impactPoint };
  }

  /** Tracers/flash live under the truck group — convert world → local. */
  setParentLocalPosition(object, worldPos) {
    object.position.copy(worldPos);
    this.parent.updateMatrixWorld(true);
    this.parent.worldToLocal(object.position);
  }

  placeTracer(round) {
    this.flight.copy(round.velocity);
    if (this.flight.lengthSq() < 1e-6) {
      this.flight.copy(round.position).sub(round.origin);
    }
    if (this.flight.lengthSq() < 1e-6) this.flight.set(0, 0, 1);
    this.flight.normalize();
    const flown = Math.max(round.position.distanceTo(round.origin), 0.15);
    const length = Math.min(TRACER_LENGTH, flown);
    round.mesh.scale.z = length / TRACER_LENGTH;

    this.parent.updateMatrixWorld(true);
    _invParent.copy(this.parent.matrixWorld).invert();
    _localDir.copy(this.flight).transformDirection(_invParent).normalize();
    if (_localDir.lengthSq() < 1e-8) _localDir.set(0, 0, 1);
    round.mesh.quaternion.setFromUnitVectors(Z_AXIS, _localDir);

    _world.copy(round.position).addScaledVector(this.flight, -length);
    this.setParentLocalPosition(round.mesh, _world);
  }

  /**
   * Spawn one round if the selected weapon has ammo.
   * @returns {boolean} true when a projectile was created
   */
  spawn(truckBody = null) {
    if (!this.readAim(this.origin, this.direction)) return false;

    const weapon = this.combatant?.selectedWeapon || null;
    if (weapon) {
      if (!weapon.canFire() || weapon.tryConsume(1) !== 1) {
        this.playEmptyClick(weapon.emptyAmmoSound);
        this.stopSound();
        return false;
      }
    }

    const mesh = this.pool.pop() || new THREE.Mesh(this.geometry, this.material);
    mesh.visible = true;
    mesh.scale.set(1, 1, 1);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (!mesh.parent) this.parent.add(mesh);

    this.setParentLocalPosition(this.flash, this.origin);
    this.flashLife = 0.05;
    this.flash.visible = true;

    const round = {
      mesh,
      origin: this.origin.clone(),
      position: this.origin.clone(),
      velocity: this.direction.clone().multiplyScalar(MUZZLE_SPEED),
      dead: false,
      bounces: 0,
      ignore: new Set(),
      bulletType: weapon?.bulletType || null,
    };

    // Depressed into the truck — ricochet off the visual hull instead of dying on the chassis box.
    const block = this.resolveHit(round.position, this.direction, 4, truckBody, round.ignore);
    if (block?.self && block.toi > NEAR_START && block.toi < 4) {
      round.position.addScaledVector(this.direction, block.toi);
      this.bounceOff(round, block);
      this.placeTracer(round);
      this.rounds.push(round);
      noteRangeShot();
      return true;
    }

    this.placeTracer(round);
    this.rounds.push(round);
    noteRangeShot();
    return true;
  }

  release(index) {
    const [round] = this.rounds.splice(index, 1);
    round.mesh.visible = false;
    this.pool.push(round.mesh);
  }
}
