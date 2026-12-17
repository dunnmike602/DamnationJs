import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../world/clearSpawn.js', () => ({
  findClearSpawnXZ: (_physics, options) => ({ x: options.x + 0.5, z: options.z + 0.5 }),
}));

const { FastTravel, fastTravelPlan, headingOfObject } = await import('../FastTravel.js');
const { FakePlayer, FakeTruck, calls, makeHud, makeWorld, resetCalls, track } = await import('./helpers/fakes.js');

const SETTLEMENT = {
  kind: 'settlement',
  label: 'Camp Alpha',
  travelPlayer: { x: 30, z: 40, yaw: 1.5 },
  travelTruck: { x: 60, z: 70, yaw: 0.5 },
};

describe('fastTravelPlan', () => {
  const base = { inTruck: false, truckAcquired: true, lastFootPose: null, hasPlayerBody: true };

  it('plans a truck teleport to a settlement for a driver', () => {
    expect(fastTravelPlan(SETTLEMENT, { ...base, inTruck: true })).toEqual({
      action: 'teleportTruck',
      x: 60,
      z: 70,
      yaw: 0.5,
      message: 'Arrived: Camp Alpha',
    });
  });

  it('plans a player spawn at a settlement for a player on foot', () => {
    expect(fastTravelPlan(SETTLEMENT, base)).toEqual({
      action: 'spawnPlayer',
      x: 30,
      z: 40,
      yaw: 1.5,
      message: 'Arrived: Camp Alpha',
    });
  });

  it('uses a default name for a settlement without a label', () => {
    const plan = fastTravelPlan({ ...SETTLEMENT, label: '' }, base);
    expect(plan.message).toBe('Arrived: Destination');
  });

  it('gives no plan for a settlement with a bad pose', () => {
    const bad = [undefined, { x: Number.NaN, z: 1 }, { x: 1, z: Number.POSITIVE_INFINITY }];
    for (const pose of bad) {
      expect(fastTravelPlan({ ...SETTLEMENT, travelPlayer: pose }, base)).toBeNull();
      expect(fastTravelPlan({ ...SETTLEMENT, travelTruck: pose }, { ...base, inTruck: true })).toBeNull();
    }
  });

  it('uses only the pose that matches the mode', () => {
    expect(fastTravelPlan({ ...SETTLEMENT, travelTruck: undefined }, base)).not.toBeNull();
    expect(fastTravelPlan({ ...SETTLEMENT, travelPlayer: undefined }, { ...base, inTruck: true })).not.toBeNull();
  });

  it('gives no plan for the truck target when the truck is not acquired', () => {
    const target = { kind: 'truck', label: 'Truck' };
    expect(fastTravelPlan(target, { ...base, truckAcquired: false })).toBeNull();
    expect(fastTravelPlan(target, { ...base, inTruck: true, truckAcquired: false })).toBeNull();
  });

  it('plans to settle the truck or to board it', () => {
    const target = { kind: 'truck', label: 'Truck' };
    expect(fastTravelPlan(target, { ...base, inTruck: true }))
      .toEqual({ action: 'settleTruck', message: 'Arrived: vehicle' });
    expect(fastTravelPlan(target, base))
      .toEqual({ action: 'boardTruck', message: 'Arrived: vehicle' });
  });

  it('prefers a booked foot pose for the player target', () => {
    const lastFootPose = { x: 1, z: 2, yaw: 3 };
    const target = { kind: 'player', label: 'You' };
    for (const inTruck of [true, false]) {
      expect(fastTravelPlan(target, { ...base, inTruck, lastFootPose })).toEqual({
        action: 'putOnFootBooked',
        pose: lastFootPose,
        message: 'Arrived: player',
      });
    }
  });

  it('ignores a booked foot pose that is not a number', () => {
    const target = { kind: 'player' };
    const plan = fastTravelPlan(target, { ...base, lastFootPose: { x: Number.NaN, z: 1, yaw: 0 } });
    expect(plan.action).toBe('respawnAtBody');
  });

  it('plans the player target by mode and by body', () => {
    const target = { kind: 'player' };
    expect(fastTravelPlan(target, { ...base, inTruck: true }).action).toBe('putOnFootAtBody');
    expect(fastTravelPlan(target, base).action).toBe('respawnAtBody');
    expect(fastTravelPlan(target, { ...base, hasPlayerBody: false }).action).toBe('arriveOnly');
    expect(fastTravelPlan(target, { ...base, inTruck: true, hasPlayerBody: false }).action)
      .toBe('arriveOnly');
  });

  it('gives no plan for an unknown kind', () => {
    expect(fastTravelPlan({ kind: 'moon' }, base)).toBeNull();
  });
});

