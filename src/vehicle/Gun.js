import * as THREE from 'three';

const RANGE = 800;
const MUZZLE_SPEED = 700;
const GRAVITY = 9.81;
const BURST = 5;
const BURST_GAP = 0.06;
const TRACER_LENGTH = 12;
const YAW_LIMIT = Math.PI / 2;
const YAW_SPEED = Math.PI / 2;
const GUN_SOUND = `${import.meta.env.BASE_URL}sounds/gun1.mp3`;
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
    this.shotSource = null;
    this.shotGain = null;
    this.loadSound();
  }

  async loadSound() {
    try {
      const response = await fetch(GUN_SOUND);
      if (!response.ok) return;
      const data = await response.arrayBuffer();
      const context = new AudioContext();
      this.audio = context;
      this.gunBuffer = await context.decodeAudioData(data);
    } catch {
      this.gunBuffer = null;
    }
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
    pivot.name = 'GUN_YAW';
    pivot.position.copy(center);
    model.add(pivot);
    pivot.attach(gun);
    pivot.attach(muzzle);
    this.pivot = pivot;
    this.localAim.set(0, 0, 1);
  }

  traverse(dt, input) {
    if (!this.pivot || !input) return;
    let yaw = this.pivot.rotation.y;
    if (input.down('KeyQ')) yaw += YAW_SPEED * dt;
    if (input.down('KeyE')) yaw -= YAW_SPEED * dt;
    this.pivot.rotation.x = 0;
    this.pivot.rotation.z = 0;
    this.pivot.rotation.y = Math.min(YAW_LIMIT, Math.max(-YAW_LIMIT, yaw));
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
      if (hit !== null && hit <= segment) {
        round.position.addScaledVector(this.flight, hit);
        this.placeTracer(round);
        return false;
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
    return hit ? hit.timeOfImpact : null;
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
    const rig = this.muzzle.parent;
    rig.updateWorldMatrix(true, false);
    this.muzzle.getWorldPosition(this.origin);
    this.direction.copy(this.localAim).transformDirection(rig.matrixWorld);
    this.direction.y = 0;
    if (this.direction.lengthSq() < 1e-6) this.direction.set(0, 0, 1);
    this.direction.normalize();
    this.origin.addScaledVector(this.direction, 0.25);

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
  }

  release(index) {
    const [round] = this.rounds.splice(index, 1);
    round.mesh.visible = false;
    this.pool.push(round.mesh);
  }
}
