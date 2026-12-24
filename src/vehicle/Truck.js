import * as THREE from 'three';
import { loadGlb } from '../core/glbCache.js';
import { VehiclePhysics, DRIVE_THROTTLE_DEADZONE, FLAT_MAX, MAX_STEER_ANGLE } from './VehiclePhysics.js';
import { Wheels } from './Wheels.js';
import {
  ensureHellhoundSockets,
  extractExteriorInterior,
  placeMountAtSocket,
  prepareHellhoundExterior,
} from './hellhoundExterior.js';
import { Gun, gunSoundUrls } from './Gun.js';
import { Searchlight } from './Searchlight.js';
import { CabinView } from './CabinView.js';
import { EngineAudio, engineSoundUrls } from './EngineAudio.js';
import { audioMixer } from '../audio/AudioMixer.js';
import {
  Fuel,
  HELLHOUND_FUEL_CAPACITY_L,
  HELLHOUND_FUEL_TYPE,
  HELLHOUND_MPG,
  HELLHOUND_START_FUEL_L,
  ODOMETER_START_MILES,
} from '../systems/Fuel.js';
import {
  HELLHOUND_CARGO,
  cargoAccelFactor,
  cargoBrakeFactor,
  cargoFuelMultiplier,
  cargoLoadFraction,
  cargoSpeedFactor,
  normalizeCargoProfile,
} from './CargoConfig.js';
import { inventoryWeightKg } from '../systems/Inventory.js';
import { HELLHOUND_ID, VehicleEquipment } from './VehicleEquipment.js';
import { METRES_PER_MILE } from '../systems/UnitSystem.js';
import { terrainHeight } from '../environment/terrainHeight.js';
import { TRUCK_SPAWN } from '../world/fortSable.js';
import { DoorState, applyDoorProtocol, setDoorState, setDoorStates } from '../world/doors.js';
import { BROWNING_50_EMPTY_SOUND, Combatant, createBrowning50 } from '../combat/index.js';
import { getItemDefinition } from '../systems/ItemCatalog.js';

const MODEL_URL = `${import.meta.env.BASE_URL}models/truck/Hellhound/BaseModel.glb`;
const SEARCHLIGHT_URL = `${import.meta.env.BASE_URL}models/equipment/spotlight1.glb`;
const GUN_URL = `${import.meta.env.BASE_URL}models/truck/Guns/gun1.glb`;
const INTERIOR_URL = `${import.meta.env.BASE_URL}models/truck/Hellhound/basemodelint.glb`;
const CONSOLE_URL = `${import.meta.env.BASE_URL}models/truck/Hellhound/dv01console.glb`;

/** Model files that `Truck.load` reads first. The console is a fallback and is not listed. */
export function truckModelUrls() {
  return [MODEL_URL, INTERIOR_URL, SEARCHLIGHT_URL, GUN_URL];
}

/** Sounds decoded during truck load. Started at boot so they finish with the models. */
export function truckSoundUrls() {
  return [
    ...engineSoundUrls(),
    DOOR_OPEN_URL,
    DOOR_CLOSE_URL,
    IMPACT_URL,
    FUEL_OUT_URL,
    LOW_FUEL_URL,
    ...gunSoundUrls(),
    BROWNING_50_EMPTY_SOUND,
  ];
}
const DOOR_OPEN_URL = `${import.meta.env.BASE_URL}sounds/Effects/truckopen.mp3`;
const DOOR_CLOSE_URL = `${import.meta.env.BASE_URL}sounds/Effects/truckclose.mp3`;
const IMPACT_URL = `${import.meta.env.BASE_URL}sounds/Effects/impact.mp3`;
const FUEL_OUT_URL = `${import.meta.env.BASE_URL}sounds/Effects/hellhoundfuelout.mp3`;
const LOW_FUEL_URL = `${import.meta.env.BASE_URL}sounds/Effects/lowfuel.mp3`;
const TARGET_CAB_HEIGHT = 2.5;
const MAX_YOKE_ANGLE = Math.PI / 6;

/** Approx diesel-truck idle / redline for a single effective ratio (no gearbox). */
export const IDLE_RPM = 750;
export const MAX_RPM = 4500;

function engineDemand(gear, input) {
  const throttle = Number.isFinite(input?.throttle)
    ? Math.max(0, Math.min(1, input.throttle))
    : Number(!!input?.accelerate);
  if (gear === 'D' && throttle > DRIVE_THROTTLE_DEADZONE) return throttle;
  if (gear === 'R' && input?.reverse && throttle <= DRIVE_THROTTLE_DEADZONE) return 1;
  return 0;
}

/** Automatic transmission selector. Authoritative gear for HUD, keypad, and physics. */
export const GEARS = Object.freeze(['P', 'R', 'N', 'D']);

/** All four forward lamps — Tripo mesh normals are unreliable, so beams aim truck +Z. */
const HEADLIGHT_NAMES = ['LIGHT_FL_1', 'LIGHT_FL_2', 'LIGHT_FR_1', 'LIGHT_FR_2'];
const TAIL_LIGHT_NAMES = ['TAIL_LIGHT_R', 'TAIL_LIGHT_L'];
const BRAKE_LIGHT_NAMES = ['BRAKE_LIGHT_R', 'BRAKE_LIGHT_L'];
/** 100 m LED throw; ~25 m diameter at the far end → half-angle ≈ 7°. */
const HEADLIGHT_RANGE = 100;
const HEADLIGHT_END_DIAMETER = 25;
const HEADLIGHT_ANGLE = 2 * Math.atan((HEADLIGHT_END_DIAMETER * 0.5) / HEADLIGHT_RANGE);
const HEADLIGHT_BEAM_LENGTH = 100;
const HEADLIGHT_PITCH = -0.04;
/** Truck local forward (north / +Z). */
const TRUCK_FORWARD = new THREE.Vector3(0, 0, 1);

