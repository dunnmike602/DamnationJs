import { afterEach, describe, expect, it, vi } from 'vitest';
import { calls, createGame, resetCalls, startPlaying, trace } from './helpers/gameHarness.js';

let current = null;

async function setup({ onFoot = true } = {}) {
  current = await createGame();
  startPlaying(current.game, { onFoot });
  resetCalls();
  return current;
}

/** Keep only the calls that a test checks. */
function only(list, labels) {
  return list.filter((entry) => labels.includes(entry));
}

afterEach(() => {
  current?.dispose();
  current = null;
});

describe('saveProgress and saveNamedProgress', () => {
  it('captures the truck, the actor and the dynamics before it writes', async () => {
    const { game } = await setup();
    trace(game.state, 'state', ['capture', 'captureActor', 'captureDynamics', 'quickSave']);
    game.saveProgress();
    expect(only(calls, ['state.capture', 'state.captureActor', 'state.captureDynamics', 'state.quickSave']))
      .toEqual(['state.capture', 'state.captureActor', 'state.captureDynamics', 'state.quickSave']);
    expect(calls[0]).toBe('hud.flash');
  });

  it('writes a named save after the same captures', async () => {
    const { game } = await setup();
    trace(game.state, 'state', ['capture', 'captureActor', 'captureDynamics', 'namedSave']);
    expect(game.saveNamedProgress('Alpha')).toBeTruthy();
    expect(only(calls, ['state.capture', 'state.captureActor', 'state.captureDynamics', 'state.namedSave']))
      .toEqual(['state.capture', 'state.captureActor', 'state.captureDynamics', 'state.namedSave']);
    expect(game.state.listSaveSlots()).toHaveLength(1);
    expect(game.state.listSaveSlots()[0].name).toBe('Alpha');
  });

  it('shows the quick save messages', async () => {
    const { game } = await setup();
    game.state.quickSave = vi.fn(() => true);
    game.saveProgress();
    expect(game.hud.flash).toHaveBeenCalledWith('Quicksaving…');
    expect(game.hud.flash).not.toHaveBeenCalledWith('Quicksave failed');
    game.state.quickSave = vi.fn(() => false);
    expect(game.saveProgress()).toBe(false);
    expect(game.hud.flash).toHaveBeenCalledWith('Quicksave failed');
  });

  it('shows the named save messages', async () => {
    const { game } = await setup();
    game.state.namedSave = vi.fn(() => true);
    game.saveNamedProgress('A');
    expect(game.hud.flash).toHaveBeenCalledWith('Saving…');
    expect(game.hud.flash).toHaveBeenCalledWith('Saved');
    game.state.namedSave = vi.fn(() => false);
    game.saveNamedProgress('B');
    expect(game.hud.flash).toHaveBeenCalledWith('Save failed');
  });

  it('stores the world time, the calendar day and the settings', async () => {
    const { game } = await setup();
    game.world.time.seconds = 4321;
    game.world.time.calendarDay = 3;
    game.hud.dashSize = 'small';
    game.state.quickSave = vi.fn(() => true);
    game.saveProgress();
    expect(game.state.timeSeconds).toBe(4321);
    expect(game.state.calendarDay).toBe(3);
    expect(game.state.gameSettings.dashSize).toBe('small');
  });
});

describe('captureActor', () => {
  it('records the live pose on foot', async () => {
    const { game } = await setup();
    game.player.spawnAt({ x: 7, y: 2, z: 9, yaw: 1.2 });
    game.player.pitch = 0.1;
    game.captureActor();
    expect(game.state.playerMode).toBe('foot');
    expect(game.state.playerPose).toMatchObject({ x: 7, y: 2, z: 9, yaw: 1.2, pitch: 0.1 });
  });

  it('records the last foot pose while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.lastFootPose = { x: 1, z: 2, yaw: 3 };
    game.captureActor();
    expect(game.state.playerMode).toBe('vehicle');
    expect(game.state.playerPose).toMatchObject({ x: 1, z: 2, yaw: 3 });
    expect(game.state.playerPose.y).toBeNull();
  });

  it('records no pose while driving when there was no foot pose', async () => {
    const { game } = await setup({ onFoot: false });
    game.lastFootPose = null;
    game.captureActor();
    expect(game.state.playerMode).toBe('vehicle');
    expect(game.state.playerPose).toBeNull();
  });

  it('records the camera', async () => {
    const { game } = await setup();
    game.cameraRig.chaseYaw = 0.7;
    game.cameraRig.pitch = 0.2;
    game.cameraRig.distance = 9;
    game.captureActor();
    expect(game.state.camera).toMatchObject({
      displayMode: 'exterior',
      review: 'follow',
      chaseYaw: 0.7,
      pitch: 0.2,
      distance: 9,
    });
  });
});

