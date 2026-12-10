import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VehiclePhysics, FLAT_MAX } from './VehiclePhysics.js';
import { Wheels } from './Wheels.js';
import { Gun } from './Gun.js';
import { EngineAudio } from './EngineAudio.js';
import { terrainHeight } from '../environment/terrainHeight.js';
import { SPAWN } from '../world/fortSable.js';
import { DoorState, applyDoorProtocol, setDoorStates } from '../world/doors.js';

const MODEL_URL = `${import.meta.env.BASE_URL}models/truck/dv01.glb`;
const HATCH_URL = `${import.meta.env.BASE_URL}sounds/hatch.wav`;
const IMPACT_URL = `${import.meta.env.BASE_URL}sounds/impact.mp3`;
const TARGET_LENGTH = 5;
const WHEEL_NAMES = ['WHEEL_FL', 'WHEEL_FR', 'WHEEL_ML', 'WHEEL_MR', 'WHEEL_RL', 'WHEEL_RR'];
const LAMP_COUNT = 8;
const BEAM_LENGTH = 16;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const STILL = 0.4;
const HATCHES = [
  { id: 'DOOR_1', state: DoorState.LockedClosed },
  { id: 'DOOR_2', state: DoorState.LockedClosed },
];

function findLamp(model, index) {
  return model.getObjectByName(`LAMP_${index}`) || model.getObjectByName(`LAMP${index}`);
}

function averageNormal(geometry) {
  const normalAttr = geometry.attributes.normal;
  const normal = new THREE.Vector3();
  if (normalAttr) {
    for (let i = 0; i < normalAttr.count; i += 1) {
      normal.x += normalAttr.getX(i);
      normal.y += normalAttr.getY(i);
      normal.z += normalAttr.getZ(i);
    }
  }
  if (normal.lengthSq() < 1e-8) normal.set(0, 0, 1);
  return normal.normalize();
}

