import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LEAVE_BLEND, LEAVE_OPEN_MIN, LeaveSequence, leaveBlend } from '../LeaveSequence.js';

describe('leaveBlend', () => {
  it('starts at zero and ends at one', () => {
    expect(leaveBlend(0)).toEqual({ t: 0, s: 0 });
    expect(leaveBlend(LEAVE_BLEND)).toEqual({ t: 1, s: 1 });
  });

  it('stays at one after the end', () => {
    expect(leaveBlend(LEAVE_BLEND * 3)).toEqual({ t: 1, s: 1 });
  });

  it('eases in the middle', () => {
    const { t, s } = leaveBlend(LEAVE_BLEND / 2);
    expect(t).toBeCloseTo(0.5);
    expect(s).toBeCloseTo(0.5);
    const early = leaveBlend(LEAVE_BLEND * 0.25);
    expect(early.s).toBeLessThan(early.t);
    const late = leaveBlend(LEAVE_BLEND * 0.75);
    expect(late.s).toBeGreaterThan(late.t);
  });

  it('never goes back', () => {
    let last = -1;
    for (let age = 0; age <= LEAVE_BLEND; age += 0.01) {
      const { s } = leaveBlend(age);
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
  });
});

function makeSequence() {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1, 2, 3);
  const cameraRig = {
    camera,
    look: new THREE.Vector3(0, 0, 10),
    mode: 'first',
    review: 'top',
    onFoot: true,
    placed: false,
    chaseYaw: 0,
    displayMode: 'exterior',
    follow: vi.fn(),
    recenter: vi.fn(),
    aim: vi.fn(),
    resetFov: vi.fn(),
  };
  const player = {
    active: true,
    yaw: 0,
    pitch: 0,
    spawn: vi.fn(),
    standDown: vi.fn(() => {
      player.active = false;
    }),
    eye: vi.fn((target) => target.set(10, 5, 20)),
  };
  const truck = {
    isAcquired: true,
    name: 'Hellhound',
    model: new THREE.Object3D(),
    board: vi.fn(),
  };
  const hud = {
    flash: vi.fn(),
    setCockpitAvailable: vi.fn(),
    setDisplayMode: vi.fn(),
  };
  const input = { setProfile: vi.fn() };
  const session = { playing: true, snaps: 0 };
  const deps = {
    truck,
    player,
    cameraRig,
    hud,
    input,
    isPlaying: () => session.playing,
    setDisplayMode: vi.fn(),
    snapCamera: vi.fn(() => {
      session.snaps += 1;
    }),
    hideEnterPrompt: vi.fn(),
    hideAllWorldPrompts: vi.fn(),
    clearFootPose: vi.fn(),
    rememberFootPose: vi.fn(),
    refreshMapHideList: vi.fn(),
  };
  return { sequence: new LeaveSequence(deps), deps, session };
}

describe('LeaveSequence.begin', () => {
  it('puts the player at the truck and starts the open phase', () => {
    const { sequence, deps } = makeSequence();
    sequence.begin();
    expect(deps.hideEnterPrompt).toHaveBeenCalled();
    expect(deps.clearFootPose).toHaveBeenCalledWith(null);
    expect(deps.player.spawn).toHaveBeenCalledWith(deps.truck);
    expect(deps.hud.setCockpitAvailable).toHaveBeenCalledWith(false);
    expect(deps.setDisplayMode).toHaveBeenCalledWith('exterior');
    expect(deps.cameraRig).toMatchObject({ mode: 'third', review: 'follow', onFoot: false, chaseYaw: -0.7 });
    expect(deps.cameraRig.recenter).toHaveBeenCalledWith(deps.truck);
    expect(deps.input.setProfile).toHaveBeenCalledWith('onFoot');
    expect(sequence.seq).toEqual({ phase: 'open', age: 0 });
    expect(sequence.active).toBe(true);
  });
});

