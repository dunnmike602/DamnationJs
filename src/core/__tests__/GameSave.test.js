import { Group } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSave } from '../GameSave.js';
import { audioMixer, holdGameAudio, releaseAllGameAudio, releaseGameAudio } from '../../audio/AudioMixer.js';
import { WorldState } from '../../world/WorldState.js';
import { DoorState, applyDoorProtocol } from '../../world/doors.js';
import { installFakeDom } from './helpers/fakeDom.js';
import {
  FakeCamera,
  FakePlayer,
  FakeTruck,
  calls,
  makeHud,
  makeWorld,
  resetCalls,
  track,
} from './helpers/fakes.js';

let dom;

beforeEach(() => {
  dom = installFakeDom();
  resetCalls();
});

afterEach(() => {
  releaseAllGameAudio();
  dom.restore();
});

/**
 * A GameSave with real WorldState and fake collaborators.
 * The callbacks record their calls in the shared `calls` list.
 */
function makeSave({ onFoot = true } = {}) {
  const state = new WorldState();
  const truck = new FakeTruck();
  const player = new FakePlayer();
  const cameraRig = new FakeCamera();
  const hud = makeHud();
  const world = makeWorld();
  const inventory = {
    toJSON: () => ({ items: [] }),
    applyJSON: track('inventory.applyJSON'),
  };
  const input = {
    profile: 'vehicle',
    setProfile: track('input.setProfile', function setProfile(name) {
      input.profile = name;
    }),
  };
  const physics = { world: { getRigidBody: () => null, removeRigidBody: () => {} } };
  const session = {
    footPose: /** @type {any} */ (null),
    snap: false,
    leaveCleared: 0,
  };
  const deps = {
    state,
    truck,
    player,
    cameraRig,
    hud,
    inventory,
    world,
    input,
    physics,
    setDisplayMode: track('setDisplayMode', (mode) => cameraRig.setDisplayMode(mode)),
    hidePrompts: track('hidePrompts'),
    clearLeaveSequence: track('clearLeaveSequence', () => {
      session.leaveCleared += 1;
    }),
    snapCamera: track('snapCamera', () => {
      session.snap = true;
    }),
    getFootPose: () => session.footPose,
    setFootPose: (pose) => {
      session.footPose = pose;
    },
    refreshMapHideList: track('refreshMapHideList'),
  };
  if (onFoot) player.spawnAt({ x: 7, y: 2, z: 9, yaw: 1.2 });
  resetCalls();
  return { save: new GameSave(deps), deps, session };
}