describe('captureDynamics and restoreDynamics', () => {
  it('records the player run state and the loadouts', async () => {
    const { game } = await setup();
    game.player.running = true;
    game.captureDynamics();
    expect(game.state.dynamics).not.toBeNull();
    expect(game.state.dynamics.player.running).toBe(true);
    expect(calls).toContain('truck.snapshotDynamics');
    expect(calls).toContain('truck.combatant.snapshot');
    expect(calls).toContain('player.combatant.snapshot');
  });

  it('restores the loadouts and the truck motion', async () => {
    const { game } = await setup();
    game.captureDynamics();
    resetCalls();
    game.restoreDynamics();
    expect(calls).toContain('truck.combatant.restore');
    expect(calls).toContain('player.combatant.restore');
    expect(calls).toContain('truck.restoreDynamics');
  });

  it('does nothing when the save has no dynamics', async () => {
    const { game } = await setup();
    game.state.dynamics = null;
    game.restoreDynamics();
    game.restoreMovableObjects();
    expect(calls).toEqual([]);
  });
});

describe('restoreActor', () => {
  it('puts the player on foot at the saved pose', async () => {
    const { game } = await setup();
    game.state.playerMode = 'foot';
    game.state.playerPose = { x: 4, y: 3, z: 6, yaw: 0.5, pitch: 0.25 };
    game.state.camera = null;
    game.restoreActor();
    expect(game.player.spawnAt).toHaveBeenCalledWith({ x: 4, y: 3, z: 6, yaw: 0.5 });
    expect(game.player.pitch).toBe(0.25);
    expect(game.cameraRig.onFoot).toBe(true);
    expect(game.input.profile).toBe('onFoot');
    expect(game.hud.setCockpitAvailable).toHaveBeenCalledWith(false);
    expect(game.snapCamera).toBe(true);
    expect(game.cameraRig.placed).toBe(false);
  });

  it('puts the player behind the truck when a foot save has no pose', async () => {
    const { game } = await setup();
    game.state.playerMode = 'foot';
    game.state.playerPose = null;
    game.restoreActor();
    expect(game.player.spawn).toHaveBeenCalledWith(game.truck);
  });

  it('stands the player down and restores the foot pose for a vehicle save', async () => {
    const { game } = await setup();
    game.state.playerMode = 'vehicle';
    game.state.playerPose = { x: 8, y: null, z: 9, yaw: 2, pitch: 0 };
    game.state.camera = null;
    game.restoreActor();
    expect(game.player.standDown).toHaveBeenCalled();
    expect(game.lastFootPose).toEqual({ x: 8, z: 9, yaw: 2 });
    expect(game.cameraRig.onFoot).toBe(false);
    expect(game.input.profile).toBe('vehicle');
    expect(game.hud.setCockpitAvailable).toHaveBeenCalledWith(true);
  });

  it('hides every prompt and ends the leave sequence', async () => {
    const { game } = await setup();
    game.leaveSeq = { phase: 'open', age: 0 };
    game.enterPrompt.hidden = false;
    game.resetPrompt.hidden = false;
    game.startPrompt.hidden = false;
    game.fastTravelPrompt.hidden = false;
    game.state.playerMode = 'vehicle';
    game.state.playerPose = null;
    game.restoreActor();
    expect(game.leaveSeq).toBeNull();
    expect(game.enterPrompt.hidden).toBe(true);
    expect(game.resetPrompt.hidden).toBe(true);
    expect(game.startPrompt.hidden).toBe(true);
    expect(game.fastTravelPrompt.hidden).toBe(true);
  });

  it('restores the camera values outside the cockpit', async () => {
    const { game } = await setup();
    game.state.playerMode = 'vehicle';
    game.state.playerPose = null;
    game.state.camera = {
      displayMode: 'exterior',
      review: 'top',
      chaseYaw: 0.3,
      pitch: 0.4,
      distance: 11,
      fov: null,
    };
    game.restoreActor();
    expect(game.cameraRig.review).toBe('top');
    expect(game.cameraRig.chaseYaw).toBe(0.3);
    expect(game.cameraRig.pitch).toBe(0.4);
    expect(game.cameraRig.distance).toBe(11);
  });

  it('restores the field of view only on foot', async () => {
    const { game } = await setup();
    game.state.playerMode = 'foot';
    game.state.playerPose = { x: 1, y: 1, z: 1, yaw: 0, pitch: 0 };
    game.state.camera = {
      displayMode: 'exterior',
      review: 'follow',
      chaseYaw: 0,
      pitch: 0.3,
      distance: 14,
      fov: 77,
    };
    game.restoreActor();
    expect(game.cameraRig.camera.fov).toBe(77);
  });
});

