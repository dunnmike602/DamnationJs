import { SaveSystem } from '../systems/SaveSystem.js';
import { terrainHeight } from '../environment/terrainHeight.js';
import { districtById } from './districts.js';
import { SPAWN } from './fortSable.js';
import { START_SECONDS } from './WorldTime.js';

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
    };
  }

  save() {
    return this.saveSystem.save(this.toJSON());
  }

  load() {
    const data = this.saveSystem.load();
    if (!data) return false;
    return this.applyJSON(data);
  }

  applyJSON(data) {
    if (!data || data.version !== STATE_VERSION) return false;
    const legacy = LEGACY_DISTRICTS.has(data.districtId);
    if (!legacy && !districtById(data.districtId)) return false;
    const position = data.position ?? {};
    const rotation = data.rotation ?? {};
    if (!number(position.x) || !number(position.y) || !number(position.z)) return false;
    if (!number(rotation.x) || !number(rotation.y) || !number(rotation.z) || !number(rotation.w)) return false;
    if (!Array.isArray(data.discoveredDistricts) || !Array.isArray(data.discoveredLocations)) return false;
    if (!data.objects || typeof data.objects !== 'object' || Array.isArray(data.objects)) return false;

    const objects = {};
    for (const [id, value] of Object.entries(data.objects)) {
      if (typeof id === 'string' && OBJECT_STATES.has(value)) objects[id] = value;
    }

    const timeSeconds = number(data.timeSeconds) ? data.timeSeconds : START_SECONDS;
    this.version = STATE_VERSION;
    this.engineOn = data.engineOn !== false;
    this.headlightsOn = data.headlightsOn !== false;
    this.timeSeconds = timeSeconds;

    if (legacy) {
      this.districtId = 'fort-sable';
      this.position = spawnPosition();
      this.rotation = { x: 0, y: 0, z: 0, w: 1 };
      this.discoveredDistricts = ['fort-sable'];
      this.discoveredLocations = [];
      this.objects = {};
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
