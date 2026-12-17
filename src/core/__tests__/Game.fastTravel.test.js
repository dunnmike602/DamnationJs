import { afterEach, describe, expect, it } from 'vitest';
import { calls, createGame, resetCalls, startPlaying } from './helpers/gameHarness.js';

let current = null;

async function setup({ onFoot = true } = {}) {
  current = await createGame();
  startPlaying(current.game, { onFoot });
  resetCalls();
  return current;
}

afterEach(() => {
  current?.dispose();
  current = null;
});

const SETTLEMENT = {
  kind: 'settlement',
  id: 'camp',
  label: 'Camp Alpha',
  travelPlayer: { x: 30, z: 40, yaw: 1.5 },
  travelTruck: { x: 60, z: 70, yaw: 0.5 },
};

describe('offerFastTravel', () => {
  it('shows the prompt with the destination name', async () => {
    const { game } = await setup();
    game.offerFastTravel(SETTLEMENT);
    expect(game.fastTravelPrompt.hidden).toBe(false);
    expect(game.fastTravelLabel.textContent).toBe('Fast Travel — Camp Alpha');
    expect(game.fastTravelPending).toBe(SETTLEMENT);
  });

  it('uses a default name when the label is empty', async () => {
    const { game } = await setup();
    game.offerFastTravel({ kind: 'settlement', id: 'x', label: '   ' });
    expect(game.fastTravelLabel.textContent).toBe('Fast Travel — Destination');
  });

  it('does nothing when the game is not playing', async () => {
    const { game } = await setup();
    game.playing = false;
    game.offerFastTravel(SETTLEMENT);
    expect(game.fastTravelPrompt.hidden).toBe(true);
    expect(game.fastTravelPending).toBeNull();
  });

  it('does nothing during the leave sequence', async () => {
    const { game } = await setup();
    game.leaveSeq = { phase: 'open', age: 0 };
    game.offerFastTravel(SETTLEMENT);
    expect(game.fastTravelPrompt.hidden).toBe(true);
  });

  it('does nothing without a target', async () => {
    const { game } = await setup();
    game.offerFastTravel(null);
    expect(game.fastTravelPrompt.hidden).toBe(true);
  });

  it('refuses the truck target before the truck is acquired', async () => {
    const { game } = await setup();
    game.truck.isAcquired = false;
    game.offerFastTravel({ kind: 'truck', id: 't', label: 'Truck' });
    expect(game.fastTravelPrompt.hidden).toBe(true);
  });

  it('hides the prompt and forgets the target', async () => {
    const { game } = await setup();
    game.offerFastTravel(SETTLEMENT);
    game.hideFastTravelPrompt();
    expect(game.fastTravelPrompt.hidden).toBe(true);
    expect(game.fastTravelPending).toBeNull();
  });
});

describe('confirmFastTravel', () => {
  it('does nothing without a pending target', async () => {
    const { game } = await setup();
    game.confirmFastTravel();
    expect(calls).not.toContain('world.refresh');
  });

  it('closes the Field Kit and travels', async () => {
    const { game } = await setup();
    game.gameUi.opened = true;
    game.offerFastTravel(SETTLEMENT);
    game.confirmFastTravel();
    expect(game.gameUi.isOpen()).toBe(false);
    expect(game.fastTravelPrompt.hidden).toBe(true);
    expect(game.fastTravelPending).toBeNull();
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: Camp Alpha');
  });

  it('does nothing when the game stopped playing', async () => {
    const { game } = await setup();
    game.offerFastTravel(SETTLEMENT);
    game.playing = false;
    game.confirmFastTravel();
    expect(calls).not.toContain('player.spawnAt');
  });
});

describe('executeFastTravel to a settlement', () => {
  it('moves the player on foot to the travel pose', async () => {
    const { game } = await setup();
    game.executeFastTravel(SETTLEMENT);
    expect(game.player.spawnAt).toHaveBeenCalledWith({ x: 30, z: 40, yaw: 1.5 });
    expect(game.snapCamera).toBe(true);
    expect(game.world.refresh).toHaveBeenCalled();
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: Camp Alpha');
  });

  it('keeps the player yaw when the pose has no yaw', async () => {
    const { game } = await setup();
    game.player.yaw = 2.5;
    game.executeFastTravel({ ...SETTLEMENT, travelPlayer: { x: 1, z: 2 } });
    expect(game.player.spawnAt).toHaveBeenCalledWith({ x: 1, z: 2, yaw: 2.5 });
  });

  it('moves the truck when the player is in the truck', async () => {
    const { game } = await setup({ onFoot: false });
    game.executeFastTravel(SETTLEMENT);
    expect(game.truck.physics.placeOnGround).toHaveBeenCalledWith(60, 70, 0.5);
    expect(game.truck.physics.halt).toHaveBeenCalled();
    expect(game.truck.sync).toHaveBeenCalledWith(1);
    expect(game.truck.physics.step).toHaveBeenCalledTimes(48);
    expect(calls).not.toContain('player.spawnAt');
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: Camp Alpha');
  });

  it('settles the truck with the park brake before the final placement', async () => {
    const { game } = await setup({ onFoot: false });
    game.teleportTruck(5, 6, 0.25);
    const first = game.truck.physics.step.mock.calls[0][1];
    expect(first).toMatchObject({ gear: 'P', handbrake: true, engine: false });
    expect(game.truck.physics.placeOnGround).toHaveBeenCalledTimes(2);
    expect(game.truck.physics.halt).toHaveBeenCalledTimes(2);
  });

  it('ignores a missing or invalid player pose', async () => {
    const { game } = await setup();
    game.executeFastTravel({ ...SETTLEMENT, travelPlayer: undefined });
    game.executeFastTravel({ ...SETTLEMENT, travelPlayer: { x: Number.NaN, z: 1 } });
    expect(calls).not.toContain('player.spawnAt');
    expect(game.hud.flash).not.toHaveBeenCalled();
  });

  it('ignores a missing or invalid truck pose', async () => {
    const { game } = await setup({ onFoot: false });
    game.executeFastTravel({ ...SETTLEMENT, travelTruck: undefined });
    game.executeFastTravel({ ...SETTLEMENT, travelTruck: { x: 1, z: Number.NaN } });
    expect(calls).not.toContain('truck.physics.placeOnGround');
    expect(game.hud.flash).not.toHaveBeenCalled();
  });
});