describe('GameSave capture', () => {
  it('records the pose of the player on foot', () => {
    const { save, deps } = makeSave();
    deps.player.pitch = 0.2;
    save.captureActor();
    expect(deps.state.playerMode).toBe('foot');
    expect(deps.state.playerPose).toMatchObject({ x: 7, y: 2, z: 9, yaw: 1.2, pitch: 0.2 });
  });

  it('records the last foot pose of a driver', () => {
    const { save, deps, session } = makeSave({ onFoot: false });
    session.footPose = { x: 3, z: 4, yaw: 5 };
    save.captureActor();
    expect(deps.state.playerMode).toBe('vehicle');
    expect(deps.state.playerPose).toMatchObject({ x: 3, z: 4, yaw: 5, pitch: 0 });
    expect(deps.state.playerPose.y).toBeNull();
  });

  it('records no pose for a driver without a foot pose', () => {
    const { save, deps } = makeSave({ onFoot: false });
    save.captureActor();
    expect(deps.state.playerPose).toBeNull();
  });

  it('records the settings of the game', () => {
    const { save, deps } = makeSave();
    deps.hud.dashSize = 'small';
    save.captureGameSettings();
    expect(deps.state.gameSettings.dashSize).toBe('small');
  });

  it('records the dynamics of the loadouts and of the truck', () => {
    const { save, deps } = makeSave();
    deps.player.running = true;
    save.captureDynamics();
    expect(deps.state.dynamics.player.running).toBe(true);
    expect(calls).toContain('truck.combatant.snapshot');
    expect(calls).toContain('player.combatant.snapshot');
    expect(calls).toContain('truck.snapshotDynamics');
    expect(deps.state.dynamics.loadouts).toHaveProperty('truck');
    expect(deps.state.dynamics.loadouts).toHaveProperty('player');
  });

  it('records the whole game in a fixed order before it writes', () => {
    const { save, deps } = makeSave();
    deps.state.quickSave = vi.fn(() => {
      calls.push('state.quickSave');
      return true;
    });
    deps.world.time.seconds = 100;
    deps.world.time.calendarDay = 4;
    expect(save.saveProgress()).toBe(true);
    expect(calls.indexOf('truck.snapshotDynamics')).toBeGreaterThan(-1);
    expect(calls.indexOf('truck.snapshotDynamics')).toBeLessThan(calls.indexOf('state.quickSave'));
    expect(deps.state.timeSeconds).toBe(100);
    expect(deps.state.calendarDay).toBe(4);
  });

  it('reports a failed quick save and a failed named save', () => {
    const { save, deps } = makeSave();
    deps.state.quickSave = vi.fn(() => false);
    deps.state.namedSave = vi.fn(() => false);
    expect(save.saveProgress()).toBe(false);
    expect(deps.hud.flash).toHaveBeenCalledWith('Quicksave failed');
    expect(save.saveNamedProgress('A')).toBe(false);
    expect(deps.hud.flash).toHaveBeenCalledWith('Save failed');
  });

  it('reports a quick save that worked', () => {
    const { save, deps } = makeSave();
    deps.state.quickSave = vi.fn(() => true);
    expect(save.saveProgress()).toBe(true);
    expect(deps.hud.flash).toHaveBeenCalledWith('Quicksaving', null, 450);
    expect(deps.hud.flash).not.toHaveBeenCalledWith('Quicksaved');
  });

  it('pauses every playing game sound for the quick save and resumes it afterwards', () => {
    const { save, deps } = makeSave();
    const mixerContext = {
      state: 'running',
      suspend: vi.fn(async () => { mixerContext.state = 'suspended'; }),
      resume: vi.fn(async () => { mixerContext.state = 'running'; }),
    };
    const droneContext = {
      state: 'running',
      suspend: vi.fn(async () => { droneContext.state = 'suspended'; }),
      resume: vi.fn(async () => { droneContext.state = 'running'; }),
    };
    const previous = audioMixer.context;
    audioMixer.context = mixerContext;
    deps.world.droneSounds = { listener: { context: droneContext } };
    deps.state.quickSave = vi.fn(() => {
      expect(mixerContext.suspend).toHaveBeenCalledOnce();
      expect(droneContext.suspend).toHaveBeenCalledOnce();
      expect(mixerContext.resume).not.toHaveBeenCalled();
      expect(droneContext.resume).not.toHaveBeenCalled();
      return true;
    });
    try {
      expect(save.saveProgress()).toBe(true);
      expect(mixerContext.resume).toHaveBeenCalledOnce();
      expect(droneContext.resume).toHaveBeenCalledOnce();
    } finally {
      audioMixer.context = previous;
    }
  });

  it('leaves game audio held when a save finishes during pause', () => {
    const { save, deps } = makeSave();
    const mixerContext = {
      state: 'running',
      suspend: vi.fn(async () => { mixerContext.state = 'suspended'; }),
      resume: vi.fn(async () => { mixerContext.state = 'running'; }),
    };
    const previous = audioMixer.context;
    audioMixer.context = mixerContext;
    deps.state.quickSave = vi.fn(() => true);
    try {
      holdGameAudio();
      expect(save.saveProgress()).toBe(true);
      expect(mixerContext.resume).not.toHaveBeenCalled();
      releaseGameAudio();
      expect(mixerContext.resume).toHaveBeenCalledOnce();
    } finally {
      audioMixer.context = previous;
    }
  });

  it('reports a named save that worked', () => {
    const { save, deps } = makeSave();
    deps.state.namedSave = vi.fn(() => true);
    expect(save.saveNamedProgress('A')).toBe(true);
    expect(deps.state.namedSave).toHaveBeenCalledWith('A');
    expect(deps.hud.flash).toHaveBeenCalledWith('Saved');
  });
});