function lightLampFront(material, forward, cacheKey) {
  if (!material?.emissive) return material;
  const lit = material.clone();
  lit.emissive = new THREE.Color(0xfff4cc);
  lit.emissiveIntensity = 0;
  lit.customProgramCacheKey = () => cacheKey;
  lit.onBeforeCompile = (shader) => {
    shader.uniforms.lampForward = { value: forward };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLampLocalNormal;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvLampLocalNormal = objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLampLocalNormal;\nuniform vec3 lampForward;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         totalEmissiveRadiance *= smoothstep(0.4, 0.78, dot(normalize(vLampLocalNormal), lampForward));`,
      );
  };
  return lit;
}

export class Truck {
  constructor(physicsWorld) {
    this.object = new THREE.Group();
    this.object.name = 'truck';
    this.physicsWorld = physicsWorld;
    this.physics = null;
    this.wheels = null;
    this.model = null;
    this.headlightsOn = true;
    this.engineOn = false;
    this.parkBrake = false;
    this.engineAudio = new EngineAudio();
    this.hatchAudio = null;
    this.hatchBuffer = null;
    this.impactAudio = null;
    this.impactBuffer = null;
    this.spots = [];
    this.cones = [];
    this.lampMaterials = [];
    this.tracers = new THREE.Group();
    this.tracers.name = 'tracers';
    this.gun = new Gun(this.tracers, physicsWorld);
  }

  async loadHatchSound(report = async () => {}) {
    try {
      await report('Loading sound: hatch.wav');
      const response = await fetch(HATCH_URL);
      if (!response.ok) return;
      const data = await response.arrayBuffer();
      const context = new AudioContext();
      this.hatchAudio = context;
      this.hatchBuffer = await context.decodeAudioData(data);
    } catch {
      this.hatchBuffer = null;
    }
  }

  playHatch() {
    if (!this.hatchAudio || !this.hatchBuffer) return;
    if (this.hatchAudio.state === 'suspended') this.hatchAudio.resume();
    const gain = this.hatchAudio.createGain();
    gain.connect(this.hatchAudio.destination);
    const source = this.hatchAudio.createBufferSource();
    source.buffer = this.hatchBuffer;
    source.connect(gain);
    source.start();
  }

  async loadImpactSound(report = async () => {}) {
    try {
      await report('Loading sound: impact.mp3');
      const response = await fetch(IMPACT_URL);
      if (!response.ok) return;
      const data = await response.arrayBuffer();
      const context = new AudioContext();
      this.impactAudio = context;
      this.impactBuffer = await context.decodeAudioData(data);
    } catch {
      this.impactBuffer = null;
    }
  }

  playImpact() {
    if (!this.impactAudio || !this.impactBuffer) return;
    if (this.impactAudio.state === 'suspended') this.impactAudio.resume();
    const gain = this.impactAudio.createGain();
    gain.gain.value = 2.2;
    gain.connect(this.impactAudio.destination);
    const source = this.impactAudio.createBufferSource();
    source.buffer = this.impactBuffer;
    source.connect(gain);
    source.start();
  }

  async load(report = async () => {}) {
    await report('Loading truck model: dv01.glb');
    let gltf;
    try {
      gltf = await new GLTFLoader().loadAsync(MODEL_URL);
    } catch (error) {
      throw new Error('Could not load models/truck/dv01.glb.', { cause: error });
    }

    const model = gltf.scene;
    model.name = 'dv01';
    model.updateMatrixWorld(true);

    const unscaled = new THREE.Box3().setFromObject(model);
    const rawLength = unscaled.getSize(new THREE.Vector3()).z;
    if (!Number.isFinite(rawLength) || rawLength < 0.001) {
      throw new Error('Truck model has no usable length.');
    }

    const scale = TARGET_LENGTH / rawLength;
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);
    model.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
    });

    this.model = model;
    applyDoorProtocol(model, HATCHES);
    this.object.add(model);

    await report('Building truck physics and wheels…');
    const spec = this.measure(model, scale);
    this.physics = new VehiclePhysics(this.physicsWorld, spec);
    this.physics.onSolidImpact = () => this.playImpact();
    this.wheels = new Wheels(model, scale);
    this.buildLights();
    this.gun.mount(model);

    await this.engineAudio.load(report);
    await this.loadHatchSound(report);
    await this.loadImpactSound(report);
    await this.gun.loadSound(report);
  }

  get unmanned() {
    const doors = this.model?.userData.doors;
    return !!doors?.some((door) => door.state === DoorState.Open);
  }

  tryLeave() {
    const { physics } = this;
    if (!physics || this.unmanned) return false;
    const idling = this.engineOn && Math.abs(physics.speed) <= STILL;
    const canLeave = !this.engineOn || (idling && physics.handbrake);
    if (!canLeave) return false;
    this.parkBrake = physics.handbrake;
    setDoorStates(this.model, DoorState.Open, true);
    this.playHatch();
    return true;
  }

  board() {
    setDoorStates(this.model, DoorState.LockedClosed, true);
    this.playHatch();
  }

  measure(model, scale) {
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const layout = [];
    let radiusSum = 0;

    for (const name of WHEEL_NAMES) {
      const node = model.getObjectByName(name);
      if (!node) throw new Error(`Truck model is missing ${name}.`);
      const wheelBox = new THREE.Box3().setFromObject(node);
      const center = wheelBox.getCenter(new THREE.Vector3());
      const wheelSize = wheelBox.getSize(new THREE.Vector3());
      radiusSum += wheelSize.y / 2;
      layout.push({ x: center.x, y: center.y, z: center.z });
    }

    const radius = radiusSum / layout.length;
    const restLength = Math.max(0.22, radius * 0.28);
    const axleX = layout.reduce((sum, wheel) => sum + Math.abs(wheel.x), 0) / layout.length;
    const bottom = radius * 0.45;
    const top = bounds.max.y * 0.96;
    const halfHeight = Math.max((top - bottom) / 2, 0.5);
    const halfWidth = Math.max(axleX * 0.78, 0.6);
    const halfLength = Math.max(size.z * 0.42, 1);
    const volume = 8 * halfWidth * halfHeight * halfLength;

    return {
      bounds,
      radius,
      restLength,
      layout: layout.map((wheel) => ({
        x: wheel.x,
        y: wheel.y + restLength,
        z: wheel.z,
      })),
      chassis: {
        halfWidth,
        halfHeight,
        halfLength,
        centerOffsetY: bottom + halfHeight,
        density: 5200 / volume,
        friction: 0.55,
        linearDamping: 0.05,
        angularDamping: 0.7,
      },
      spawn: {
        x: SPAWN.x,
        y: terrainHeight(SPAWN.x, SPAWN.z) + radius + 0.8,
        z: SPAWN.z,
        yaw: SPAWN.yaw,
      },
    };
  }

  buildLights() {
    this.object.updateMatrixWorld(true);
    this.lampMaterials = [];

    const coneMaterial = new THREE.MeshBasicMaterial({
      color: 0xffe6b8,
      transparent: true,
      opacity: 0.035,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const coneGeometry = new THREE.CylinderGeometry(0.04, 1.45, BEAM_LENGTH, 14, 1, true);
    coneGeometry.translate(0, -BEAM_LENGTH / 2, 0);
    coneGeometry.rotateX(-Math.PI / 2);

    for (let index = 1; index <= LAMP_COUNT; index += 1) {
      const lamp = findLamp(this.model, index);
      if (!lamp) throw new Error(`Truck model is missing LAMP_${index}.`);
      this.attachBeam(lamp, coneGeometry, coneMaterial);
    }

    this.setHeadlights(true);
  }

  attachBeam(lamp, coneGeometry, coneMaterial) {
    const pose = this.lampFront(lamp);
    const mesh = lamp.isMesh ? lamp : lamp.getObjectByProperty('isMesh', true);
    if (mesh?.geometry && mesh.material) {
      const forward = averageNormal(mesh.geometry);
      const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const lit = sources.map((source, part) => {
        const material = lightLampFront(source, forward, `${lamp.name}-${part}`);
        if (material !== source) this.lampMaterials.push(material);
        return material;
      });
      mesh.material = Array.isArray(mesh.material) ? lit : lit[0];
    }

    const spot = new THREE.SpotLight(0xfff1d2, 80, 52, 0.46, 0.7, 2);
    spot.position.copy(pose.origin);
    spot.target.position.copy(pose.origin).addScaledVector(pose.direction, 24);
    this.object.add(spot, spot.target);
    this.spots.push(spot);

    const cone = new THREE.Mesh(coneGeometry, coneMaterial);
    cone.position.copy(pose.origin);
    cone.quaternion.setFromUnitVectors(Z_AXIS, pose.direction);
    cone.castShadow = false;
    cone.receiveShadow = false;
    this.object.add(cone);
    this.cones.push(cone);
  }

  lampFront(lamp) {
    const mesh = lamp.isMesh ? lamp : lamp.getObjectByProperty('isMesh', true);
    const position = mesh?.geometry?.attributes?.position;
    if (!position) throw new Error(`${lamp.name} has no lamp mesh.`);

    const normal = averageNormal(mesh.geometry);

    const center = new THREE.Box3().setFromBufferAttribute(position).getCenter(new THREE.Vector3());
    let maxDot = -Infinity;
    for (let i = 0; i < position.count; i += 1) {
      const dot = position.getX(i) * normal.x + position.getY(i) * normal.y + position.getZ(i) * normal.z;
      if (dot > maxDot) maxDot = dot;
    }

    const origin = center.addScaledVector(normal, maxDot - center.dot(normal));
    mesh.updateWorldMatrix(true, false);
    mesh.localToWorld(origin);
    const direction = normal.transformDirection(mesh.matrixWorld);
    origin.addScaledVector(direction, 0.03);
    this.object.worldToLocal(origin);

    const flat = new THREE.Vector3(direction.x, 0, direction.z);
    if (flat.lengthSq() < 1e-4) flat.set(0, 0, 1);
    flat.normalize();
    const aim = origin.clone().addScaledVector(flat, BEAM_LENGTH);
    aim.y = 0.3;
    direction.copy(aim).sub(origin).normalize();
    return { origin, direction };
  }

  setHeadlights(on) {
    this.headlightsOn = on;
    for (const spot of this.spots) spot.visible = on;
    for (const cone of this.cones) cone.visible = on;
    for (const material of this.lampMaterials) material.emissiveIntensity = on ? 6 : 0;
  }

  toggleHeadlights() {
    this.setHeadlights(!this.headlightsOn);
  }

  toggleEngine() {
    this.engineOn = !this.engineOn;
    this.engineAudio.resume();
  }

  updateEngine(input) {
    const throttle = !!(input?.accelerate || input?.reverse);
    this.engineAudio.update(this.engineOn, this.physics?.speed ?? 0, FLAT_MAX, throttle);
  }

  fire() {
    this.gun?.pull();
  }

  updateGun(dt, input) {
    this.gun?.update(dt, this.physics?.body, input);
  }

  sync(alpha) {
    if (!this.physics || !this.wheels) return;
    this.physics.applyTransform(this.object, alpha);
    this.wheels.update(this.physics);
  }
}
