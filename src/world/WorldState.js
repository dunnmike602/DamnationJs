import { SaveSystem } from '../systems/SaveSystem.js';
import { terrainHeight } from '../environment/terrainHeight.js';
import { districtById } from './districts.js';
import { SPAWN } from './fortSable.js';
import { START_SECONDS } from './WorldTime.js';
import {
  DEFAULT_GAME_SETTINGS,
  normalizeGameSettings,
} from '../systems/GameSettings.js';

export const STATE_VERSION = 1;
const OBJECT_STATES = new Set(['open', 'taken', 'destroyed', 'on']);

function number(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

const LEGACY_DISTRICTS = new Set(['flat-yard', 'the-alley']);

function spawnPosition() {
  return {
    x: SPAWN.x,
    y: terrainHeight(SPAWN.x, SPAWN.z) + 2.2,
    z: SPAWN.z,
  };
}

/** Non-mutating check used by applyJSON and CONTINUE visibility. */
export function validateSaveData(data) {
  if (!data || data.version !== STATE_VERSION) return false;
  const legacy = LEGACY_DISTRICTS.has(data.districtId);
  if (!legacy && !districtById(data.districtId)) return false;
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
    districtId: 'fort-sable',
    position: spawnPosition(),
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    engineOn: false,
    headlightsOn: true,
    discoveredDistricts: ['fort-sable'],
    discoveredLocations: [],
    objects: {},
    timeSeconds: START_SECONDS,
    calendarDay: 0,
    fuelLitres: null,
    odometerMetres: 0,
    odometerMiles: null,
    /** @type {import('../systems/GameSettings.js').GameSettingsData} */
    gameSettings: { ...DEFAULT_GAME_SETTINGS },
  };
}

export class WorldState {
  constructor(saveSystem = new SaveSystem()) {
    this.saveSystem = saveSystem;
    Object.assign(this, freshState());
  }

  capture(truck) {
    const position = truck.physics.currPos;
    const rotation = truck.physics.currQuat;
    this.position = { x: position.x, y: position.y, z: position.z };
    this.rotation = { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w };
    this.engineOn = truck.engineOn;
    this.headlightsOn = truck.headlightsOn;
    if (truck.fuel) {
      this.fuelLitres = truck.fuel.amount;
      this.odometerMetres = truck.fuel.odometerMetres;
    }
    if (typeof truck.odometerMiles === 'number' && Number.isFinite(truck.odometerMiles)) {
      this.odometerMiles = Math.max(0, truck.odometerMiles);
    }
  }

  toJSON() {
    return {
      version: this.version,
      districtId: this.districtId,
      position: { ...this.position },
      rotation: { ...this.rotation },
      engineOn: this.engineOn,
      headlightsOn: this.headlightsOn,
      discoveredDistricts: [...this.discoveredDistricts],
      discoveredLocations: [...this.discoveredLocations],
      objects: { ...this.objects },
      timeSeconds: this.timeSeconds,
      calendarDay: Math.max(0, Math.floor(this.calendarDay) || 0),
      fuelLitres: typeof this.fuelLitres === 'number' && Number.isFinite(this.fuelLitres)
        ? this.fuelLitres
        : null,
      odometerMetres: number(this.odometerMetres) ? Math.max(0, this.odometerMetres) : 0,
      odometerMiles: number(this.odometerMiles) ? Math.max(0, this.odometerMiles) : null,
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

  /** Create a new QuickSave_#### slot immediately. */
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
    this.headlightsOn = data.headlightsOn !== false;
    this.timeSeconds = timeSeconds;
    this.calendarDay = calendarDay;
    this.fuelLitres = number(data.fuelLitres) ? Math.max(0, data.fuelLitres) : null;
    this.odometerMetres = number(data.odometerMetres) ? Math.max(0, data.odometerMetres) : 0;
    this.odometerMiles = number(data.odometerMiles) ? Math.max(0, data.odometerMiles) : null;
    this.gameSettings = normalizeGameSettings(data.gameSettings);

    if (legacy) {
      this.districtId = 'fort-sable';
      this.position = spawnPosition();
      this.rotation = { x: 0, y: 0, z: 0, w: 1 };
      this.discoveredDistricts = ['fort-sable'];
      this.discoveredLocations = [];
      this.objects = {};
      this.fuelLitres = null;
      this.odometerMetres = 0;
      this.odometerMiles = null;
      this.gameSettings = { ...DEFAULT_GAME_SETTINGS };
      return true;
    }

    this.districtId = data.districtId;
    this.position = { x: position.x, y: position.y, z: position.z };
    this.rotation = { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w };
    this.discoveredDistricts = data.discoveredDistricts.filter((id) => typeof id === 'string');
    this.discoveredLocations = data.discoveredLocations.filter((id) => typeof id === 'string');
    this.objects = objects;
    if (!this.discoveredDistricts.includes(this.districtId)) {
      this.discoveredDistricts.push(this.districtId);
    }
    return true;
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