describe('GameSave restore', () => {
  it('does nothing for the dynamics when the state has none', () => {
    const { save, deps } = makeSave();
    deps.state.dynamics = null;
    save.restoreDynamics();
    save.restoreMovableObjects();
    expect(calls).toEqual([]);
  });

  it('restores the loadouts and the truck motion', () => {
    const { save, deps } = makeSave();
    save.captureDynamics();
    resetCalls();
    save.restoreDynamics();
    expect(calls).toEqual([
      'truck.combatant.restore',
      'player.combatant.restore',
      'truck.restoreDynamics',
    ]);
  });

  it('hides the prompts and ends the leave sequence on an actor restore', () => {
    const { save, deps, session } = makeSave();
    deps.state.playerMode = 'vehicle';
    deps.state.playerPose = null;
    session.footPose = { x: 1, z: 1, yaw: 1 };
    save.restoreActor();
    expect(calls.slice(0, 2)).toEqual(['clearLeaveSequence', 'hidePrompts']);
    expect(session.leaveCleared).toBe(1);
    expect(session.footPose).toBeNull();
    expect(session.snap).toBe(true);
    expect(deps.cameraRig.placed).toBe(false);
  });

  it('puts a foot save back on foot with only the acquired truck driver door open', () => {
    const { save, deps } = makeSave({ onFoot: false });
    const model = new Group();
    deps.truck.model = model;
    const doors = applyDoorProtocol(model, [
      { id: 'DOOR_L', state: DoorState.LockedClosed },
      { id: 'DOOR_R', state: DoorState.Open },
    ]);
    deps.truck.isAcquired = true;
    deps.state.playerMode = 'foot';
    deps.state.playerPose = { x: 4, y: 3, z: 6, yaw: 0.5, pitch: 0.25 };
    deps.state.camera = null;
    save.restoreActor();
    expect(doors.map(({ state }) => state)).toEqual([DoorState.Open, DoorState.LockedClosed]);
    expect(deps.player.spawnAt).toHaveBeenCalledWith({ x: 4, y: 3, z: 6, yaw: 0.5 });
    expect(deps.player.pitch).toBe(0.25);
    expect(deps.cameraRig.onFoot).toBe(true);
    expect(deps.cameraRig.displayMode).toBe('exterior');
    expect(deps.input.profile).toBe('onFoot');
    expect(deps.hud.setCockpitAvailable).toHaveBeenCalledWith(false);
    deps.truck.isAcquired = false;
    save.restoreActor();
    expect(doors.every(({ state }) => state === DoorState.LockedClosed)).toBe(true);
  });

  it('spawns the player at the truck for a foot save without a pose', () => {
    const { save, deps } = makeSave({ onFoot: false });
    deps.state.playerMode = 'foot';
    deps.state.playerPose = null;
    save.restoreActor();
    expect(deps.player.spawn).toHaveBeenCalledWith(deps.truck);
  });

  it('restores a saved on-foot position above new terrain when the saved capsule is buried', () => {
    const { save, deps } = makeSave();
    deps.state.playerMode = 'foot';
    deps.state.playerPose = { x: 150, y: 7, z: 125, yaw: 0.5, pitch: 0.25 };
    deps.world.terrain = { heightAt: () => 15 };
    deps.player.halfHeight = 0.6;
    deps.player.radius = 0.28;
    save.restoreActor();
    expect(deps.player.spawnAt).toHaveBeenLastCalledWith({ x: 150, y: undefined, z: 125, yaw: 0.5 });
    expect(deps.state.playerPose.y).toBe(7);
    deps.state.playerPose.y = 16;
    save.restoreActor();
    expect(deps.player.spawnAt).toHaveBeenLastCalledWith({ x: 150, y: 16, z: 125, yaw: 0.5 });
  });

  it('puts a vehicle save back in the truck and stores the foot pose', () => {
    const { save, deps, session } = makeSave();
    deps.state.playerMode = 'vehicle';
    deps.state.playerPose = { x: 8, y: null, z: 9, yaw: 2, pitch: 0 };
    deps.state.camera = { displayMode: 'cockpit', review: 'follow', chaseYaw: 1, pitch: 1, distance: 1, fov: null };
    save.restoreActor();
    expect(deps.player.standDown).toHaveBeenCalled();
    expect(session.footPose).toEqual({ x: 8, z: 9, yaw: 2 });
    expect(deps.input.profile).toBe('vehicle');
    expect(deps.hud.setCockpitAvailable).toHaveBeenCalledWith(true);
    expect(deps.cameraRig.displayMode).toBe('cockpit');
    // The cockpit view keeps its own camera values.
    expect(deps.cameraRig.chaseYaw).toBe(0);
  });

  it('applies the field of view only for a foot save', () => {
    const { save, deps } = makeSave();
    deps.state.playerMode = 'foot';
    deps.state.playerPose = { x: 0, y: 1, z: 0, yaw: 0, pitch: 0 };
    deps.state.camera = { displayMode: 'exterior', review: 'follow', chaseYaw: 0, pitch: 0.3, distance: 14, fov: 77 };
    save.restoreActor();
    expect(deps.cameraRig.camera.fov).toBe(77);
    deps.state.playerMode = 'vehicle';
    deps.state.camera = { displayMode: 'exterior', review: 'follow', chaseYaw: 0, pitch: 0.3, distance: 14, fov: 33 };
    save.restoreActor();
    expect(deps.cameraRig.camera.fov).toBe(77);
  });
});

