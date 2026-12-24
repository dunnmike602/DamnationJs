import { beforeEach, describe, expect, it } from 'vitest';
import { BASE_OFFSET } from '../fortSableScale.js';
import { SaveSystem } from '../../systems/SaveSystem.js';
import {
  STATE_VERSION,
  WorldState,
  freshState,
  validateSaveData,
} from '../WorldState.js';

function memoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: (key) => { map.delete(key); },
    clear: () => { map.clear(); },
    key: (index) => [...map.keys()][index] ?? null,
    get length() { return map.size; },
  };
}

function makeTruck(overrides = {}) {
  return {
    physics: {
      currPos: { x: 12, y: 3, z: -8 },
      currQuat: { x: 0, y: 0.2, z: 0, w: 0.98 },
    },
    engineOn: true,
    gear: 'D',
    headlightsOn: true,
    isAcquired: true,
    fuel: { amount: 42.5, odometerMetres: 1200 },
    odometerMiles: 88,
    inventory: null,
    ...overrides,
  };
}

describe('WorldState capture / applyJSON round-trip', () => {
  /** @type {WorldState} */
  let state;

  beforeEach(() => {
    state = new WorldState(new SaveSystem(memoryStorage()));
  });

  it('records the truck and restores it from JSON', () => {
    state.capture(makeTruck());
    state.captureActor({
      mode: 'foot',
      pose: { x: 1, y: 2, z: 3, yaw: 0.4, pitch: 0.1 },
      camera: {
        displayMode: 'exterior',
        review: 'follow',
        chaseYaw: 0.5,
        pitch: 0.3,
        distance: 16,
        fov: 58,
      },
    });
    state.timeSeconds = 12345;
    state.calendarDay = 3;
    state.discoveredLocations = ['armoury'];
    state.objects = { 'switch-a': 'on' };

    const json = JSON.parse(JSON.stringify(state.toJSON()));
    expect(validateSaveData(json)).toBe(true);
    expect(json.version).toBe(STATE_VERSION);

    const loaded = new WorldState(new SaveSystem(memoryStorage()));
    expect(loaded.applyJSON(json)).toBe(true);
    expect(loaded.position).toEqual({ x: 12, y: 3, z: -8 });
    expect(loaded.rotation).toMatchObject({ y: 0.2, w: 0.98 });
    expect(loaded.engineOn).toBe(true);
    expect(loaded.gear).toBe('D');
    expect(loaded.headlightsOn).toBe(true);
    expect(loaded.truckAcquired).toBe(true);
    expect(loaded.fuelLitres).toBe(42.5);
    expect(loaded.odometerMetres).toBe(1200);
    expect(loaded.odometerMiles).toBe(88);
    expect(loaded.playerMode).toBe('foot');
    expect(loaded.playerPose).toEqual({ x: 1, y: 2, z: 3, yaw: 0.4, pitch: 0.1 });
    expect(loaded.camera?.chaseYaw).toBe(0.5);
    expect(loaded.timeSeconds).toBe(12345);
    expect(loaded.calendarDay).toBe(3);
    expect(loaded.discoveredLocations).toEqual(['armoury']);
    expect(loaded.objects).toEqual({ 'switch-a': 'on' });
  });

  it('keeps discoveries of individual generators as one array discovery', () => {
    const json = state.toJSON();
    json.discoveredLocations = ['armoury', 'generator-02', 'generator-03'];
    expect(state.applyJSON(json)).toBe(true);
    expect(state.discoveredLocations).toEqual(['armoury', 'generator']);
    expect(state.applyJSON(state.toJSON())).toBe(true);
    expect(state.discoveredLocations).toEqual(['armoury', 'generator']);
  });

  it('keeps discoveries of individual hangars as one area discovery', () => {
    const json = state.toJSON();
    json.discoveredLocations = ['armoury', 'hangar-02', 'hangar-03'];
    expect(state.applyJSON(json)).toBe(true);
    expect(state.discoveredLocations).toEqual(['armoury', 'hangar']);
    expect(state.toJSON().discoveredLocations).toEqual(['armoury', 'hangar']);
  });

  it('captures inventory from the inventory argument', () => {
    state.capture(makeTruck(), { toJSON: () => ({ items: [{ id: 'kit' }] }) });
    expect(state.inventory).toEqual({ items: [{ id: 'kit' }] });
    const loaded = new WorldState(new SaveSystem(memoryStorage()));
    expect(loaded.applyJSON(state.toJSON())).toBe(true);
    expect(loaded.inventory).toEqual({ items: [{ id: 'kit' }] });
  });

  it('survives a quick save and a slot load', () => {
    state.capture(makeTruck({ fuel: { amount: 10, odometerMetres: 5 } }));
    state.captureActor({ mode: 'vehicle', pose: { x: 9, z: 8, yaw: 1 } });
    expect(state.quickSave()).toBe(true);
    const id = state.listSaveSlots()[0].id;

    const other = new WorldState(state.saveSystem);
    expect(other.loadSlot(id)).toBe(true);
    expect(other.fuelLitres).toBe(10);
    expect(other.playerMode).toBe('vehicle');
    expect(other.playerPose).toMatchObject({ x: 9, z: 8, yaw: 1 });
  });

  it('loads the newest slot when load() has no id', () => {
    const now = Date.now();
    const stamp = globalThis.Date;
    globalThis.Date = class extends stamp {
      constructor(...args) {
        if (args.length === 0) super(now);
        else super(...args);
      }
      static now() {
        return Date._t;
      }
    };
    Date._t = now;
    try {
      state.capture(makeTruck({ fuel: { amount: 1, odometerMetres: 0 } }));
      state.namedSave('First');
      Date._t = now + 1000;
      state.capture(makeTruck({ fuel: { amount: 99, odometerMetres: 0 } }));
      state.namedSave('Second');

      const loaded = new WorldState(state.saveSystem);
      expect(loaded.load()).toBe(true);
      expect(loaded.fuelLitres).toBe(99);
    } finally {
      globalThis.Date = stamp;
    }
  });

  it('rejects JSON that is not a save', () => {
    expect(state.applyJSON(null)).toBe(false);
    expect(state.applyJSON({})).toBe(false);
    expect(state.applyJSON({ ...freshState(), version: 999 })).toBe(false);
    expect(validateSaveData({ ...freshState(), position: { x: 'a', y: 1, z: 1 } })).toBe(false);
  });

  it('drops object states that are not known', () => {
    const json = state.toJSON();
    json.objects = { good: 'open', bad: 'melted' };
    expect(state.applyJSON(json)).toBe(true);
    expect(state.objects).toEqual({ good: 'open' });
  });

  it('sets districtId from the player point, not from a parked truck elsewhere', () => {
    state.districtId = 'elsewhere';
    state.discoveredDistricts = [];
    // Inside Fort Sable (player).
    state.setDistrictFromPlayerAt(BASE_OFFSET.x, BASE_OFFSET.z);
    expect(state.districtId).toBe('fort-sable');
    expect(state.discoveredDistricts).toContain('fort-sable');
    // Outside every district: keep the last player district.
    state.setDistrictFromPlayerAt(1e6, 1e6);
    expect(state.districtId).toBe('fort-sable');
  });
});