describe('loadProgress', () => {
  async function savedGame() {
    const context = await setup();
    const { game } = context;
    game.player.spawnAt({ x: 7, y: 2, z: 9, yaw: 1.2 });
    game.player.pitch = 0.1;
    game.player.running = true;
    game.cameraRig.chaseYaw = 0.7;
    game.truck.fuel.amount = 55;
    game.truck.engineOn = true;
    game.truck.gear = 'D';
    game.truck.headlightsOn = true;
    game.world.time.seconds = 9000;
    game.world.time.calendarDay = 2;
    expect(game.saveNamedProgress('Slot')).toBeTruthy();
    const id = game.state.listSaveSlots()[0].id;
    return { ...context, id };
  }

  it('returns false and changes nothing for an unknown slot', async () => {
    const { game } = await setup();
    expect(game.loadProgress('missing')).toBe(false);
    expect(calls).not.toContain('truck.physics.place');
    expect(calls).not.toContain('world.refresh');
  });

  it('returns false when there is no save to continue', async () => {
    const { game } = await setup();
    expect(game.loadProgress()).toBe(false);
  });

  it('restores the fuel before the engine and the gear', async () => {
    const { game, id } = await savedGame();
    resetCalls();
    game.loadProgress(id);
    const order = only(calls, ['truck.fuel.setAmount', 'truck.setGear', 'truck.setHeadlights']);
    expect(order).toEqual(['truck.fuel.setAmount', 'truck.setGear', 'truck.setHeadlights']);
    expect(game.truck.fuel.setAmount).toHaveBeenLastCalledWith(55);
    expect(game.truck.engineOn).toBe(true);
    expect(game.truck.setGear).toHaveBeenLastCalledWith('D');
    expect(game.truck.headlightsOn).toBe(true);
  });

  it('restores the world in a fixed order', async () => {
    const { game, id } = await savedGame();
    resetCalls();
    game.loadProgress(id);
    const order = only(calls, [
      'truck.physics.place',
      'truck.fuel.setAmount',
      'world.refresh',
      'truck.combatant.restore',
      'truck.restoreDynamics',
      'player.spawnAt',
    ]);
    expect(order).toEqual([
      'truck.physics.place',
      'truck.fuel.setAmount',
      'world.refresh',
      'truck.combatant.restore',
      'truck.restoreDynamics',
      'player.spawnAt',
    ]);
  });

  it('restores the clock, the player and the camera', async () => {
    const { game, id } = await savedGame();
    game.world.time.seconds = 1;
    game.world.time.calendarDay = 0;
    game.cameraRig.chaseYaw = 0;
    game.player.running = false;
    game.loadProgress(id);
    expect(game.world.time.seconds).toBe(9000);
    expect(game.world.time.calendarDay).toBe(2);
    expect(game.world.time.paused).toBe(false);
    expect(game.player.spawnAt).toHaveBeenLastCalledWith({ x: 7, y: 2, z: 9, yaw: 1.2 });
    expect(game.player.pitch).toBe(0.1);
    expect(game.player.running).toBe(true);
    expect(game.cameraRig.chaseYaw).toBe(0.7);
    expect(game.snapCamera).toBe(true);
  });

  it('loads the terrain around the player, not around the truck, for a foot save', async () => {
    const { game, id } = await savedGame();
    resetCalls();
    game.loadProgress(id);
    expect(game.world.refresh).toHaveBeenLastCalledWith({ x: 7, y: 2, z: 9 });
  });

  it('continues from the newest save when no slot is given', async () => {
    const { game } = await savedGame();
    expect(game.loadProgress()).toBe(true);
    expect(calls).toContain('truck.physics.place');
  });

  it('restores a vehicle save', async () => {
    const { game } = await setup({ onFoot: false });
    game.lastFootPose = { x: 1, z: 2, yaw: 3 };
    expect(game.saveNamedProgress('Truck')).toBeTruthy();
    const id = game.state.listSaveSlots()[0].id;
    game.lastFootPose = null;
    game.player.spawnAt({ x: 0, z: 0, yaw: 0 });
    game.loadProgress(id);
    expect(game.player.active).toBe(false);
    expect(game.lastFootPose).toEqual({ x: 1, z: 2, yaw: 3 });
    expect(game.input.profile).toBe('vehicle');
  });

  it('keeps the truck acquired state and the odometer', async () => {
    const { game } = await setup();
    game.truck.isAcquired = false;
    game.truck.odometerMiles = 123;
    game.truck.fuel.odometerMetres = 500;
    expect(game.saveNamedProgress('Odo')).toBeTruthy();
    const id = game.state.listSaveSlots()[0].id;
    game.truck.isAcquired = true;
    game.truck.odometerMiles = 0;
    game.truck.fuel.odometerMetres = 0;
    game.loadProgress(id);
    expect(game.truck.isAcquired).toBe(false);
    expect(game.truck.odometerMiles).toBe(123);
    expect(game.truck.fuel.odometerMetres).toBe(500);
  });

  it('loads an old save that has no dynamics, actor or camera fields', async () => {
    const { game, id } = await savedGame();
    const registry = JSON.parse(globalThis.localStorage.getItem('damnation-saves'));
    for (const slot of registry.slots) {
      delete slot.data.dynamics;
      delete slot.data.playerMode;
      delete slot.data.playerPose;
      delete slot.data.camera;
    }
    delete registry.checksum;
    globalThis.localStorage.setItem('damnation-saves', JSON.stringify(registry));
    resetCalls();
    expect(game.loadProgress(id)).toBe(true);
    expect(calls).not.toContain('truck.restoreDynamics');
    expect(game.player.active).toBe(false);
  });
});

describe('exploration capture', () => {
  it('stores the map state in the world state and restores it', async () => {
    const { game } = await setup();
    game.captureExploration();
    expect(game.state.exploration).toBeTruthy();
    expect(() => game.restoreExploration()).not.toThrow();
  });
});

describe('runSaveText', () => {
  it('runs a crash save file', async () => {
    const { game } = await setup();
    const data = game.state.toJSON();
    data.timeSeconds = 1234;
    const text = JSON.stringify({ format: 'dustline-crash-save', data });
    expect(game.runSaveText(text)).toMatchObject({ ok: true });
    expect(game.world.time.seconds).toBe(1234);
  });

  it('returns a message for text that is not a save', async () => {
    const { game } = await setup();
    const before = game.world.time.seconds;
    const result = game.runSaveText('not json');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('not valid JSON');
    expect(game.world.time.seconds).toBe(before);
  });

  it('returns a message when the load throws', async () => {
    const { game } = await setup();
    game.gameSave.loadSaveData = () => {
      throw new Error('broken load');
    };
    const text = JSON.stringify(game.state.toJSON());
    expect(game.runSaveText(text)).toEqual({
      ok: false,
      message: 'The save could not be run: broken load',
    });
  });
});