/** Tune cockpit console placement in truck.object local space. */
export const CONSOLE_POSE = {
  // Local metres relative to the truck root (after dv01 is scaled).
  // Position is the floor-centre of the console after auto-centering.
  position: [0, 0.85, 0.9],
  rotation: [0, Math.PI, 0],
  // Scale by lateral X width only (not length) so the cabin is not skinny/tall.
  targetWidth: 1.7,
  scale: null,
};
const BEAM_LENGTH = 16;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const HATCHES = [
  { id: 'DOOR_L', state: DoorState.LockedClosed },
  { id: 'DOOR_R', state: DoorState.LockedClosed },
];
/** Window panes in the cockpit exports. */
const WINDOW_NAME = /^WINDOW_/i;
const GLASS_MATERIAL = /^VEHICLE_GLASS$/i;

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

async function loadTruckScene(url) {
  try {
    return (await loadGlb(url)).scene;
  } catch (error) {
    throw new Error(`Could not load truck asset: ${url}`, { cause: error });
  }
}

/** Normalize export quirks (trailing spaces, alternate ids). */
function normalizeVehicleNames(model) {
  model.traverse((child) => {
    if (child.name) child.name = child.name.trim();
  });
  if (!findNamed(model, 'LIGHT_FR_2')) {
    const alt = findNamed(model, 'LIGHT_FR_1.001');
    if (alt) alt.name = 'LIGHT_FR_2';
  }
  // Leftover duplicate stacked on the right lower lamp (black speckles over FR_2).
  const frDup = findNamed(model, 'LIGHT_FL_2.001');
  if (frDup) frDup.removeFromParent();
  const gimbal = findNamed(model, 'GUN!_1_GIMBAL');
  if (gimbal) gimbal.name = 'GUN_1_GIMBAL';
}

function isCockpitWindow(object) {
  return object?.isMesh && WINDOW_NAME.test(object.name || '');
}

function isVehicleGlassMaterial(material) {
  return !!material?.name && GLASS_MATERIAL.test(material.name.trim());
}

/** Translucent window glass — see the world through, keep frames. */
function applyVehicleGlass(root) {
  root.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const list = Array.isArray(child.material) ? child.material : [child.material];
    let glass = false;
    for (const material of list) {
      if (!isVehicleGlassMaterial(material)) continue;
      glass = true;
      material.transparent = true;
      material.opacity = 0.18;
      material.depthWrite = false;
      material.colorWrite = true;
      if ('metalness' in material) material.metalness = 0.05;
      if ('roughness' in material) material.roughness = 0.12;
      material.side = THREE.DoubleSide;
      material.needsUpdate = true;
    }
    if (glass) {
      child.castShadow = false;
      child.receiveShadow = false;
      child.renderOrder = 2;
    }
  });
}

function applyWindowMeshes(root) {
  root.traverse((child) => {
    if (!child.isMesh || !WINDOW_NAME.test(child.name || '')) return;
    child.visible = true;
    child.castShadow = false;
    child.receiveShadow = false;
    child.renderOrder = 2;
    const list = Array.isArray(child.material) ? child.material : [child.material];
    // Keep the cockpit panes fully clear without changing shared body materials.
    const windows = list.map((source) => {
      if (!source) return source;
      const material = source.clone();
      material.transparent = true;
      material.opacity = 0;
      material.colorWrite = false;
      material.depthWrite = false;
      material.side = THREE.DoubleSide;
      return material;
    });
    child.material = Array.isArray(child.material) ? windows : windows[0];
  });
}

function rearLensMaterials(lamp) {
  const materials = [];
  lamp.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.material) return;
    const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const lit = sources.map((source) => {
      if (!source?.emissive) return source;
      const material = source.clone();
      material.emissive.setHex(0xff1515);
      material.emissiveIntensity = 0;
      if (material.isMeshStandardMaterial && material.map) {
        // Keep the baked plastic color readable in shadow without turning on the lamp glow.
        material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            'outgoingLight = max(outgoingLight, diffuseColor.rgb);\n#include <opaque_fragment>',
          );
        };
      }
      materials.push(material);
      return material;
    });
    mesh.material = Array.isArray(mesh.material) ? lit : lit[0];
  });
  return materials;
}

function setRearLights(lights, on) {
  for (const { materials, point, glow } of lights) {
    for (const material of materials) material.emissiveIntensity = on ? 4.95 : 0;
    point.intensity = on ? 2.52 : 0;
    point.visible = on;
    glow.material.opacity = on ? 0.495 : 0;
    glow.visible = on;
  }
}