describe('GameSave round trip', () => {
  function configure(deps) {
    deps.player.pitch = 0.1;
    deps.player.running = true;
    deps.cameraRig.chaseYaw = 0.7;
    deps.truck.fuel.amount = 55;
    deps.truck.engineOn = true;
    deps.truck.gear = 'D';
    deps.truck.headlightsOn = true;
    deps.truck.odometerMiles = 123;
    deps.truck.fuel.odometerMetres = 500;
    deps.world.time.seconds = 9000;
    deps.world.time.calendarDay = 2;
  }

  it('returns false for a slot that does not exist', () => {
    const { save } = makeSave();
    expect(save.loadProgress('missing')).toBe(false);
    expect(calls).not.toContain('truck.physics.place');
  });

  it('lifts a buried saved truck but preserves its horizontal pose and rotation', () => {
    const { save, deps } = makeSave();
    deps.state.position = { x: -180, y: 8, z: -130 };
    const rotation = deps.state.rotation;
    deps.world.terrain = { heightAt: () => 21 };
    deps.truck.physics.chassisYOnTerrain = vi.fn(() => 22);
    expect(save.applyLoadedState()).toBe(true);
    expect(deps.truck.physics.place).toHaveBeenLastCalledWith({ x: -180, y: 22.2, z: -130 }, rotation);
    expect(deps.state.position.y).toBe(8);
    deps.state.position.y = 25;
    expect(save.applyLoadedState()).toBe(true);
    expect(deps.truck.physics.place).toHaveBeenLastCalledWith({ x: -180, y: 25, z: -130 }, rotation);
  });

  it('returns false when there is no save to continue', () => {
    const { save } = makeSave();
    expect(save.loadProgress()).toBe(false);
  });

  it('restores what a named save recorded', () => {
    const { save, deps, session } = makeSave();
    configure(deps);
    expect(save.saveNamedProgress('Slot')).toBeTruthy();
    const id = deps.state.listSaveSlots()[0].id;

    deps.world.time.seconds = 1;
    deps.world.time.calendarDay = 0;
    deps.cameraRig.chaseYaw = 0;
    deps.player.running = false;
    deps.truck.odometerMiles = 0;
    deps.truck.fuel.odometerMetres = 0;
    resetCalls();

    expect(save.loadProgress(id)).toBe(true);
    expect(deps.world.time.seconds).toBe(9000);
    expect(deps.world.time.calendarDay).toBe(2);
    expect(deps.player.running).toBe(true);
    expect(deps.player.pitch).toBe(0.1);
    expect(deps.cameraRig.chaseYaw).toBe(0.7);
    expect(deps.truck.odometerMiles).toBe(123);
    expect(deps.truck.fuel.odometerMetres).toBe(500);
    expect(deps.truck.engineOn).toBe(true);
    expect(deps.truck.setGear).toHaveBeenLastCalledWith('D');
    expect(deps.truck.setHeadlights).toHaveBeenLastCalledWith(true);
    expect(deps.truck.fuel.setAmount).toHaveBeenLastCalledWith(55);
    expect(session.snap).toBe(true);
  });

  it('restores the parts in a fixed order', () => {
    const { save, deps } = makeSave();
    configure(deps);
    save.saveNamedProgress('Slot');
    const id = deps.state.listSaveSlots()[0].id;
    resetCalls();
    save.loadProgress(id);
    const wanted = [
      'truck.physics.place',
      'refreshMapHideList',
      'truck.fuel.setAmount',
      'truck.setGear',
      'truck.setHeadlights',
      'inventory.applyJSON',
      'world.refresh',
      'truck.combatant.restore',
      'truck.restoreDynamics',
      'clearLeaveSequence',
      'player.spawnAt',
    ];
    const order = calls.filter((entry) => wanted.includes(entry));
    expect(order).toEqual([...new Set(order)]);
    expect([...new Set(order)]).toEqual(wanted);
  });

  it('focuses the terrain on the player for a foot save and on the truck for a vehicle save', () => {
    const foot = makeSave();
    foot.save.saveNamedProgress('Foot');
    foot.save.loadProgress(foot.deps.state.listSaveSlots()[0].id);
    expect(foot.deps.world.refresh).toHaveBeenLastCalledWith({ x: 7, y: 2, z: 9 });

    const truck = makeSave({ onFoot: false });
    truck.save.saveNamedProgress('Truck');
    truck.save.loadProgress(truck.deps.state.listSaveSlots()[0].id);
    expect(truck.deps.world.refresh).toHaveBeenLastCalledWith({ x: 10, y: 1, z: 20 });
  });

  it('fills the tank when the save has no fuel value', () => {
    const { save, deps } = makeSave();
    save.saveNamedProgress('Slot');
    const registry = JSON.parse(globalThis.localStorage.getItem('damnation-saves'));
    for (const slot of registry.slots) delete slot.data.fuelLitres;
    delete registry.checksum;
    globalThis.localStorage.setItem('damnation-saves', JSON.stringify(registry));
    expect(save.loadProgress(deps.state.listSaveSlots()[0].id)).toBe(true);
    expect(deps.truck.fuel.fill).toHaveBeenCalled();
  });

  it('loads an old save without dynamics, actor and camera fields', () => {
    const { save, deps } = makeSave();
    save.saveNamedProgress('Old');
    const registry = JSON.parse(globalThis.localStorage.getItem('damnation-saves'));
    for (const slot of registry.slots) {
      delete slot.data.dynamics;
      delete slot.data.playerMode;
      delete slot.data.playerPose;
      delete slot.data.camera;
      delete slot.data.odometerMiles;
    }
    delete registry.checksum;
    globalThis.localStorage.setItem('damnation-saves', JSON.stringify(registry));
    resetCalls();
    expect(save.loadProgress(deps.state.listSaveSlots()[0].id)).toBe(true);
    expect(calls).not.toContain('truck.restoreDynamics');
    expect(deps.player.active).toBe(false);
    expect(deps.cameraRig.onFoot).toBe(false);
  });
});

