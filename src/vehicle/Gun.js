import * as THREE from 'three';
import { isDummyHandle, swingDummy } from '../world/dummyTargets.js';
import { noteRangeHit, noteRangeShot } from '../world/fortSableRange.js';
import { isMovableHandle, knockMovable } from '../world/movable.js';

const RANGE = 800;
const MUZZLE_SPEED = 700;
const GRAVITY = 9.81;
const BURST = 5;
const BURST_GAP = 0.06;
const TRACER_LENGTH = 12;
const YAW_LIMIT = Math.PI / 2;
const PITCH_LIMIT = Math.PI / 6;
const YAW_SPEED = Math.PI / 5.2;
const PITCH_SPEED = Math.PI / 5.2;
const AIM_SMOOTH = 6.5;
const GUN_SOUND = `${import.meta.env.BASE_URL}sounds/gun1.mp3`;
const RICOCHET_SOUND = `${import.meta.env.BASE_URL}sounds/ricochet1.mp3`;
const SOUND_FADE = 0.05;

const Z_AXIS = new THREE.Vector3(0, 0, 1);

function tracerGeometry() {
  const geometry = new THREE.CylinderGeometry(0.07, 0.02, TRACER_LENGTH, 6, 1, true);
  geometry.translate(0, TRACER_LENGTH / 2, 0);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

export class Gun {
  constructor(parent, physics) {
    this.parent = parent;
    this.physics = physics;
    this.muzzle = null;
    this.pivot = null;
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
    this.predictPos = new THREE.Vector3();
    this.predictVel = new THREE.Vector3();
    this.predictStep = new THREE.Vector3();
    this.predictDir = new THREE.Vector3();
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
    this.ricochetBuffer = null;
    this.shotSource = null;
    this.shotGain = null;
  }

  async loadSound(report = async () => {}) {
    try {
      const context = new AudioContext();
      this.audio = context;
      await report('Loading sound: gun1.mp3');
      const gunResponse = await fetch(GUN_SOUND);
      if (gunResponse.ok) {
        this.gunBuffer = await context.decodeAudioData(await gunResponse.arrayBuffer());
      }
      await report('Loading sound: ricochet1.mp3');
      const ricochetResponse = await fetch(RICOCHET_SOUND);
      if (ricochetResponse.ok) {
        this.ricochetBuffer = await context.decodeAudioData(await ricochetResponse.arrayBuffer());
      }
    } catch {
      this.gunBuffer = null;
      this.ricochetBuffer = null;
    }
  }

  playRicochet() {
    if (!this.audio || !this.ricochetBuffer) return;
    if (this.audio.state === 'suspended') this.audio.resume();
    const gain = this.audio.createGain();
    gain.gain.value = 0.85;
    gain.connect(this.audio.destination);
    const source = this.audio.createBufferSource();
    source.buffer = this.ricochetBuffer;
    source.connect(gain);
    source.start();
  }

  startSound() {
    if (!this.audio || !this.gunBuffer) return;
    if (this.audio.state === 'suspended') this.audio.resume();
    this.stopSound();
    const gain = this.audio.createGain();
    const now = this.audio.currentTime;
    gain.gain.setValueAtTime(1, now);
    gain.connect(this.audio.destination);
    const source = this.audio.createBufferSource();
    source.buffer = this.gunBuffer;
    source.connect(gain);
    source.start();
    this.shotSource = source;
    this.shotGain = gain;
    source.onended = () => {
      if (this.shotSource !== source) return;
      this.shotSource = null;
      this.shotGain = null;
    };
  }

  stopSound() {
    const source = this.shotSource;
    const gain = this.shotGain;
    if (!source || !gain || !this.audio) return;
    this.shotSource = null;
    this.shotGain = null;
    const now = this.audio.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + SOUND_FADE);
    try {
      source.stop(now + SOUND_FADE);
    } catch {
      source.disconnect();
    }
  }

  mount(model) {
    const muzzle = model.getObjectByName('GUN_MUZZLE') || model.getObjectByName('GUN1_MUZZLE');
    const gun = model.getObjectByName('GUN_1') || model.getObjectByName('GUN1');
    if (!muzzle) throw new Error('Truck model is missing GUN1_MUZZLE.');
    if (!gun) throw new Error('Truck model is missing GUN_1.');
    this.muzzle = muzzle;

    model.updateWorldMatrix(true, true);
    const center = new THREE.Box3().setFromObject(gun).getCenter(new THREE.Vector3());
    model.worldToLocal(center);

    const pivot = new THREE.Group();
    pivot.name = 'GUN_AIM';
    pivot.rotation.order = 'YXZ';
    pivot.position.copy(center);
    model.add(pivot);
    pivot.attach(gun);
    pivot.attach(muzzle);
    this.pivot = pivot;
    this.localAim.set(0, 0, 1);
  }

  traverse(dt, input) {
    if (!this.pivot || !input) return;
    if (input.down('ArrowLeft')) this.aimYaw += YAW_SPEED * dt;
    if (input.down('ArrowRight')) this.aimYaw -= YAW_SPEED * dt;
    if (input.down('ArrowUp')) this.aimPitch -= PITCH_SPEED * dt;
    if (input.down('ArrowDown')) this.aimPitch += PITCH_SPEED * dt;
    this.aimYaw = Math.min(YAW_LIMIT, Math.max(-YAW_LIMIT, this.aimYaw));
    this.aimPitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, this.aimPitch));
    const glide = 1 - Math.exp(-AIM_SMOOTH * dt);
    this.smoothYaw += (this.aimYaw - this.smoothYaw) * glide;
    this.smoothPitch += (this.aimPitch - this.smoothPitch) * glide;
    this.pivot.rotation.z = 0;
    this.pivot.rotation.y = this.smoothYaw;
    this.pivot.rotation.x = this.smoothPitch;
  }

  pull() {
    if (!this.muzzle || this.queue > 0) return;
    this.queue = BURST;
    this.gap = 0;
    this.startSound();
  }

  update(dt, truckBody, input) {
    this.traverse(dt, input);
    if (this.queue > 0) {
      this.gap -= dt;
      if (this.gap <= 0) {
        this.spawn();
        this.queue -= 1;
        this.gap = BURST_GAP;
        if (this.queue === 0) this.stopSound();
      }
    }

    if (this.flashLife > 0) {
      this.flashLife -= dt;
      this.flash.visible = this.flashLife > 0;
      this.flash.material.opacity = Math.max(this.flashLife / 0.05, 0);
    }

    for (let index = this.rounds.length - 1; index >= 0; index -= 1) {
      if (!this.advance(this.rounds[index], dt, truckBody)) this.release(index);
    }
  }

  advance(round, dt, truckBody) {
    this.step.copy(round.velocity).multiplyScalar(dt);
    this.step.y -= GRAVITY * 0.5 * dt * dt;
    this.next.copy(round.position).add(this.step);

    const segment = this.step.length();
    if (segment > 1e-5) {
      this.flight.copy(this.step).multiplyScalar(1 / segment);
      const hit = this.cast(round.position, this.flight, segment, truckBody);
      if (hit && hit.toi <= segment) {
        const flown = round.position.distanceTo(round.origin) + hit.toi;
        if (flown < 1.25) {
          round.position.addScaledVector(this.flight, hit.toi + 0.05);
        } else {
          round.position.addScaledVector(this.flight, hit.toi);
          this.placeTracer(round);
          this.knockHit(hit.body, this.flight);
          this.playRicochet();
          return false;
        }
      }
    }

    round.position.copy(this.next);
    round.velocity.y -= GRAVITY * dt;
    this.flat.copy(round.position).sub(round.origin);
    this.flat.y = 0;
    this.placeTracer(round);
    return this.flat.length() < RANGE && round.position.y > round.origin.y - 80;
  }

  cast(origin, direction, distance, truckBody) {
    const { RAPIER, world } = this.physics;
    const hit = world.castRay(
      new RAPIER.Ray(
        { x: origin.x, y: origin.y, z: origin.z },
        { x: direction.x, y: direction.y, z: direction.z },
      ),
      distance,
      true,
      undefined,
      undefined,
      undefined,
      truckBody,
    );
    if (!hit) return null;
    const collider = typeof hit.collider?.parent === 'function'
      ? hit.collider
      : world.getCollider(hit.collider);
    const body = collider?.parent?.() ?? null;
    return { toi: hit.timeOfImpact, body };
  }

  knockHit(body, direction) {
    if (!body) return;
    const flat = Math.hypot(direction.x, direction.z) || 1;
    const dx = direction.x / flat;
    const dz = direction.z / flat;
    if (isDummyHandle(body.handle)) {
      if (swingDummy(body, dx, dz)) noteRangeHit();
      return;
    }
    if (isMovableHandle(body.handle)) knockMovable(body, dx, dz);
  }

  /**
   * Aim from gun yaw + elevation relative to the truck's horizontal plane.
   * Keeps arrow-key pitch meaningful without inheriting barrel rest-tilt into world aim.
   */
  readAim(originOut, dirOut) {
    if (!this.pivot || !this.muzzle) return false;
    const model = this.pivot.parent;
    if (!model) return false;
    model.updateWorldMatrix(true, true);
    this.muzzle.getWorldPosition(originOut);

    const yaw = this.pivot.rotation.y;
    // +rotation.x tips the muzzle down, so elevation is the opposite sign.
    const elev = -this.pivot.rotation.x;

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
    originOut.addScaledVector(dirOut, 0.35);
    return true;
  }

  /** Ballistic impact under the same rules as live rounds. */
  predictImpact(truckBody) {
    if (!this.readAim(this.origin, this.direction)) return null;

    this.predictPos.copy(this.origin);
    this.predictVel.copy(this.direction).multiplyScalar(MUZZLE_SPEED);
    const dt = 1 / 60;
    const minHit = 1.25;
    for (let i = 0; i < 720; i += 1) {
      this.predictStep.copy(this.predictVel).multiplyScalar(dt);
      this.predictStep.y -= GRAVITY * 0.5 * dt * dt;
      const segment = this.predictStep.length();
      if (segment > 1e-5) {
        this.predictDir.copy(this.predictStep).multiplyScalar(1 / segment);
        const hit = this.cast(this.predictPos, this.predictDir, segment, truckBody);
        if (hit && hit.toi <= segment) {
          const flown = this.predictPos.distanceTo(this.origin) + hit.toi;
          if (flown < minHit) {
            this.predictPos.addScaledVector(this.predictDir, hit.toi + 0.05);
            continue;
          }
          this.impactPoint.copy(this.predictPos).addScaledVector(this.predictDir, hit.toi);
          this.flat.copy(this.impactPoint).sub(this.origin);
          this.flat.y = 0;
          return { point: this.impactPoint, range: this.flat.length(), solid: true };
        }
      }
      this.predictPos.add(this.predictStep);
      this.predictVel.y -= GRAVITY * dt;
      this.flat.copy(this.predictPos).sub(this.origin);
      this.flat.y = 0;
      if (this.flat.length() >= RANGE || this.predictPos.y < this.origin.y - 80) {
        this.impactPoint.copy(this.predictPos);
        return { point: this.impactPoint, range: this.flat.length(), solid: false };
      }
    }
    this.impactPoint.copy(this.predictPos);
    this.flat.copy(this.impactPoint).sub(this.origin);
    this.flat.y = 0;
    return { point: this.impactPoint, range: this.flat.length(), solid: false };
  }

  placeTracer(round) {
    this.flight.copy(round.velocity);
    if (this.flight.lengthSq() < 1e-6) this.flight.set(0, 0, 1);
    this.flight.normalize();
    const flown = Math.max(round.position.distanceTo(round.origin), 0.4);
    const length = Math.min(TRACER_LENGTH, flown);
    round.mesh.scale.z = length / TRACER_LENGTH;
    round.mesh.quaternion.setFromUnitVectors(Z_AXIS, this.flight);
    round.mesh.position.copy(round.position).addScaledVector(this.flight, -length);
  }

  spawn() {
    if (!this.readAim(this.origin, this.direction)) return;

    const mesh = this.pool.pop() || new THREE.Mesh(this.geometry, this.material);
    mesh.visible = true;
    mesh.scale.set(1, 1, 1);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (!mesh.parent) this.parent.add(mesh);

    this.flash.position.copy(this.origin);
    this.flashLife = 0.05;
    this.flash.visible = true;

    const round = {
      mesh,
      origin: this.origin.clone(),
      position: this.origin.clone(),
      velocity: this.direction.clone().multiplyScalar(MUZZLE_SPEED),
    };
    this.placeTracer(round);
    this.rounds.push(round);
    noteRangeShot();
  }

  release(index) {
    const [round] = this.rounds.splice(index, 1);
    round.mesh.visible = false;
    this.pool.push(round.mesh);
  }
}