export class Truck {
  constructor(physicsWorld) {
    /** Short name for maps / keys (current vehicle in use). */
    this.name = 'Hellhound';
    /** Long field identification string. */
    this.label = 'IMW-840 TITAN - Callsign: HELLHOUND';
    this.object = new THREE.Group();
    this.object.name = 'truck';
    this.physicsWorld = physicsWorld;
    this.combatant = new Combatant('IMW-840 TITAN - Callsign: HELLHOUND', { kind: 'truck' });
    this.combatant.addWeapon(createBrowning50({ startingAmmo: 1000, currentAmmo: 1000 }));
    this.physics = null;
    this.wheels = null;
    this.model = null;
    this.exteriorBounds = null;
    this.exitSide = null;
    this.driverDoorTarget = null;
    this.driverDoor = null;
    this.exteriorInterior = null;
    this.interiorModel = null;
    this.dashboardScreen = null;
    this.yoke = null;
    this.console = null;
    this.consoleBounds = null;
    this.cockpitSeat = null;
    this.cabinShroud = null;
    // Muted white cabin wash — no visible fixtures; layer 1 only (interior mesh).
    this.cabinLight = new THREE.Group();
    this.cabinLight.name = 'cabinLight';
    this.cabinAmbient = new THREE.AmbientLight(0xe6e7ea, 1.35);
    this.cabinFill = new THREE.HemisphereLight(0xf0f1f3, 0x5c5e62, 0.85);
    // Invisible overhead fill across the cabin volume.
    this.cabinWash = new THREE.PointLight(0xf2f3f5, 2.6, 7.5, 1.2);
    this.cabinWash.castShadow = false;
    this.cabinWash.position.set(0, 1.55, 0.4);
    for (const light of [this.cabinAmbient, this.cabinFill, this.cabinWash]) {
      light.layers.set(1);
    }
    this.cabinLight.add(this.cabinAmbient, this.cabinFill, this.cabinWash);
    this.cabinLight.visible = false;
    this.object.add(this.cabinLight);
    this.buildCabinShroud();
    this.headlightsOn = false;
    this.engineOn = false;
    /**
     * False until the player first enters this truck (new game).
     * While false, map icons / map captures hide the vehicle.
     */
    this.isAcquired = false;
    /** @type {'P' | 'R' | 'N' | 'D'} */
    this.gear = 'P';
    this.parkBrake = true;
    this.waitForDriveRelease = false;
    /** Per-truck cargo / load-performance profile. */
    this.cargo = normalizeCargoProfile(HELLHOUND_CARGO);
    /**
     * Optional inventory reference (Game wires this). Cargo kg is always derived from it.
     * @type {import('../systems/Inventory.js').Inventory | null}
     */
    this.inventory = null;
    /** Installed equipment belongs to this vehicle. */
    this.equipment = new VehicleEquipment(HELLHOUND_ID);
    this.equipment.onChange = () => this.applyEquipmentVisibility();
    this.syncWeaponLoadout();
    this.gunMount = null;
    this.searchlightMount = null;
    this.rpm = 0;
    this.oilWarn = false;
    this.fuel = new Fuel({
      capacity: HELLHOUND_FUEL_CAPACITY_L,
      amount: HELLHOUND_START_FUEL_L,
      mpg: HELLHOUND_MPG,
      fuelType: HELLHOUND_FUEL_TYPE,
    });
    /** Lifetime dash odometer stored in miles; HUD converts for metric display. */
    this.odometerMiles = ODOMETER_START_MILES;
    this.engineAudio = new EngineAudio();
    this.doorOpenBuffer = null;
    this.doorCloseBuffer = null;
    this.impactBuffer = null;
    this.fuelOutBuffer = null;
    this.lowFuelBuffer = null;
    this._wasLowFuel = this.fuel.isLow;
    this.spots = [];
    this.cones = [];
    this.lampMaterials = [];
    this.tailLights = [];
    this.brakeLights = [];
    this.tracers = new THREE.Group();
    this.tracers.name = 'tracers';
    this.gun = new Gun(this.tracers, physicsWorld);
    this.gun.combatant = this.combatant;
    this.searchlight = new Searchlight(this.object);
    this.searchlightOn = false;
    this.cabinView = new CabinView();
  }

  get selectedWeapon() {
    return this.combatant.selectedWeapon;
  }

  get weapons() {
    return this.combatant.weapons;
  }

  async loadDoorSounds(report = async () => {}) {
    await report('Loading door sounds…');
    const [open, close] = await Promise.allSettled([
      audioMixer.decodeUrl(DOOR_OPEN_URL),
      audioMixer.decodeUrl(DOOR_CLOSE_URL),
    ]);
    this.doorOpenBuffer = open.status === 'fulfilled' ? open.value : null;
    this.doorCloseBuffer = close.status === 'fulfilled' ? close.value : null;
  }

  playDoorOpen() {
    if (!this.doorOpenBuffer) return;
    audioMixer.playBuffer(this.doorOpenBuffer, 'effects');
  }

  playDoorClose() {
    if (!this.doorCloseBuffer) return;
    audioMixer.playBuffer(this.doorCloseBuffer, 'effects');
  }

  async loadImpactSound(report = async () => {}) {
    try {
      await report('Loading sound: impact.mp3');
      this.impactBuffer = await audioMixer.decodeUrl(IMPACT_URL);
    } catch {
      this.impactBuffer = null;
    }
  }

  playImpact() {
    if (!this.impactBuffer) return;
    audioMixer.playBuffer(this.impactBuffer, 'effects', { volume: 2.2 });
  }