describe('GameSave saveForFailure', () => {
  it('stores a new quick save slot and returns the data', () => {
    const { save, deps } = makeSave();
    deps.world.time.seconds = 321;
    const result = save.saveForFailure();
    expect(result.stored).toBe(true);
    expect(result.problem).toBeNull();
    expect(result.data.timeSeconds).toBe(321);
    const slots = deps.state.listSaveSlots();
    expect(slots).toHaveLength(1);
    expect(slots[0].name).toBe('QuickSave');
  });

  it('keeps the earlier saves', () => {
    const { save, deps } = makeSave();
    save.saveNamedProgress('Before');
    save.saveForFailure();
    expect(deps.state.listSaveSlots()).toHaveLength(2);
  });

  it('does not show a message on the display', () => {
    const { save, deps } = makeSave();
    deps.hud.flash.mockClear?.();
    resetCalls();
    save.saveForFailure();
    expect(calls).not.toContain('hud.flash');
  });

  it('still returns the data when a part of the game cannot be recorded', () => {
    const { save, deps } = makeSave();
    const original = deps.state.capture.bind(deps.state);
    deps.state.capture = () => {
      throw new Error('capture broken');
    };
    const result = save.saveForFailure();
    deps.state.capture = original;
    expect(result.data).not.toBeNull();
    expect(result.stored).toBe(true);
    expect(result.problem).toContain('capture broken');
  });

  it('returns the data when the browser cannot store it', () => {
    const { save, deps } = makeSave();
    deps.state.saveSystem.quickSave = () => false;
    const result = save.saveForFailure();
    expect(result.stored).toBe(false);
    expect(result.data).not.toBeNull();
    expect(result.problem).toContain('did not store');
  });

  it('does not throw when the storage throws', () => {
    const { save, deps } = makeSave();
    deps.state.saveSystem.quickSave = () => {
      throw new Error('storage blocked');
    };
    const result = save.saveForFailure();
    expect(result.stored).toBe(false);
    expect(result.problem).toContain('storage blocked');
  });

  it('does not throw when the state cannot be built', () => {
    const { save, deps } = makeSave();
    deps.state.toJSON = () => {
      throw new Error('state broken');
    };
    const result = save.saveForFailure();
    expect(result).toMatchObject({ data: null, stored: false });
    expect(result.problem).toContain('state broken');
  });
});

describe('GameSave loadSaveData', () => {
  it('puts uploaded world data into the live game without a new slot', () => {
    const { save, deps } = makeSave();
    deps.world.time.seconds = 777;
    const data = deps.state.toJSON();
    data.timeSeconds = 900;
    resetCalls();
    expect(save.loadSaveData(data)).toBe(true);
    expect(deps.world.time.seconds).toBe(900);
    expect(calls).toContain('refreshMapHideList');
    expect(deps.state.listSaveSlots()).toHaveLength(0);
  });

  it('refuses data that is not a valid save', () => {
    const { save, deps } = makeSave();
    resetCalls();
    expect(save.loadSaveData({ version: 'x' })).toBe(false);
    expect(calls).not.toContain('refreshMapHideList');
    expect(deps.world.time.paused).toBe(false);
  });
});