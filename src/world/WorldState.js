import { SaveSystem } from '../systems/SaveSystem.js';
import { terrainHeight } from '../environment/terrainHeight.js';
import { districtAt, districtById } from './districts.js';
import { TRUCK_SPAWN } from './fortSable.js';
import { START_SECONDS } from './WorldTime.js';
import {
  DEFAULT_GAME_SETTINGS,
  normalizeGameSettings,
} from '../systems/GameSettings.js';
import { normalizeDynamics } from './dynamicsState.js';

export const STATE_VERSION = 1;
const OBJECT_STATES = new Set(['open', 'taken', 'destroyed', 'on']);

function number(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** @param {unknown} value @returns {'P' | 'R' | 'N' | 'D'} */
function normalizeGear(value) {
  if (value === 'P' || value === 'R' || value === 'N' || value === 'D') return value;
  return 'N';
}

/** Camera limits that match `Camera.js`. */
const CAMERA_PITCH_RANGE = [-1.2, 1.52];
const CAMERA_DISTANCE_RANGE = [2.2, 48];
const CAMERA_FOV_RANGE = [32, 75];
const CAMERA_REVIEWS = new Set(['follow', 'top', 'iso']);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * @param {unknown} value
 * @returns {'foot' | 'vehicle'}
 */
export function normalizePlayerMode(value) {
  return value === 'foot' ? 'foot' : 'vehicle';
}

/**
 * Last on-foot pose of the player (live when on foot, boarding point when driving).
 * @param {unknown} value
 * @returns {{ x: number, y: number | null, z: number, yaw: number, pitch: number } | null}
 */
export function normalizePlayerPose(value) {
  if (!value || typeof value !== 'object') return null;
  const pose = /** @type {Record<string, unknown>} */ (value);
  if (!number(pose.x) || !number(pose.z)) return null;
  return {
    x: pose.x,
    y: number(pose.y) ? pose.y : null,
    z: pose.z,
    yaw: number(pose.yaw) ? pose.yaw : 0,
    pitch: number(pose.pitch) ? clamp(pose.pitch, -1.4, 1.4) : 0,
  };
}

/**
 * @param {unknown} value
 * @returns {{
 *   displayMode: 'exterior' | 'cockpit',
 *   review: 'follow' | 'top' | 'iso',
 *   chaseYaw: number,
 *   pitch: number,
 *   distance: number,
 *   fov: number | null,
 * } | null}
 */
export function normalizeCameraState(value) {
  if (!value || typeof value !== 'object') return null;
  const camera = /** @type {Record<string, unknown>} */ (value);
  return {
    displayMode: camera.displayMode === 'cockpit' ? 'cockpit' : 'exterior',
    review: typeof camera.review === 'string' && CAMERA_REVIEWS.has(camera.review)
      ? /** @type {'follow' | 'top' | 'iso'} */ (camera.review)
      : 'follow',
    chaseYaw: number(camera.chaseYaw) ? camera.chaseYaw : 0,
    pitch: number(camera.pitch) ? clamp(camera.pitch, ...CAMERA_PITCH_RANGE) : 0.38,
    distance: number(camera.distance) ? clamp(camera.distance, ...CAMERA_DISTANCE_RANGE) : 14,
    fov: number(camera.fov) ? clamp(camera.fov, ...CAMERA_FOV_RANGE) : null,
  };
}

const LEGACY_DISTRICTS = new Set(['flat-yard', 'the-alley']);
/** Brief nested district id — map back to Fort Sable; keep as a discovered location. */
const RETIRED_SUB_DISTRICTS = new Set(['firing-range']);
const MERGED_LOCATIONS = new Map([
  ['generator-02', 'generator'], ['generator-03', 'generator'],
  ['hangar-02', 'hangar'], ['hangar-03', 'hangar'],
]);

function spawnPosition() {
  return {
    x: TRUCK_SPAWN.x,
    y: terrainHeight(TRUCK_SPAWN.x, TRUCK_SPAWN.z) + 2.2,
    z: TRUCK_SPAWN.z,
  };
}

function spawnRotation() {
  return {
    x: 0,
    y: Math.sin(TRUCK_SPAWN.yaw / 2),
    z: 0,
    w: Math.cos(TRUCK_SPAWN.yaw / 2),
  };
}

/**
 * @param {unknown} value
 * @returns {{ items: object[] }}
 */
function normalizeInventorySnapshot(value) {
  if (Array.isArray(value)) return { items: value.filter((entry) => entry && typeof entry === 'object') };
  if (value && typeof value === 'object' && Array.isArray(/** @type {{ items?: unknown }} */ (value).items)) {
    return {
      items: /** @type {{ items: object[] }} */ (value).items.filter(
        (entry) => entry && typeof entry === 'object',
      ),
    };
  }
  return { items: [] };
}

function normalizeVehicleEquipment(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const slots = {};
  if (value.slots && typeof value.slots === 'object' && !Array.isArray(value.slots)) {
    for (const [slotId, itemId] of Object.entries(value.slots)) {
      slots[slotId] = typeof itemId === 'string' && itemId ? itemId : null;
    }
  }
  return {
    vehicleId: typeof value.vehicleId === 'string' ? value.vehicleId : 'hellhound',
    slots,
  };
}

/** Non-mutating check used by applyJSON and CONTINUE visibility. */
export function validateSaveData(data) {
  if (!data || data.version !== STATE_VERSION) return false;
  const legacy = LEGACY_DISTRICTS.has(data.districtId);
  const districtId = RETIRED_SUB_DISTRICTS.has(data.districtId) ? 'fort-sable' : data.districtId;
  if (!legacy && !districtById(districtId)) return false;
  const position = data.position ?? {};
  const rotation = data.rotation ?? {};
  if (!number(position.x) || !number(position.y) || !number(position.z)) return false;
  if (!number(rotation.x) || !number(rotation.y) || !number(rotation.z) || !number(rotation.w)) return false;
  if (!Array.isArray(data.discoveredDistricts) || !Array.isArray(data.discoveredLocations)) return false;
  if (!data.objects || typeof data.objects !== 'object' || Array.isArray(data.objects)) return false;
  return true;
}

export function freshState() {
  return {
    version: STATE_VERSION,
    /**
     * District that contains the player (on foot or in the vehicle).
     * Not the parked truck when the player is elsewhere.
     */
    districtId: 'fort-sable',
    /** Truck world pose (always the vehicle, even during on-foot play). */
    position: spawnPosition(),
    rotation: spawnRotation(),
    engineOn: false,
    /** @type {'P' | 'R' | 'N' | 'D'} */
    gear: 'P',
    headlightsOn: false,
    /** Hellhound acquired (entered at least once). */
    truckAcquired: false,
    discoveredDistricts: ['fort-sable'],
    discoveredLocations: [],
    objects: {},
    /** @type {'foot' | 'vehicle'} A new campaign starts on foot. */
    playerMode: 'foot',
    /** @type {ReturnType<typeof normalizePlayerPose>} */
    playerPose: null,
    /** @type {ReturnType<typeof normalizeCameraState>} */
    camera: null,
    /** @type {ReturnType<typeof normalizeDynamics>} Doors, targets, moved objects, ammo, truck motion. */
    dynamics: null,
    timeSeconds: START_SECONDS,
    calendarDay: 0,
    fuelLitres: null,
    odometerMetres: 0,
    odometerMiles: null,
    /** @type {{ items: object[] } | null} Truck inventory snapshot. */
    inventory: { items: [] },
    /** Installed vehicle equipment. Null means the save predates the Workshop. */
    vehicleEquipment: null,
    /** @type {import('../systems/GameSettings.js').GameSettingsData} */
    gameSettings: { ...DEFAULT_GAME_SETTINGS },
  };
}

export class WorldState {
  constructor(saveSystem = new SaveSystem()) {
    this.saveSystem = saveSystem;
    Object.assign(this, freshState());
  }

  /** Reset campaign progress to the hangar spawn; keep current game settings. */
  beginNewGame() {
    const settings = this.gameSettings;
    Object.assign(this, freshState());
    this.gameSettings = settings;
  }

  /**
   * @param {object} truck
   * @param {{ toJSON?: () => object } | null} [inventory]
   */
  capture(truck, inventory = null) {
    const position = truck.physics.currPos;
    const rotation = truck.physics.currQuat;
    this.position = { x: position.x, y: position.y, z: position.z };
    this.rotation = { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w };
    this.engineOn = truck.engineOn;
    this.gear = normalizeGear(truck.gear);
    this.headlightsOn = truck.headlightsOn;
    this.truckAcquired = !!truck.isAcquired;
    if (truck.fuel) {
      this.fuelLitres = truck.fuel.amount;
      this.odometerMetres = truck.fuel.odometerMetres;
    }
    if (typeof truck.odometerMiles === 'number' && Number.isFinite(truck.odometerMiles)) {
      this.odometerMiles = Math.max(0, truck.odometerMiles);
    }
    if (inventory && typeof inventory.toJSON === 'function') {
      this.inventory = inventory.toJSON();
    } else if (truck.inventory && typeof truck.inventory.toJSON === 'function') {
      this.inventory = truck.inventory.toJSON();
    }
    if (truck.equipment && typeof truck.equipment.toJSON === 'function') {
      this.vehicleEquipment = truck.equipment.toJSON();
    }
  }

  /**
   * Record who the player controls, the on-foot pose and the camera.
   * @param {{
   *   mode: 'foot' | 'vehicle',
   *   pose?: unknown,
   *   camera?: unknown,
   * }} actor
   */
  captureActor(actor) {
    this.playerMode = normalizePlayerMode(actor.mode);
    this.playerPose = normalizePlayerPose(actor.pose);
    this.camera = normalizeCameraState(actor.camera);
  }

  /**
   * Record the moving parts of the world (see dynamicsState.js).
   * @param {unknown} dynamics
   */
  captureDynamics(dynamics) {
    this.dynamics = normalizeDynamics(dynamics);
  }

  toJSON() {
    return {
      version: this.version,
      districtId: this.districtId,
      position: { ...this.position },
      rotation: { ...this.rotation },
      engineOn: this.engineOn,
      gear: normalizeGear(this.gear),
      headlightsOn: this.headlightsOn,
      truckAcquired: !!this.truckAcquired,
      discoveredDistricts: [...this.discoveredDistricts],
      discoveredLocations: [...this.discoveredLocations],
      objects: { ...this.objects },
      playerMode: normalizePlayerMode(this.playerMode),
      playerPose: normalizePlayerPose(this.playerPose),
      camera: normalizeCameraState(this.camera),
      dynamics: normalizeDynamics(this.dynamics),
      timeSeconds: this.timeSeconds,
      calendarDay: Math.max(0, Math.floor(this.calendarDay) || 0),
      fuelLitres: typeof this.fuelLitres === 'number' && Number.isFinite(this.fuelLitres)
        ? this.fuelLitres
        : null,
      odometerMetres: number(this.odometerMetres) ? Math.max(0, this.odometerMetres) : 0,
      odometerMiles: number(this.odometerMiles) ? Math.max(0, this.odometerMiles) : null,
      inventory: normalizeInventorySnapshot(this.inventory),
      vehicleEquipment: normalizeVehicleEquipment(this.vehicleEquipment),
      gameSettings: normalizeGameSettings(this.gameSettings),
    };
  }

  /**
   * @param {Partial<import('../systems/GameSettings.js').GameSettingsData>} prefs
   */
  setGameSettings(prefs) {
    this.gameSettings = normalizeGameSettings({ ...this.gameSettings, ...prefs });
    return this.gameSettings;
  }

  save() {
    return this.saveSystem.save(this.toJSON());
  }

  /** Update the single QuickSave slot, or create it when none exists. */
  quickSave() {
    return this.saveSystem.quickSave(this.toJSON());
  }

  /**
   * Create a new slot with an explicit name.
   * @param {string} name
   */
  namedSave(name) {
    return this.saveSystem.namedSave(this.toJSON(), name);
  }

  load() {
    const data = this.saveSystem.load(validateSaveData);
    if (!data) return false;
    return this.applyJSON(data);
  }

  /**
   * @param {string} [slotId]
   */
  loadSlot(slotId) {
    if (!slotId) return this.load();
    const data = this.saveSystem.loadSlot(slotId, validateSaveData);
    if (!data) return false;
    return this.applyJSON(data);
  }

  /** True when at least one valid save slot exists. */
  hasValidSave() {
    return this.saveSystem.hasAnyValid(validateSaveData);
  }

  listSaveSlots() {
    return this.saveSystem.listSlots(validateSaveData);
  }

  /** A message when saved games exist but cannot be read, otherwise null. */
  saveProblem() {
    return this.saveSystem.describeProblem();
  }

  clearActiveSlot() {
    return this.saveSystem.clearActiveSlot();
  }

  deleteSaveSlot(id) {
    return this.saveSystem.deleteSlot(id);
  }

  applyJSON(data) {
    if (!validateSaveData(data)) return false;
    const legacy = LEGACY_DISTRICTS.has(data.districtId);
    const position = data.position ?? {};
    const rotation = data.rotation ?? {};

    const objects = {};
    for (const [id, value] of Object.entries(data.objects)) {
      if (typeof id === 'string' && OBJECT_STATES.has(value)) objects[id] = value;
    }

    const timeSeconds = number(data.timeSeconds) ? data.timeSeconds : START_SECONDS;
    const calendarDay = number(data.calendarDay) && data.calendarDay >= 0
      ? Math.floor(data.calendarDay)
      : 0;
    this.version = STATE_VERSION;
    this.engineOn = data.engineOn !== false;
    this.gear = normalizeGear(data.gear);
    this.headlightsOn = data.headlightsOn !== false;
    // Pre-flag saves: treat as acquired so Continue keeps truck fast travel.
    this.truckAcquired = typeof data.truckAcquired === 'boolean'
      ? data.truckAcquired
      : true;
    this.timeSeconds = timeSeconds;
    this.calendarDay = calendarDay;
    this.fuelLitres = number(data.fuelLitres) ? Math.max(0, data.fuelLitres) : null;
    this.odometerMetres = number(data.odometerMetres) ? Math.max(0, data.odometerMetres) : 0;
    this.odometerMiles = number(data.odometerMiles) ? Math.max(0, data.odometerMiles) : null;
    this.gameSettings = normalizeGameSettings(data.gameSettings);
    this.inventory = normalizeInventorySnapshot(data.inventory);
    this.vehicleEquipment = normalizeVehicleEquipment(data.vehicleEquipment);
    // Saves from before this block existed load as "driving the truck".
    this.playerMode = normalizePlayerMode(data.playerMode);
    this.playerPose = normalizePlayerPose(data.playerPose);
    this.camera = normalizeCameraState(data.camera);
    this.dynamics = normalizeDynamics(data.dynamics);

    if (legacy) {
      this.playerMode = 'vehicle';
      this.playerPose = null;
      this.camera = null;
      this.dynamics = null;
      this.districtId = 'fort-sable';
      this.position = spawnPosition();
      this.rotation = spawnRotation();
      this.discoveredDistricts = ['fort-sable'];
      this.discoveredLocations = [];
      this.objects = {};
      this.fuelLitres = null;
      this.odometerMetres = 0;
      this.odometerMiles = null;
      this.inventory = { items: [] };
      this.vehicleEquipment = null;
      this.gameSettings = { ...DEFAULT_GAME_SETTINGS };
      return true;
    }

    const rawDistrict = data.districtId;
    this.districtId = RETIRED_SUB_DISTRICTS.has(rawDistrict) ? 'fort-sable' : rawDistrict;
    this.position = { x: position.x, y: position.y, z: position.z };
    this.rotation = { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w };
    this.discoveredDistricts = data.discoveredDistricts.filter(
      (id) => typeof id === 'string' && !RETIRED_SUB_DISTRICTS.has(id),
    );
    this.discoveredLocations = [...new Set(data.discoveredLocations
      .filter((id) => typeof id === 'string')
      .map((id) => MERGED_LOCATIONS.get(id) ?? id))];
    for (const id of data.discoveredDistricts || []) {
      if (RETIRED_SUB_DISTRICTS.has(id) && !this.discoveredLocations.includes(id)) {
        this.discoveredLocations.push(id);
      }
    }
    if (RETIRED_SUB_DISTRICTS.has(rawDistrict) && !this.discoveredLocations.includes(rawDistrict)) {
      this.discoveredLocations.push(rawDistrict);
    }
    this.objects = objects;
    if (!this.discoveredDistricts.includes(this.districtId)) {
      this.discoveredDistricts.push(this.districtId);
    }
    return true;
  }

  /**
   * Set `districtId` from the player's world XZ.
   * Call with the controlled actor: on-foot body, or the truck while driving.
   * Does not change `districtId` when the point lies outside every district.
   * @param {number} x
   * @param {number} z
   */
  setDistrictFromPlayerAt(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const district = districtAt(x, z);
    if (!district) return;
    if (district.id !== this.districtId) {
      this.districtId = district.id;
    }
    this.discoverDistrict(district.id);
  }

  discoverDistrict(id) {
    if (!this.discoveredDistricts.includes(id)) this.discoveredDistricts.push(id);
  }

  discoverLocation(id) {
    if (!this.discoveredLocations.includes(id)) this.discoveredLocations.push(id);
  }

  objectState(id) {
    return this.objects[id] ?? null;
  }

  setObject(id, value) {
    if (!OBJECT_STATES.has(value)) return;
    this.objects[id] = value;
  }
}