describe('executeFastTravel to the truck', () => {
  it('ignores the target when the truck is not acquired', async () => {
    const { game } = await setup();
    game.truck.isAcquired = false;
    game.executeFastTravel({ kind: 'truck', id: 't', label: 'Truck' });
    expect(calls).not.toContain('player.spawn');
    expect(game.hud.flash).not.toHaveBeenCalled();
  });

  it('remembers the foot pose and puts the player at the truck', async () => {
    const { game } = await setup();
    game.player.spawnAt({ x: 12, z: 13, yaw: 0.75 });
    resetCalls();
    game.executeFastTravel({ kind: 'truck', id: 't', label: 'Truck' });
    expect(game.lastFootPose).toEqual({ x: 12, z: 13, yaw: 0.75 });
    expect(game.player.spawn).toHaveBeenCalledWith(game.truck);
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: vehicle');
  });

  it('settles the truck in place when the player is in the truck', async () => {
    const { game } = await setup({ onFoot: false });
    game.executeFastTravel({ kind: 'truck', id: 't', label: 'Truck' });
    expect(game.truck.physics.placeOnGround).toHaveBeenCalled();
    expect(calls).not.toContain('player.spawn');
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: vehicle');
  });
});

describe('executeFastTravel to the player', () => {
  const TARGET = { kind: 'player', id: 'p', label: 'You' };

  it('puts the player on foot at the booked pose and clears it', async () => {
    const { game } = await setup({ onFoot: false });
    game.lastFootPose = { x: 21, z: 22, yaw: 0.9 };
    game.executeFastTravel(TARGET);
    expect(game.player.spawnAt).toHaveBeenCalledWith({ x: 21, z: 22, yaw: 0.9 });
    expect(game.lastFootPose).toBeNull();
    expect(game.cameraRig.onFoot).toBe(true);
    expect(game.cameraRig.review).toBe('follow');
    expect(game.cameraRig.chaseYaw).toBe(0);
    expect(game.input.profile).toBe('onFoot');
    expect(game.hud.setCockpitAvailable).toHaveBeenCalledWith(false);
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: player');
  });

  it('uses the body position of the player when there is no booked pose', async () => {
    const { game } = await setup({ onFoot: false });
    game.player.at = { x: 31, y: 1, z: 32 };
    game.player.body = { translation: () => game.player.at };
    game.player.yaw = 0.4;
    game.lastFootPose = null;
    game.executeFastTravel(TARGET);
    expect(game.player.spawnAt).toHaveBeenCalledWith({ x: 31, z: 32, yaw: 0.4 });
    expect(game.cameraRig.onFoot).toBe(true);
  });

  it('respawns the player on foot at the same place', async () => {
    const { game } = await setup();
    game.player.spawnAt({ x: 9, z: 8, yaw: 0.1 });
    resetCalls();
    game.lastFootPose = null;
    game.executeFastTravel(TARGET);
    expect(game.player.spawnAt).toHaveBeenCalledWith({ x: 9, z: 8, yaw: 0.1 });
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: player');
  });

  it('ends a leave sequence when the player is put on foot', async () => {
    const { game } = await setup({ onFoot: false });
    game.leaveSeq = { phase: 'open', age: 0 };
    game.putPlayerOnFoot({ x: 1, z: 2, yaw: 3 });
    expect(game.leaveSeq).toBeNull();
  });
});

describe('afterFastTravel', () => {
  it('refreshes the world around the player on foot', async () => {
    const { game } = await setup();
    game.player.spawnAt({ x: 50, y: 4, z: 60, yaw: 0 });
    game.afterFastTravel();
    expect(game.world.refresh).toHaveBeenLastCalledWith({ x: 50, y: 4, z: 60 });
  });

  it('refreshes the world around the truck when driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.object.position.set(70, 0, 80);
    game.afterFastTravel();
    expect(game.world.refresh).toHaveBeenLastCalledWith(game.truck.object.position);
  });
});

describe('rememberFootPose', () => {
  it('does nothing when the player is not on foot', async () => {
    const { game } = await setup({ onFoot: false });
    game.lastFootPose = null;
    game.rememberFootPose();
    expect(game.lastFootPose).toBeNull();
  });

  it('ignores a pose that is not a number', async () => {
    const { game } = await setup();
    game.player.at = { x: Number.NaN, y: 0, z: 1 };
    game.lastFootPose = null;
    game.rememberFootPose();
    expect(game.lastFootPose).toBeNull();
  });
});