  async load(report = async () => {}) {
    await report('Loading truck model: Hellhound/BaseModel.glb');
    const quiet = async () => {};
    const soundLoad = Promise.all([
      this.engineAudio.load(quiet),
      this.loadDoorSounds(quiet),
      this.loadImpactSound(quiet),
      this.loadFuelOutSound(quiet),
      this.loadLowFuelSound(quiet),
      this.gun.loadSound(quiet),
    ]);
    const [model, gun, searchlight] = await Promise.all(
      [MODEL_URL, GUN_URL, SEARCHLIGHT_URL].map(loadTruckScene),
    );
    model.name = 'hellhound';
    normalizeVehicleNames(model);
    ensureHellhoundSockets(model);
    this.exteriorInterior = extractExteriorInterior(model);
    const fit = prepareHellhoundExterior(model, gun, searchlight, TARGET_CAB_HEIGHT);
    const { scale, exitSide, driverDoorTarget } = fit;
    this.exitSide = exitSide ?? null;
    this.driverDoorTarget = driverDoorTarget ?? null;
    for (const root of [model, this.exteriorInterior]) {
      root?.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
      });
    }
    // Keep the exterior window materials as exported. Glass treatment is for the cabin.

    this.model = model;
    applyDoorProtocol(model, HATCHES);
    this.driverDoor = findNamed(model, 'WHOLE_LEFT_DOOR') ?? findNamed(model, 'DOOR_L');
    this.object.add(model);
    if (this.exteriorInterior) {
      this.exteriorInterior.position.copy(model.position);
      this.exteriorInterior.quaternion.copy(model.quaternion);
      this.exteriorInterior.scale.copy(model.scale);
      this.object.add(this.exteriorInterior);
    }
    await this.loadInterior(report, scale);
    if (!this.interiorModel) await this.loadConsole(report);

    await report('Mounting Hellhound gun…');
    this.gunMount = fit.gunMount;
    this.gun.mount(model, fit.gunMount);

    await report('Building truck physics and wheels…');
    const spec = this.measure(model, fit);
    this.exteriorBounds = spec.bounds;
    this.physics = new VehiclePhysics(this.physicsWorld, spec);
    this.physics.onSolidImpact = () => this.playImpact();
    this.physics.handbrake = this.gear === 'P';
    this.wheels = new Wheels(model, scale);
    this.buildLights();
    this.searchlightMount = fit.searchlightMount;
    this.mountSearchlight(fit.searchlightMount);
    this.applyEquipmentVisibility();
    this.cabinView.mount(this);

    await soundLoad;
  }

  async loadFuelOutSound(report = async () => {}) {
    try {
      await report('Loading sound: hellhoundfuelout.mp3');
      this.fuelOutBuffer = await audioMixer.decodeUrl(FUEL_OUT_URL);
    } catch {
      this.fuelOutBuffer = null;
    }
  }

  async loadLowFuelSound(report = async () => {}) {
    try {
      await report('Loading sound: lowfuel.mp3');
      this.lowFuelBuffer = await audioMixer.decodeUrl(LOW_FUEL_URL);
    } catch {
      this.lowFuelBuffer = null;
    }
  }

  playFuelOut() {
    if (!this.fuelOutBuffer) return;
    audioMixer.playBuffer(this.fuelOutBuffer, 'effects');
  }

  playLowFuel() {
    if (!this.lowFuelBuffer) return;
    audioMixer.playBuffer(this.lowFuelBuffer, 'effects');
  }

  async loadInterior(report = async () => {}, exteriorScale = 1) {
    await report('Loading truck interior: Hellhound/basemodelint.glb');
    this.yoke = null;
    this.dashboardScreen = null;
    let gltf;
    try {
      gltf = await loadGlb(INTERIOR_URL);
    } catch (error) {
      console.warn(`Could not load truck interior: ${INTERIOR_URL}`, error);
      this.interiorModel = null;
      return;
    }

    const root = gltf.scene;
    root.name = 'basemodelint';
    normalizeVehicleNames(root);
    root.scale.setScalar(exteriorScale);
    const screen = findNamed(root, 'DASH_SCREEN');
    if (screen?.isMesh) this.dashboardScreen = screen;
    const yoke = findNamed(root, 'YOKE');
    if (yoke) this.yoke = { node: yoke, neutral: yoke.quaternion.clone() };
    root.updateMatrixWorld(true);
    root.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = false;
      child.receiveShadow = false;
      // Layer 1: cabin studio lights only (outdoor sun stays on layer 0).
      child.layers.set(1);
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (!mat) continue;
        if ('metalness' in mat) mat.metalness = 0;
        if ('roughness' in mat) mat.roughness = Math.max(mat.roughness ?? 0.9, 0.85);
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0;
      }
    });
    applyVehicleGlass(root);
    applyWindowMeshes(root);

    root.visible = false;
    this.interiorModel = root;
    this.object.add(root);
    this.object.updateMatrixWorld(true);
  }

  async loadConsole(report = async () => {}) {
    await report('Loading truck cockpit: Hellhound/dv01console.glb');
    let gltf;
    try {
      gltf = await loadGlb(CONSOLE_URL);
    } catch (error) {
      console.warn('Could not load models/truck/Hellhound/dv01console.glb', error);
      this.console = null;
      return;
    }

    const root = gltf.scene;
    root.name = 'dv01console';
    root.position.set(0, 0, 0);
    root.rotation.set(
      CONSOLE_POSE.rotation[0],
      CONSOLE_POSE.rotation[1],
      CONSOLE_POSE.rotation[2],
    );
    root.scale.set(1, 1, 1);
    root.updateMatrixWorld(true);

    const raw = new THREE.Box3().setFromObject(root);
    const rawSize = raw.getSize(new THREE.Vector3());
    // Prefer true cabin width (X). Fall back if the asset is axis-swapped.
    const lateral = rawSize.x >= rawSize.z * 0.55 ? rawSize.x : rawSize.z;
    const fit = CONSOLE_POSE.scale == null
      ? CONSOLE_POSE.targetWidth / Math.max(lateral, 0.001)
      : CONSOLE_POSE.scale;
    root.scale.setScalar(fit);
    root.updateMatrixWorld(true);

    // Centre on XZ and sit the floor at CONSOLE_POSE.position.
    const fitted = new THREE.Box3().setFromObject(root);
    const fittedCenter = fitted.getCenter(new THREE.Vector3());
    root.position.set(
      CONSOLE_POSE.position[0] - fittedCenter.x,
      CONSOLE_POSE.position[1] - fitted.min.y,
      CONSOLE_POSE.position[2] - fittedCenter.z,
    );
    root.updateMatrixWorld(true);

    root.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = false;
      child.receiveShadow = false;

      // Any leftover glass marker meshes must not block the cabin openings.
      if (isCockpitWindow(child)) {
        child.visible = false;
        return;
      }

      // Layer 1: cabin studio lights only (outdoor sun stays on layer 0).
      child.layers.set(1);
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (!mat) continue;
        if ('metalness' in mat) mat.metalness = 0;
        if ('roughness' in mat) mat.roughness = Math.max(mat.roughness ?? 0.9, 0.85);
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0;
      }
    });
    applyVehicleGlass(root);

    this.console = root;
    this.object.add(root);
    this.object.updateMatrixWorld(true);

    // Bounds in truck.object local space (for tuning / camera clearance).
    const placed = new THREE.Box3().setFromObject(root);
    const inv = this.object.matrixWorld.clone().invert();
    placed.applyMatrix4(inv);
    const seatCenter = placed.getCenter(new THREE.Vector3());
    const size = placed.getSize(new THREE.Vector3());
    // Windscreen band ≈ upper part of the cabin; eye sits 1/3 down from the top.
    const windowTop = placed.max.y;
    const windowBottom = placed.min.y + size.y * 0.38;
    const eyeY = windowTop - (windowTop - windowBottom) / 3;

    this.consoleBounds = {
      min: placed.min.clone(),
      max: placed.max.clone(),
      center: seatCenter.clone(),
      size: size.clone(),
      windowTop,
      windowBottom,
      eyeY,
    };

    this.cockpitSeat = new THREE.Vector3(
      seatCenter.x,
      eyeY,
      placed.min.z - 1.1,
    );
  }

  setConsoleVisible(visible) {
    if (this.console) this.console.visible = !!visible;
  }

  /**
   * Opaque cabin liner so the desert cannot leak through floor / sides / rear.
   * Front stays open — the console mesh already has the windscreen openings.
   */
  buildCabinShroud() {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0a0a0c,
      side: THREE.DoubleSide,
    });
    const group = new THREE.Group();
    group.name = 'cabinShroud';

    const panel = (w, h, x, y, z, rx = 0, ry = 0) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      mesh.layers.set(1);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
    };

    // Oversized black booth so a pulled-back seat never sees desert around the cabin.
    // Front stays open — console mesh openings show the world.
    panel(8, 8, 0, 0.15, 0.2, -Math.PI / 2); // floor
    panel(8, 8, 0, 3.4, 0.2, Math.PI / 2); // roof
    panel(8, 4.2, 0, 1.7, -2.6); // rear (behind seat)
    panel(8, 4.2, -2.4, 1.7, 0.1, 0, Math.PI / 2); // left
    panel(8, 4.2, 2.4, 1.7, 0.1, 0, -Math.PI / 2); // right
    panel(4.2, 1.3, 0, 0.85, 1.55); // lower dash / firewall under glass

    group.visible = false;
    this.cabinShroud = group;
    this.object.add(group);
  }

  /**
   * Interior view: show BaseModel's separate cabin, hide exterior body.
   * Exterior view: show BaseModel.glb, hide the cabin mesh.
   */
  setCockpitPresentation(cockpit) {
    const inCabin = !!cockpit;
    if (inCabin) this.syncExteriorInterior(false);
    if (this.interiorModel) {
      this.interiorModel.visible = inCabin;
      if (this.model) this.model.visible = !inCabin;
      if (this.console) this.console.visible = false;
    } else {
      if (this.console) this.console.visible = true;
      if (this.model) this.model.visible = true;
    }
    if (this.cabinLight) this.cabinLight.visible = inCabin;
    if (this.cabinShroud) this.cabinShroud.visible = false;
    const showLamps = this.headlightsOn;
    for (const cone of this.cones) cone.visible = showLamps && !inCabin;
    for (const spot of this.spots) spot.visible = showLamps;
    this.searchlight?.setCockpitHidden(inCabin && !!this.interiorModel);
  }

  /** Draw BaseModel's cabin detail only for the on-foot view of an open or moving door. */
  syncExteriorInterior(onFootExterior) {
    if (!this.exteriorInterior) return;
    const door = this.driverDoor?.userData;
    this.exteriorInterior.visible = onFootExterior
      && (door?.door?.state === DoorState.Open || !!door?.doorAnimate);
  }

  get unmanned() {
    const doors = this.model?.userData.doors;
    return !!doors?.some((door) => door.state === DoorState.Open);
  }

  /** Current cargo mass from inventory (kg). Empty when no inventory is linked. */
  cargoLoadKg() {
    const inventoryWeight = this.inventory?.totalWeightKg
      ? this.inventory.totalWeightKg()
      : inventoryWeightKg(this.inventory?.items);
    return inventoryWeight + (this.equipment?.installedWeightKg() ?? 0);
  }

  /** Put an equipment mount at the attachment point of its installed slot. */
  placeEquipmentMount(mount, slotId, originalSocket) {
    if (!mount || !this.model || !slotId) return;
    const slot = this.equipment?.slotDefinition(slotId);
    if (!slot?.socket) return;
    placeMountAtSocket(this.model, mount, originalSocket, slot.socket);
  }

  /** Show installed equipment and hide equipment that is not installed. */
  applyEquipmentVisibility() {
    const gunSlot = this.equipment?.slotWithFunction('gun') ?? null;
    const searchlightSlot = this.equipment?.slotWithFunction('searchlight') ?? null;
    const gunInstalled = !!gunSlot;
    const searchlightInstalled = !!searchlightSlot;
    this.placeEquipmentMount(this.gunMount, gunSlot, 'WEAPON_1');
    this.placeEquipmentMount(this.searchlightMount, searchlightSlot, 'EQUIP_1');
    if (this.gunMount) this.gunMount.visible = gunInstalled;
    if (this.searchlightMount) this.searchlightMount.visible = searchlightInstalled;
    if (searchlightInstalled) this.searchlight?.applyPose?.();
    if (!searchlightInstalled && this.searchlight?.on) this.searchlight.setOn(false);
    this.searchlightOn = !!this.searchlight?.on;
    this.syncWeaponLoadout();
  }

  /**
   * The Browning stays on the truck so its ammo can be saved.
   * It is the selected weapon only while a gun is installed.
   */
  syncWeaponLoadout() {
    const gun = this.combatant.weapons[0] || null;
    const installed = !this.equipment || this.equipment.hasFunction('gun');
    if (installed && gun) this.combatant.selectWeapon(gun);
    else this.combatant.selectedWeapon = null;
  }

  cargoLoadFraction() {
    return cargoLoadFraction(this.cargoLoadKg(), this.cargo);
  }

  /** Top-speed scale (1 = empty). */
  loadSpeedFactor() {
    return cargoSpeedFactor(this.cargoLoadKg(), this.cargo);
  }

  /** Drive-force scale (1 = empty). */
  loadAccelFactor() {
    return cargoAccelFactor(this.cargoLoadKg(), this.cargo);
  }

  /** Fuel burn scale (≥ 1). */
  loadFuelMultiplier() {
    return cargoFuelMultiplier(this.cargoLoadKg(), this.cargo);
  }

  /** Service-brake scale (1 = empty). */
  loadBrakeFactor() {
    return cargoBrakeFactor(this.cargoLoadKg(), this.cargo);
  }

  isStationary() {
    return this.physics?.isStationary() ?? true;
  }

  /**
   * Set the transmission selector. Park can engage only at rest.
   * @param {'P' | 'R' | 'N' | 'D'} gear
   * @returns {boolean} Whether the selection was accepted.
   */
  setGear(gear) {
    if (!GEARS.includes(gear) || (gear === 'P' && !this.isStationary())) return false;
    this.waitForDriveRelease = gear === 'P' || gear === 'N';
    this.gear = gear;
    this.parkBrake = gear === 'P';
    if (this.physics) {
      this.physics.handbrake = gear === 'P';
      // Cruise needs an engaged drive gear; clear it in Park or Neutral.
      if (gear === 'P' || gear === 'N') this.physics.cruise = null;
    }
    return true;
  }

  /**
   * Live motion and equipment state for a save file: velocity, cruise control,
   * gun aim, searchlight and cabin view.
   * @returns {import('../world/dynamicsState.js').TruckDynamics}
   */
  snapshotDynamics() {
    const body = this.physics?.body;
    const lin = body?.linvel();
    const ang = body?.angvel();
    const gun = this.gun;
    const light = this.searchlight;
    const cabin = this.cabinView;
    return {
      lin: lin ? [lin.x, lin.y, lin.z] : null,
      ang: ang ? [ang.x, ang.y, ang.z] : null,
      cruise: this.physics?.cruise ?? null,
      gun: gun ? { yaw: gun.aimYaw, pitch: gun.aimPitch } : null,
      light: light?.yawPivot
        ? {
          on: light.on,
          spin: light.spin,
          spinSign: light.spinSign,
          yaw: light.aimYaw,
          pitch: light.aimPitch,
        }
        : null,
      cabin: cabin
        ? { viewId: cabin.viewId, zoom: cabin.zoom, preference: cabin.hasZoomPreference }
        : null,
    };
  }

  /**
   * Put the motion and equipment state back as saved. Call after the gear and the pose are set.
   * @param {import('../world/dynamicsState.js').TruckDynamics | null} data
   */
  restoreDynamics(data) {
    if (!data) return;
    const body = this.physics?.body;
    if (body) {
      const [lx, ly, lz] = data.lin ?? [0, 0, 0];
      const [ax, ay, az] = data.ang ?? [0, 0, 0];
      body.setLinvel({ x: lx, y: ly, z: lz }, true);
      body.setAngvel({ x: ax, y: ay, z: az }, true);
    }
    if (this.physics) {
      const driving = this.gear === 'D' || this.gear === 'R';
      this.physics.cruise = driving && data.cruise != null ? data.cruise : null;
    }
    if (data.gun) this.gun?.setAim(data.gun.yaw, data.gun.pitch);
    if (data.light) this.searchlight?.restoreState(data.light);
    if (data.cabin) this.cabinView?.restoreState(data.cabin);
  }

  tryLeave() {
    const { physics } = this;
    if (!physics || this.unmanned || !this.isStationary()) return false;
    if (this.engineOn && this.gear !== 'P') return false;
    this.parkBrake = this.gear === 'P';
    return true;
  }

  openDriverDoor() {
    const door = this.model?.userData.doors?.find(({ id }) => id === 'DOOR_L');
    if (!door || door.state === DoorState.Open) return;
    setDoorState(this.model, door.id, DoorState.Open, true);
    this.playDoorOpen();
  }

  board() {
    this.isAcquired = true;
    const door = this.model?.userData.doors?.find(({ id }) => id === 'DOOR_L');
    const closing = !!door && door.state !== DoorState.LockedClosed;
    setDoorStates(this.model, DoorState.LockedClosed, true);
    if (closing) this.playDoorClose();
  }

  measure(model, { roofHeight, wheelCentres: layout, wheelRadius: radius }) {
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const restLength = Math.max(0.24, radius * 0.3);
    const axleX = layout.reduce((sum, wheel) => sum + Math.abs(wheel.x), 0) / layout.length;
    const avgWheelY = layout.reduce((sum, wheel) => sum + wheel.y, 0) / layout.length;
    // Slight belly lift for clearance; RIDABLE rocks no longer need a high chassis.
    const bottom = radius * 0.5;
    const top = roofHeight * 0.96;
    const halfHeight = Math.max((top - bottom) / 2, 0.5);
    const halfWidth = Math.max(axleX * 0.78, 0.6);
    const halfLength = Math.max(size.z * 0.42, 1);
    const volume = 8 * halfWidth * halfHeight * halfLength;
    // Fit the walking boundary to the body, without widening the driving chassis.
    const shell = new THREE.Box3().setFromObject(model.getObjectByName('HULL') ?? model);
    const shellSize = shell.getSize(new THREE.Vector3());
    const shellCenter = shell.getCenter(new THREE.Vector3());
    const playerClearance = 0.06;
    // Wheel centres at avgWheelY → chassis origin sits at ground − avgWheelY + radius.
    const spawnY = terrainHeight(TRUCK_SPAWN.x, TRUCK_SPAWN.z) - avgWheelY + radius;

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
        friction: 0.35,
        linearDamping: 0.05,
        angularDamping: 1.15,
      },
      playerHull: {
        halfWidth: shellSize.x / 2 + playerClearance,
        halfHeight: (roofHeight - bottom) / 2 + playerClearance,
        halfLength: shellSize.z / 2 + playerClearance,
        centerOffsetX: shellCenter.x,
        centerOffsetY: (bottom + roofHeight) / 2,
        centerOffsetZ: shellCenter.z,
      },
      spawn: {
        x: TRUCK_SPAWN.x,
        y: spawnY,
        z: TRUCK_SPAWN.z,
        yaw: TRUCK_SPAWN.yaw,
      },
    };
  }

  buildLights() {
    this.object.updateMatrixWorld(true);
    this.lampMaterials = [];

    const headConeMat = new THREE.MeshBasicMaterial({
      color: 0xd8ecff,
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const headConeGeo = new THREE.CylinderGeometry(
      0.06,
      HEADLIGHT_END_DIAMETER * 0.5,
      HEADLIGHT_BEAM_LENGTH,
      16,
      1,
      true,
    );
    headConeGeo.translate(0, -HEADLIGHT_BEAM_LENGTH / 2, 0);
    headConeGeo.rotateX(-Math.PI / 2);

    // Light left lamps first, then mirror their materials onto the right so FR ≡ FL.
    const pairs = [
      ['LIGHT_FL_1', 'LIGHT_FR_1'],
      ['LIGHT_FL_2', 'LIGHT_FR_2'],
    ];
    const used = new Set();
    for (const [leftName, rightName] of pairs) {
      const left = findNamed(this.model, leftName);
      const right = findNamed(this.model, rightName);
      if (left && !used.has(left.uuid)) {
        used.add(left.uuid);
        this.attachHeadlight(left, headConeGeo, headConeMat);
      }
      if (right && !used.has(right.uuid)) {
        used.add(right.uuid);
        this.attachHeadlight(right, headConeGeo, headConeMat, left);
      }
    }
    for (const [names, lights] of [[TAIL_LIGHT_NAMES, this.tailLights], [BRAKE_LIGHT_NAMES, this.brakeLights]]) {
      for (const name of names) {
        const lamp = findNamed(this.model, name);
        const light = lamp && this.attachRearLight(lamp);
        if (light) lights.push(light);
      }
    }

    this.setHeadlights(false);
    this.setBrakeLights(false);
  }

  /** The roof searchlight works independently of the headlights. */
  mountSearchlight(mount) {
    const range = HEADLIGHT_RANGE;
    const beamLength = HEADLIGHT_BEAM_LENGTH;
    const endRadius = HEADLIGHT_END_DIAMETER * 0.5;
    const angle = Math.atan2(endRadius, beamLength);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xd8ecff,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.searchlight.mount(mount, {
      intensity: 480,
      range,
      angle,
      beamLength,
      coneMaterial: coneMat,
    });
    this.searchlightOn = this.searchlight.on;
  }

  attachHeadlight(lamp, coneGeometry, coneMaterial, mirrorFrom = null) {
    // Aim straight along the truck; scanned lamp normals are not trustworthy.
    const pose = this.lampPose(lamp, TRUCK_FORWARD, HEADLIGHT_BEAM_LENGTH, HEADLIGHT_PITCH);
    if (mirrorFrom) this.copyLampMaterials(mirrorFrom, lamp);
    else this.litLampEmissive(lamp, 0xc8e4ff, 14);

    const spot = new THREE.SpotLight(0xe8f4ff, 160, HEADLIGHT_RANGE, HEADLIGHT_ANGLE, 0.45, 1.05);
    spot.position.copy(pose.origin);
    spot.target.position.copy(pose.origin).addScaledVector(pose.direction, HEADLIGHT_RANGE * 0.9);
    this.object.add(spot, spot.target);
    this.spots.push(spot);

    const cone = new THREE.Mesh(coneGeometry, coneMaterial);
    cone.name = `${lamp.name}_BEAM`;
    cone.position.copy(pose.origin);
    cone.quaternion.setFromUnitVectors(Z_AXIS, pose.direction);
    cone.castShadow = false;
    cone.receiveShadow = false;
    // Visual-only volume — must not steal world clicks through hangar doors.
    cone.raycast = () => {};
    this.object.add(cone);
    this.cones.push(cone);
  }

  /** Share the left lamp's lit materials so FR matches FL exactly. */
  copyLampMaterials(sourceLamp, targetLamp) {
    const sourceMeshes = [];
    const targetMeshes = [];
    const collect = (root, out) => {
      if (root.isMesh) out.push(root);
      else {
        root.traverse((child) => {
          if (child.isMesh) out.push(child);
        });
      }
    };
    collect(sourceLamp, sourceMeshes);
    collect(targetLamp, targetMeshes);
    if (!sourceMeshes.length || !targetMeshes.length) {
      this.litLampEmissive(targetLamp, 0xc8e4ff, 14);
      return;
    }
    for (let i = 0; i < targetMeshes.length; i += 1) {
      const source = sourceMeshes[Math.min(i, sourceMeshes.length - 1)];
      targetMeshes[i].material = source.material;
    }
  }

  attachRearLight(lamp) {
    const materials = rearLensMaterials(lamp);
    if (!materials.length) return;
    const pose = this.lampPose(lamp, new THREE.Vector3(0, 0, -1), 1, 0);

    // Both rear lamp types use the same short-range red fill and additive glow.
    const point = new THREE.PointLight(0xff1e1e, 0, 7, 2);
    point.name = `${lamp.name}_POINT`;
    point.position.copy(pose.origin).addScaledVector(pose.direction, 0.08);

    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.10, 0.10),
      new THREE.MeshBasicMaterial({
        color: 0xff3030,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    glow.name = `${lamp.name}_GLOW`;
    glow.position.copy(pose.origin).addScaledVector(pose.direction, 0.04);
    glow.quaternion.setFromUnitVectors(Z_AXIS, pose.direction);
    glow.castShadow = false;
    glow.receiveShadow = false;
    glow.raycast = () => {};
    this.object.add(point, glow);
    return { materials, point, glow };
  }

  /** Full-face emissive on the authored left-lamp materials (mirrored to the right). */
  litLampEmissive(lamp, emissiveHex, intensityOn) {
    const meshes = [];
    if (lamp.isMesh) meshes.push(lamp);
    else {
      lamp.traverse((child) => {
        if (child.isMesh) meshes.push(child);
      });
    }
    for (const mesh of meshes) {
      if (!mesh.material) continue;
      const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const lit = sources.map((source) => {
        const material = source.clone();
        if (material.emissive) {
          material.emissive = new THREE.Color(emissiveHex);
          material.emissiveIntensity = 0;
        }
        if ('color' in material && !material.map) {
          material.color = new THREE.Color(0xeaf4ff);
        }
        if ('roughness' in material) material.roughness = 0.4;
        if ('metalness' in material) material.metalness = 0;
        if ('toneMapped' in material) material.toneMapped = false;
        material.side = THREE.DoubleSide;
        material.userData.onIntensity = intensityOn;
        this.lampMaterials.push(material);
        return material;
      });
      mesh.material = Array.isArray(mesh.material) ? lit : lit[0];
    }
  }

  /**
   * Lamp pose from the mesh centre or an explicit marker, aimed along a truck-local axis.
   */
  lampPose(lamp, localAxis, beamLength = BEAM_LENGTH, pitch = 0) {
    const mesh = lamp.isMesh ? lamp : lamp.getObjectByProperty('isMesh', true);
    this.object.updateMatrixWorld(true);
    const origin = new THREE.Vector3();
    if (mesh) new THREE.Box3().setFromObject(mesh).getCenter(origin);
    else lamp.getWorldPosition(origin);
    this.object.worldToLocal(origin);

    const direction = localAxis.clone().normalize();
    if (Math.abs(pitch) > 1e-5) {
      direction.y += pitch;
      direction.normalize();
    }
    origin.addScaledVector(direction, 0.04);
    return { origin, direction, beamLength };
  }

  setHeadlights(on) {
    this.headlightsOn = on;
    for (const spot of this.spots) spot.visible = on;
    for (const cone of this.cones) cone.visible = on;
    for (const material of this.lampMaterials) {
      material.emissiveIntensity = on ? (material.userData.onIntensity ?? 6) : 0;
    }
    setRearLights(this.tailLights, on);
  }

  toggleHeadlights() {
    this.setHeadlights(!this.headlightsOn);
  }

  setBrakeLights(on) {
    setRearLights(this.brakeLights, on);
  }

  toggleEngine() {
    if (!this.engineOn && this.fuel.isEmpty) {
      this.playFuelOut();
      this.engineAudio.resume();
      return false;
    }
    const starting = !this.engineOn;
    this.engineOn = !this.engineOn;
    this.engineAudio.resume();
    // Shut down in Neutral if the truck is still moving.
    if (!this.engineOn && !this.setGear('P')) this.setGear('N');
    if (starting && this.engineOn && this.fuel.isLow) this.playLowFuel();
    return true;
  }

  /**
   * Kill the engine when the tank runs dry and play the sputter clip once.
   */
  killEngineFromFuel() {
    if (!this.engineOn) return;
    this.engineOn = false;
    if (!this.setGear('P')) this.setGear('N');
    this.rpm = 0;
    this.oilWarn = false;
    this.playFuelOut();
    this.engineAudio.resume();
    this.engineAudio.update(false, 0, 0);
    this.onFuelEmpty?.();
  }

  /**
   * @param {number} dt
   * @param {{ accelerate?: boolean, reverse?: boolean, throttle?: number, loadSpeedFactor?: number, loadFuelMultiplier?: number } | null | undefined} input
   */
  updateFuelAndRpm(dt, input) {
    const speed = this.physics?.speed ?? 0;
    const inNeutral = this.gear === 'N';
    const demand = engineDemand(this.gear, input);
    const fuelMult = Number.isFinite(input?.loadFuelMultiplier)
      ? /** @type {number} */ (input.loadFuelMultiplier)
      : this.loadFuelMultiplier();

    const result = this.fuel.update(dt, speed, this.engineOn, {
      loadFuelMultiplier: fuelMult,
      idling: inNeutral,
    });
    if (result.distance > 0) {
      this.odometerMiles += result.distance / METRES_PER_MILE;
    }
    if (result.emptied) this.killEngineFromFuel();

    const low = this.fuel.isLow;
    if (this.engineOn && low && !this._wasLowFuel) this.playLowFuel();
    this._wasLowFuel = low;

    if (!this.engineOn) {
      this.rpm = Math.max(0, this.rpm - 2800 * Math.max(0, dt));
      this.oilWarn = false;
      return;
    }

    const speedFactor = Number.isFinite(input?.loadSpeedFactor)
      ? /** @type {number} */ (input.loadSpeedFactor)
      : this.loadSpeedFactor();
    const maxSpeed = Math.max(0.1, FLAT_MAX * Math.max(0.2, speedFactor));
    const engaged = this.gear === 'D' || this.gear === 'R';
    const roadRevs = engaged ? Math.min(1, Math.abs(speed) / maxSpeed) ** 0.85 : 0;
    // The engine can rev under load even when the wheels cannot move the truck.
    const inputRevs = demand > 0 ? 0.12 + 0.45 * demand : 0;
    const revs = Math.min(1, Math.max(inputRevs, roadRevs * (0.85 + 0.25 * demand)));
    const target = IDLE_RPM + (MAX_RPM - IDLE_RPM) * revs;
    const blend = 1 - Math.exp(-(demand > 0 ? 5.5 : 3.2) * Math.max(0, dt));
    this.rpm += (target - this.rpm) * blend;
    this.oilWarn = this.rpm < IDLE_RPM * 0.72;
  }

  updateEngine(input) {
    if (this.engineOn && this.fuel.isEmpty) this.killEngineFromFuel();
    const engaged = this.gear === 'D' || this.gear === 'R';
    const revs = engaged ? Math.max(0, (this.rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM)) : 0;
    this.engineAudio.update(this.engineOn, revs, engineDemand(this.gear, input));
  }

  /**
   * Fire the gun in one weapon slot.
   * @param {string} [slotId] Weapon slot for this shot. Weapon 1 when omitted.
   * @returns {boolean} False when that slot has no gun installed.
   */
  fire(slotId = 'weapon-1') {
    if (this.equipment) {
      const itemId = this.equipment.itemIn(slotId);
      if (!itemId || getItemDefinition(itemId)?.functionId !== 'gun') return false;
    }
    const weapon = this.combatant.selectedWeapon;
    if (!weapon) return true;
    if (!weapon.canFire()) {
      this.gun?.playEmptyClick(weapon.emptyAmmoSound);
      return true;
    }
    this.gun?.pull();
    return true;
  }

  updateGun(dt, input) {
    const gunInstalled = !this.equipment || this.equipment.hasFunction('gun');
    const searchlightInstalled = !this.equipment || this.equipment.hasFunction('searchlight');
    if (gunInstalled) this.gun?.update(dt, this.physics?.body, input);
    if (searchlightInstalled) this.searchlight?.update(dt, input);
    else if (this.searchlight?.on) this.searchlight.setOn(false);
    this.searchlightOn = !!this.searchlight?.on;
  }

  sync(alpha) {
    if (!this.physics || !this.wheels) return;
    this.physics.applyTransform(this.object, alpha);
    this.wheels.update(this.physics, alpha);
    if (this.yoke) {
      const { node, neutral } = this.yoke;
      const steer = THREE.MathUtils.lerp(this.physics.prevSteer, this.physics.steer, alpha);
      const turn = THREE.MathUtils.clamp(steer / MAX_STEER_ANGLE, -1, 1);
      node.quaternion.copy(neutral);
      // Local +Z points toward the driver. Negative steering is clockwise from that seat.
      if (Math.abs(turn) > 1e-4) node.rotateZ(turn * MAX_YOKE_ANGLE);
    }
  }
}