describe('LeaveSequence.update', () => {
  it('does nothing without a sequence', () => {
    const { sequence, deps } = makeSequence();
    sequence.update(0.1);
    expect(deps.cameraRig.follow).not.toHaveBeenCalled();
  });

  it('keeps the camera on the truck while the hatches open', () => {
    const { sequence, deps } = makeSequence();
    sequence.begin();
    sequence.update(0.02);
    // The first frames snap the camera to the truck.
    expect(deps.cameraRig.follow).toHaveBeenLastCalledWith(deps.truck, 0.02, true);
    sequence.update(0.1);
    expect(deps.cameraRig.follow).toHaveBeenLastCalledWith(deps.truck, 0.1, false);
    expect(sequence.seq.phase).toBe('open');
  });

  it('starts the blend after the minimum time when the hatches have stopped', () => {
    const { sequence, deps } = makeSequence();
    sequence.begin();
    sequence.update(LEAVE_OPEN_MIN + 0.01);
    expect(sequence.seq).toEqual({ phase: 'blend', age: 0 });
    expect(sequence.fromPos.toArray()).toEqual([1, 2, 3]);
    expect(sequence.fromLook.toArray()).toEqual([0, 0, 10]);
    expect(deps.cameraRig.aim).not.toHaveBeenCalled();
  });

  it('blends the camera to the eyes of the player and ends the sequence', () => {
    const { sequence, deps } = makeSequence();
    sequence.begin();
    sequence.update(LEAVE_OPEN_MIN + 0.01);
    sequence.update(LEAVE_BLEND / 2);
    expect(sequence.seq?.phase).toBe('blend');
    expect(deps.cameraRig.camera.position.x).toBeCloseTo(5.5);
    expect(deps.cameraRig.camera.position.y).toBeCloseTo(3.5);
    expect(deps.cameraRig.camera.position.z).toBeCloseTo(11.5);
    expect(deps.cameraRig.aim).toHaveBeenCalledTimes(1);

    sequence.update(LEAVE_BLEND);
    expect(sequence.seq).toBeNull();
    expect(sequence.active).toBe(false);
    expect(deps.cameraRig.camera.position.toArray()).toEqual([10, 5, 20]);
    expect(deps.cameraRig).toMatchObject({ placed: true, onFoot: true, review: 'follow', chaseYaw: 0 });
  });

  it('looks 12 metres ahead of the eyes along the view of the player', () => {
    const { sequence, deps } = makeSequence();
    deps.player.yaw = Math.PI / 2;
    deps.player.pitch = 0;
    sequence.begin();
    sequence.update(LEAVE_OPEN_MIN + 0.01);
    sequence.update(LEAVE_BLEND * 2);
    expect(deps.cameraRig.look.x).toBeCloseTo(22);
    expect(deps.cameraRig.look.y).toBeCloseTo(5);
    expect(deps.cameraRig.look.z).toBeCloseTo(20);
  });
});

describe('LeaveSequence.beginDrive', () => {
  it('does nothing when the game is not playing, on a driver, or during the sequence', () => {
    const idle = makeSequence();
    idle.session.playing = false;
    idle.sequence.beginDrive();
    expect(idle.deps.truck.board).not.toHaveBeenCalled();

    const driver = makeSequence();
    driver.deps.player.active = false;
    driver.sequence.beginDrive();
    expect(driver.deps.truck.board).not.toHaveBeenCalled();

    const leaving = makeSequence();
    leaving.sequence.seq = { phase: 'open', age: 0 };
    leaving.sequence.beginDrive();
    expect(leaving.deps.truck.board).not.toHaveBeenCalled();
  });

  it('boards the truck and keeps the foot pose', () => {
    const { sequence, deps } = makeSequence();
    sequence.beginDrive();
    expect(deps.hideAllWorldPrompts).toHaveBeenCalled();
    expect(deps.rememberFootPose).toHaveBeenCalled();
    expect(deps.player.standDown).toHaveBeenCalled();
    expect(deps.cameraRig).toMatchObject({ onFoot: false, review: 'follow' });
    expect(deps.cameraRig.resetFov).toHaveBeenCalled();
    expect(deps.hud.setDisplayMode).toHaveBeenCalledWith('exterior');
    expect(deps.hud.setCockpitAvailable).toHaveBeenCalledWith(true);
    expect(deps.input.setProfile).toHaveBeenCalledWith('vehicle');
    expect(deps.truck.board).toHaveBeenCalled();
    expect(deps.hud.flash).not.toHaveBeenCalled();
    expect(deps.refreshMapHideList).not.toHaveBeenCalled();
  });

  it('shows a message and updates the map when the truck is acquired the first time', () => {
    const { sequence, deps } = makeSequence();
    deps.truck.isAcquired = false;
    sequence.beginDrive();
    expect(deps.refreshMapHideList).toHaveBeenCalled();
    expect(deps.hud.flash).toHaveBeenCalledWith('Hellhound has been acquired');
  });

  it('uses a default name for a truck without a name', () => {
    const { sequence, deps } = makeSequence();
    deps.truck.isAcquired = false;
    deps.truck.name = '';
    sequence.beginDrive();
    expect(deps.hud.flash).toHaveBeenCalledWith('Vehicle has been acquired');
  });
});