describe('headingOfObject', () => {
  it('returns zero for an object that faces +Z', () => {
    expect(headingOfObject(new THREE.Object3D())).toBeCloseTo(0);
  });

  it('returns the yaw of a rotated object', () => {
    const object = new THREE.Object3D();
    object.rotation.y = 1.1;
    expect(headingOfObject(object)).toBeCloseTo(1.1);
    object.rotation.y = -2.2;
    expect(headingOfObject(object)).toBeCloseTo(-2.2);
  });
});

function makeFastTravel({ onFoot = true } = {}) {
  const player = new FakePlayer();
  const truck = new FakeTruck();
  const hud = makeHud();
  const world = makeWorld();
  const cameraRig = { mode: 'first', review: 'top', onFoot: false, chaseYaw: 2 };
  const input = { profile: 'vehicle', setProfile: track('input.setProfile', (p) => { input.profile = p; }) };
  const prompt = { hidden: true };
  const label = { textContent: '' };
  const session = { playing: true, leaving: false, footPose: null, snap: false, leaveCleared: 0 };
  const deps = {
    physics: {},
    player,
    truck,
    cameraRig,
    hud,
    input,
    world,
    elements: { prompt, label },
    isPlaying: () => session.playing,
    isLeaving: () => session.leaving,
    clearLeaveSequence: track('clearLeaveSequence', () => {
      session.leaveCleared += 1;
    }),
    closeGameUi: track('closeGameUi'),
    setDisplayMode: track('setDisplayMode'),
    snapCamera: track('snapCamera', () => {
      session.snap = true;
    }),
    getFootPose: () => session.footPose,
    setFootPose: (pose) => {
      session.footPose = pose;
    },
    captureExploration: track('captureExploration'),
    updateExploration: track('updateExploration'),
  };
  if (onFoot) player.spawnAt({ x: 5, y: 1, z: 6, yaw: 0.3 });
  resetCalls();
  return { travel: new FastTravel(deps), deps, session, prompt, label };
}

describe('FastTravel prompt', () => {
  let context;
  beforeEach(() => {
    context = makeFastTravel();
  });

  it('shows the prompt and stores the target', () => {
    context.travel.offer(SETTLEMENT);
    expect(context.prompt.hidden).toBe(false);
    expect(context.label.textContent).toBe('Fast Travel — Camp Alpha');
    expect(context.travel.pending).toBe(SETTLEMENT);
  });

  it('does not show the prompt when it must not', () => {
    context.session.playing = false;
    context.travel.offer(SETTLEMENT);
    context.session.playing = true;
    context.session.leaving = true;
    context.travel.offer(SETTLEMENT);
    context.session.leaving = false;
    context.travel.offer(null);
    context.deps.truck.isAcquired = false;
    context.travel.offer({ kind: 'truck', label: 'Truck' });
    expect(context.prompt.hidden).toBe(true);
    expect(context.travel.pending).toBeNull();
  });

  it('keeps working without a prompt element', () => {
    context.deps.elements.prompt = null;
    context.travel.offer(SETTLEMENT);
    expect(context.travel.pending).toBeNull();
    expect(() => context.travel.hide()).not.toThrow();
  });

  it('shows the prompt without a label element', () => {
    context.deps.elements.label = null;
    context.travel.offer(SETTLEMENT);
    expect(context.prompt.hidden).toBe(false);
  });

  it('resets the pending target when it hides', () => {
    context.travel.offer(SETTLEMENT);
    context.travel.hide();
    expect(context.prompt.hidden).toBe(true);
    expect(context.travel.pending).toBeNull();
  });

  it('confirms in this order: hide, close the Field Kit, travel', () => {
    context.travel.offer(SETTLEMENT);
    context.travel.confirm();
    expect(context.prompt.hidden).toBe(true);
    expect(context.travel.pending).toBeNull();
    expect(calls.indexOf('closeGameUi')).toBeLessThan(calls.indexOf('player.spawnAt'));
    expect(context.deps.hud.flash).toHaveBeenCalledWith('Arrived: Camp Alpha');
  });

  it('does nothing on confirm without a target or when the game stopped', () => {
    context.travel.confirm();
    context.travel.offer(SETTLEMENT);
    context.session.playing = false;
    context.travel.confirm();
    expect(calls).not.toContain('closeGameUi');
    expect(calls).not.toContain('player.spawnAt');
  });
});

describe('FastTravel execute', () => {
  it('moves the player on foot to a clear spot near the settlement', () => {
    const { travel, deps, session } = makeFastTravel();
    travel.execute(SETTLEMENT);
    expect(deps.player.spawnAt).toHaveBeenCalledWith({ x: 30.5, z: 40.5, yaw: 1.5 });
    expect(session.snap).toBe(true);
    expect(deps.world.refresh).toHaveBeenCalled();
    expect(calls.slice(-4)).toEqual([
      'world.refresh',
      'captureExploration',
      'updateExploration',
      'hud.flash',
    ]);
  });

  it('keeps the player yaw when the settlement pose has none', () => {
    const { travel, deps } = makeFastTravel();
    deps.player.yaw = 2.5;
    travel.execute({ ...SETTLEMENT, travelPlayer: { x: 1, z: 2 } });
    expect(deps.player.spawnAt).toHaveBeenCalledWith({ x: 1.5, z: 2.5, yaw: 2.5 });
  });

  it('settles the truck 48 steps with the park brake, then places it twice', () => {
    const { travel, deps } = makeFastTravel({ onFoot: false });
    travel.execute(SETTLEMENT);
    const physics = deps.truck.physics;
    expect(physics.placeOnGround).toHaveBeenCalledTimes(2);
    expect(physics.placeOnGround).toHaveBeenCalledWith(60.5, 70.5, 0.5);
    expect(physics.step).toHaveBeenCalledTimes(48);
    expect(physics.step.mock.calls[0][1]).toMatchObject({ gear: 'P', handbrake: true, engine: false });
    expect(physics.halt).toHaveBeenCalledTimes(2);
    expect(deps.truck.sync).toHaveBeenCalledWith(1);
    expect(calls).not.toContain('player.spawnAt');
  });

  it('does nothing for a plan that is null', () => {
    const { travel, deps } = makeFastTravel();
    travel.execute({ ...SETTLEMENT, travelPlayer: undefined });
    expect(calls).toEqual([]);
    expect(deps.hud.flash).not.toHaveBeenCalled();
  });

  it('boards the truck after it stores the foot pose', () => {
    const { travel, deps, session } = makeFastTravel();
    travel.execute({ kind: 'truck', label: 'Truck' });
    expect(session.footPose).toEqual({ x: 5, z: 6, yaw: 0.3 });
    expect(deps.player.spawn).toHaveBeenCalledWith(deps.truck);
    expect(deps.hud.flash).toHaveBeenCalledWith('Arrived: vehicle');
  });

  it('puts the player on foot at the booked pose and clears the pose', () => {
    const { travel, deps, session } = makeFastTravel({ onFoot: false });
    session.footPose = { x: 21, z: 22, yaw: 0.9 };
    travel.execute({ kind: 'player', label: 'You' });
    expect(deps.player.spawnAt).toHaveBeenCalledWith({ x: 21.5, z: 22.5, yaw: 0.9 });
    expect(session.footPose).toBeNull();
    expect(deps.cameraRig).toMatchObject({ mode: 'third', review: 'follow', onFoot: true, chaseYaw: 0 });
    expect(deps.input.profile).toBe('onFoot');
    expect(deps.hud.setCockpitAvailable).toHaveBeenCalledWith(false);
    expect(deps.setDisplayMode).toHaveBeenCalledWith('exterior');
    expect(deps.clearLeaveSequence).toHaveBeenCalled();
  });

  it('respawns the player at the same place without a booked pose', () => {
    const { travel, deps } = makeFastTravel();
    travel.execute({ kind: 'player', label: 'You' });
    expect(deps.player.spawnAt).toHaveBeenLastCalledWith({ x: 5, z: 6, yaw: 0.3 });
    expect(deps.hud.flash).toHaveBeenCalledWith('Arrived: player');
  });

  it('shows the arrival message even when the player has no body', () => {
    const { travel, deps } = makeFastTravel({ onFoot: false });
    deps.player.body = null;
    travel.execute({ kind: 'player', label: 'You' });
    expect(calls).not.toContain('player.spawnAt');
    expect(deps.hud.flash).toHaveBeenCalledWith('Arrived: player');
  });
});

describe('FastTravel helpers', () => {
  it('does not remember a pose when the player is not on foot or the pose is bad', () => {
    const driving = makeFastTravel({ onFoot: false });
    driving.travel.rememberFootPose();
    expect(driving.session.footPose).toBeNull();

    const bad = makeFastTravel();
    bad.deps.player.at = { x: Number.NaN, y: 0, z: 1 };
    bad.travel.rememberFootPose();
    expect(bad.session.footPose).toBeNull();
  });

  it('refreshes the world around the player on foot and around the truck in a vehicle', () => {
    const foot = makeFastTravel();
    foot.deps.player.at = { x: 50, y: 4, z: 60 };
    foot.travel.afterTravel();
    expect(foot.deps.world.refresh).toHaveBeenLastCalledWith({ x: 50, y: 4, z: 60 });

    const driving = makeFastTravel({ onFoot: false });
    driving.deps.truck.object.position.set(70, 0, 80);
    driving.travel.afterTravel();
    expect(driving.deps.world.refresh).toHaveBeenLastCalledWith(driving.deps.truck.object.position);
  });
});
