import { afterEach, describe, expect, it, vi } from 'vitest';
import { calls, createGame, resetCalls, startPlaying } from './helpers/gameHarness.js';
import { codeFor } from '../../input/KeyBindingsRuntime.js';
import {
  commonActions,
  driveActions,
  footActions,
  leavingActions,
  routeActions,
  stepSimulation,
  tickBody,
  tickFieldKit,
  tickMenu,
  tickMode,
  tickPaused,
  updateCameraAndHud,
} from '../gameTick.js';

let current = null;

async function setup({ onFoot = true, playing = true } = {}) {
  current = await createGame();
  if (playing) startPlaying(current.game, { onFoot });
  resetCalls();
  return current;
}

function press(game, action) {
  game.input.pulse(codeFor(action));
}

const NO_PROMPTS = { offering: false, resetting: false, starting: false };

afterEach(() => {
  current?.dispose();
  current = null;
});

describe('tickMode', () => {
  it('says who has control', async () => {
    const { game } = await setup();
    expect(tickMode(game)).toEqual({ leaving: false, onFoot: true, driving: false });
    game.player.active = false;
    expect(tickMode(game)).toEqual({ leaving: false, onFoot: false, driving: true });
    game.leaveSeq = { phase: 'open', age: 0 };
    game.player.active = true;
    expect(tickMode(game)).toEqual({ leaving: true, onFoot: false, driving: false });
  });

  it('has no control while the game is not playing', async () => {
    const { game } = await setup({ playing: false });
    expect(tickMode(game)).toEqual({ leaving: false, onFoot: false, driving: false });
  });
});

describe('overlay frames', () => {
  it('runs the landing menu frame', async () => {
    const { game } = await setup({ playing: false });
    tickMenu(game, 0.1);
    expect(calls).toEqual([
      'menu.pollGamepad',
      'cameraRig.addLookStick',
      'renderer.render',
    ].filter((name) => calls.includes(name)));
    expect(calls).toContain('menu.pollGamepad');
    expect(calls.at(-1)).toBe('renderer.render');
  });

  it('draws only the landing menu frame while the menu is open', async () => {
    const { game } = await setup({ playing: false });
    game.menu.visible = true;
    tickBody(game, 0.1);
    expect(calls.filter((name) => name === 'renderer.render')).toHaveLength(1);
    expect(calls).not.toContain('controls.update');
  });

  it('does not draw the menu frame when the menu starts the game, and plays that frame instead', async () => {
    const { game } = await setup({ playing: false });
    game.menu.visible = true;
    game.menu.pollGamepad = () => {
      game.playing = true;
      game.menu.visible = false;
    };
    const drawn = [];
    game.renderer.render = () => drawn.push(calls.includes('controls.update'));
    tickBody(game, 0.1);
    // One draw only, and it comes after the play frame updated the controls.
    expect(drawn).toEqual([true]);
  });

  it('runs the pause frame and drops gameplay pad actions', async () => {
    const { game } = await setup();
    game.input.padActions.fire = true;
    game.input.padActions.interact = true;
    game.input.padActions.map = true;
    game.input.moveX = 1;
    tickPaused(game, 0.1);
    expect(game.input.padActions.fire).toBe(false);
    expect(game.input.padActions.interact).toBe(false);
    expect(game.input.padActions.map).toBe(false);
    expect(game.input.moveX).toBe(0);
    expect(game.truck.setBrakeLights).toHaveBeenLastCalledWith(false);
    expect(calls).toContain('gameMenu.pollGamepad');
    expect(calls.at(-1)).toBe('renderer.render');
  });

  it('runs the Field Kit frame, closes nothing and drops the pause action', async () => {
    const { game } = await setup();
    game.gameUi.opened = true;
    game.input.padActions.pause = true;
    game.input.padActions.interact = true;
    tickFieldKit(game, 0.1);
    expect(game.input.padActions.pause).toBe(false);
    expect(game.input.padActions.interact).toBe(false);
    expect(game.gameUi.isOpen()).toBe(true);
    expect(calls).toContain('gameUi.pollGamepad');
    expect(calls).toContain('gameUi.refresh');
    expect(calls.at(-1)).toBe('renderer.render');
  });

  it('sets the local map flag from the Field Kit', async () => {
    const { game } = await setup();
    game.gameUi.opened = true;
    game.gameUi.isLocalMapOpen = () => true;
    tickFieldKit(game, 0.1);
    expect(game.mapRendering.setLocalMapOpen).toHaveBeenCalledWith(true);
  });
});

describe('service brake lights', () => {
  it('lights the brakes for keyboard and pedal input, even while stopped, but not for Park alone', async () => {
    const { game } = await setup({ onFoot: false });
    const drive = { brake: false, brakeAxis: 0 };
    game.driveInput = () => ({ ...drive });
    game.truck.gear = 'P';

    tickBody(game, 0.01);
    expect(game.truck.setBrakeLights).toHaveBeenLastCalledWith(false);
    drive.brake = true;
    tickBody(game, 0.01);
    expect(game.truck.setBrakeLights).toHaveBeenLastCalledWith(true);
    drive.brake = false;
    drive.brakeAxis = 0.35;
    tickBody(game, 0.01);
    expect(game.truck.setBrakeLights).toHaveBeenLastCalledWith(true);
    drive.brakeAxis = 0;
    tickBody(game, 0.01);
    expect(game.truck.setBrakeLights).toHaveBeenLastCalledWith(false);
  });
});

describe('routeActions', () => {
  it('swallows the truck and the foot keys while the player leaves the truck', async () => {
    const { game } = await setup();
    press(game, 'handbrakeJump');
    press(game, 'togglePace');
    press(game, 'cameraReset');
    const recenter = routeActions(game, { leaving: true, onFoot: false, driving: false }, NO_PROMPTS);
    expect(recenter).toBe(false);
    expect(game.player.jump).not.toHaveBeenCalled();
    expect(game.player.togglePace).not.toHaveBeenCalled();
    expect(game.player.levelLook).not.toHaveBeenCalled();
    // The keys are gone: a later read finds nothing.
    footActions(game, NO_PROMPTS);
    expect(game.player.jump).not.toHaveBeenCalled();
  });

  it('does nothing in a mode without control', async () => {
    const { game } = await setup({ playing: false });
    expect(routeActions(game, { leaving: false, onFoot: false, driving: false }, NO_PROMPTS)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('routes a foot frame to the foot actions and a drive frame to the drive actions', async () => {
    const { game } = await setup();
    press(game, 'handbrakeJump');
    routeActions(game, { leaving: false, onFoot: true, driving: false }, NO_PROMPTS);
    expect(game.player.jump).toHaveBeenCalledOnce();

    press(game, 'park');
    routeActions(game, { leaving: false, onFoot: true, driving: false }, NO_PROMPTS);
    expect(game.truck.setGear).not.toHaveBeenCalledWith('P');

    press(game, 'park');
    routeActions(game, { leaving: false, onFoot: false, driving: true }, NO_PROMPTS);
    expect(game.truck.setGear).toHaveBeenCalledWith('P');
  });
});

describe('footActions', () => {
  it('jumps, changes the pace and levels the look', async () => {
    const { game } = await setup();
    press(game, 'handbrakeJump');
    press(game, 'togglePace');
    press(game, 'cameraReset');
    footActions(game, NO_PROMPTS);
    expect(game.player.jump).toHaveBeenCalledOnce();
    expect(game.player.togglePace).toHaveBeenCalledOnce();
    expect(game.player.levelLook).toHaveBeenCalledOnce();
    expect(game.cameraRig.resetFov).toHaveBeenCalledOnce();
  });

  it('fires, reloads and cycles the weapon with the pad', async () => {
    const { game } = await setup();
    game.firePlayerWeapon = vi.fn();
    game.reloadActiveWeapon = vi.fn();
    game.cycleActiveWeapon = vi.fn();
    game.input.padActions.fire = true;
    game.input.padActions.reload = true;
    game.input.padActions.prevWeapon = true;
    game.input.padActions.nextWeapon = true;
    footActions(game, NO_PROMPTS);
    expect(game.firePlayerWeapon).toHaveBeenCalledOnce();
    expect(game.reloadActiveWeapon).toHaveBeenCalledOnce();
    expect(game.cycleActiveWeapon).toHaveBeenCalledWith(-1);
    expect(game.cycleActiveWeapon).toHaveBeenCalledWith(1);
  });

  it('activates the world at the aim point with the pad Interact action', async () => {
    const { game } = await setup();
    game.padAimActive = true;
    game.activateWorldAt = vi.fn();
    game.input.padActions.interact = true;
    footActions(game, NO_PROMPTS);
    expect(game.activateWorldAt).toHaveBeenCalledWith(0, 0, { flashFar: true });
  });

  it.each(['offering', 'resetting', 'starting'])('keeps the Interact action while %s', async (flag) => {
    const { game } = await setup();
    game.padAimActive = true;
    game.activateWorldAt = vi.fn();
    game.input.padActions.interact = true;
    footActions(game, { ...NO_PROMPTS, [flag]: true });
    expect(game.activateWorldAt).not.toHaveBeenCalled();
    expect(game.input.padActions.interact).toBe(true);
  });

  it('does not use Interact when the pad aim is off', async () => {
    const { game } = await setup();
    game.activateWorldAt = vi.fn();
    game.input.padActions.interact = true;
    footActions(game, NO_PROMPTS);
    expect(game.activateWorldAt).not.toHaveBeenCalled();
  });
});

describe('driveActions', () => {
  it('sets the gear, the lights and the engine', async () => {
    const { game } = await setup({ onFoot: false });
    press(game, 'park');
    press(game, 'neutral');
    press(game, 'headlights');
    press(game, 'engine');
    driveActions(game);
    expect(game.truck.setGear).toHaveBeenCalledWith('P');
    expect(game.truck.setGear).toHaveBeenCalledWith('N');
    expect(game.truck.toggleHeadlights).toHaveBeenCalledOnce();
    expect(game.truck.toggleEngine).toHaveBeenCalledOnce();
  });

  it('shows a message when the engine does not start without fuel', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.toggleEngine = vi.fn(() => false);
    game.truck.fuel.isEmpty = true;
    press(game, 'engine');
    driveActions(game);
    expect(game.hud.flash).toHaveBeenCalledWith('Out of fuel');
  });

  it('sets the requested rocker state and keeps the engine key as a toggle', async () => {
    const { game } = await setup({ onFoot: false });
    const { hud, truck } = game;
    truck.toggleEngine = vi.fn(() => {
      truck.engineOn = !truck.engineOn;
      return true;
    });

    hud.onEngineChange(true);
    hud.onEngineChange(true);
    expect(truck.toggleEngine).toHaveBeenCalledOnce();
    expect(hud.setEngineRunning).toHaveBeenLastCalledWith(true);
    hud.onEngineChange(false);
    expect(hud.setEngineRunning).toHaveBeenLastCalledWith(false);

    press(game, 'engine');
    driveActions(game);
    expect(truck.engineOn).toBe(true);
    press(game, 'engine');
    driveActions(game);
    expect(truck.engineOn).toBe(false);
  });

  it('uses E, not I, as the default engine key while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.pulse('KeyI');
    driveActions(game);
    expect(game.truck.toggleEngine).not.toHaveBeenCalled();

    game.input.pulse('KeyE');
    driveActions(game);
    expect(game.truck.toggleEngine).toHaveBeenCalledOnce();
  });

  it('keeps the rocker off when empty and ignores it on foot or while paused', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.toggleEngine = vi.fn(() => false);
    game.truck.fuel.isEmpty = true;
    game.hud.onEngineChange(true);
    expect(game.hud.flash).toHaveBeenCalledWith('Out of fuel');
    expect(game.hud.setEngineRunning).toHaveBeenLastCalledWith(false);
    game.gamePaused = true;
    game.hud.onEngineChange(true);
    game.gamePaused = false;
    game.player.active = true;
    game.hud.onEngineChange(true);
    expect(game.truck.toggleEngine).toHaveBeenCalledOnce();
  });

  it('sets the lights and gear from the dashboard and reflects the resulting truck state', async () => {
    const { game } = await setup({ onFoot: false });
    const { hud, truck } = game;

    hud.onLightsChange(true);
    hud.onLightsChange(true);
    expect(truck.headlightsOn).toBe(true);
    expect(hud.setLightsOn).toHaveBeenLastCalledWith(true);
    hud.onLightsChange(false);
    expect(hud.setLightsOn).toHaveBeenLastCalledWith(false);
    hud.onLightsChange();
    expect(truck.headlightsOn).toBe(true);

    hud.onGearChange('N');
    expect(truck.gear).toBe('N');
    expect(hud.setGearLamp).toHaveBeenLastCalledWith('N');
    hud.onGearChange('P');
    expect(truck.gear).toBe('P');
    expect(hud.setGearLamp).toHaveBeenLastCalledWith('P');
  });

  it('ignores dashboard lights and gear controls when the player cannot drive', async () => {
    const { game } = await setup({ onFoot: false });
    for (const [object, key, value] of [
      [game, 'gamePaused', true],
      [game, 'leaveSeq', {}],
      [game.gameUi, 'opened', true],
      [game.player, 'active', true],
      [game, 'playing', false],
    ]) {
      const previous = object[key];
      object[key] = value;
      game.hud.onLightsChange(true);
      game.hud.onGearChange('N');
      object[key] = previous;
    }
    expect(game.truck.setHeadlights).not.toHaveBeenCalled();
    expect(game.truck.setGear).not.toHaveBeenCalled();
  });

  it('routes dashboard Cruise, Upright and Exit through their driving actions', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.truck.gear = 'D';
    game.beginPlayerExit = vi.fn();
    for (const action of ['cruise', 'rightVehicle', 'exitVehicle']) game.hud.onTruckAction(action);
    driveActions(game);
    expect(game.truck.physics.toggleCruise).toHaveBeenCalledOnce();
    expect(game.truck.physics.right).toHaveBeenCalledExactlyOnceWith(false);
    expect(game.truck.tryLeave).toHaveBeenCalledOnce();
    expect(game.beginPlayerExit).toHaveBeenCalledOnce();
  });

  it('uses the reverse direction if reverse is held when Upright is pressed', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.keys.add(codeFor('reverse'));
    press(game, 'rightVehicle');

    driveActions(game);

    expect(game.truck.physics.right).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('fires the same truck weapon from Fire 1 as from the fire key', async () => {
    const { game } = await setup({ onFoot: false });
    game.hud.onTruckAction('fireWeapon');
    driveActions(game);
    expect(game.truck.fire).toHaveBeenCalledExactlyOnceWith('weapon-1');

    press(game, 'fireWeapon');
    driveActions(game);
    expect(game.truck.fire).toHaveBeenCalledTimes(2);
    expect(game.truck.fire).toHaveBeenLastCalledWith('weapon-1');
  });

  it('flashes when a truck fire control is pressed and that weapon is not installed', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.equipment = {
      itemIn: (slotId) => (slotId === 'weapon-2' ? 'browning-machine-gun' : null),
    };
    game.truck.fire = (slotId) => (game.truck.equipment.itemIn(slotId) ? true : false);
    game.hud.flash = () => {};
    const flashes = [];
    game.hud.flash = (message) => { flashes.push(message); };
    game.input.vibrate = () => {};

    press(game, 'fireWeapon');
    driveActions(game);
    game.hud.onTruckAction('fireWeapon2');
    expect(flashes).toEqual(['NO WEAPON INSTALLED']);

    game.truck.equipment.itemIn = () => null;
    game.hud.onTruckAction('fireWeapon2');
    expect(flashes).toEqual(['NO WEAPON INSTALLED', 'NO WEAPON INSTALLED']);
  });

  it('sets the requested Cruise rocker state without changing the Cruise key toggle', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.truck.gear = 'D';
    const { physics } = game.truck;
    physics.cruise = null;
    physics.toggleCruise = vi.fn(() => {
      physics.cruise = physics.cruise == null ? 3 : null;
    });

    game.hud.onTruckAction('cruise', false);
    game.hud.onTruckAction('cruise', true);
    game.hud.onTruckAction('cruise', true);
    expect(physics.cruise).toBe(3);
    expect(physics.toggleCruise).toHaveBeenCalledOnce();

    game.hud.onTruckAction('cruise', false);
    expect(physics.cruise).toBeNull();
    press(game, 'cruise');
    driveActions(game);
    expect(physics.cruise).toBe(3);
  });

  it('warns when Park is rejected from the keyboard, dashboard or controller', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.gear = 'D';
    game.truck.setGear.mockReturnValue(false);

    press(game, 'park');
    driveActions(game);
    game.hud.onGearChange('P');
    game.input.gamepad.poll = vi.fn(() => ({ parkEdge: true }));
    game.input.pollGamepad('vehicle', 0.1);
    driveActions(game);

    expect(game.truck.gear).toBe('D');
    expect(game.hud.setGearLamp).not.toHaveBeenCalled();
    expect(game.hud.flash).toHaveBeenLastCalledWith('Stop the truck before selecting Park.');
    expect(calls.filter((call) => call === 'audioMixer.playWarningBeep')).toHaveLength(3);
  });

  it('cancels Cruise in Neutral and prevents Cruise from starting there', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.truck.gear = 'D';
    game.truck.physics.cruise = 5;

    press(game, 'neutral');
    press(game, 'cruise');
    driveActions(game);

    expect(game.truck.gear).toBe('N');
    expect(game.truck.physics.cruise).toBeNull();
    expect(game.truck.physics.toggleCruise).not.toHaveBeenCalled();
  });

  it('does not queue dashboard driving actions while the player is paused or on foot', async () => {
    const { game } = await setup({ onFoot: false });
    game.gamePaused = true;
    game.hud.onTruckAction('cruise');
    game.gamePaused = false;
    game.player.active = true;
    game.hud.onTruckAction('exitVehicle');
    game.player.active = false;
    driveActions(game);
    expect(game.truck.physics.toggleCruise).not.toHaveBeenCalled();
    expect(game.truck.tryLeave).not.toHaveBeenCalled();
  });

  it('starts to leave the truck only when the truck allows it', async () => {
    const { game } = await setup({ onFoot: false });
    game.beginPlayerExit = vi.fn();
    press(game, 'exitVehicle');
    driveActions(game);
    expect(game.beginPlayerExit).toHaveBeenCalledOnce();

    game.beginPlayerExit.mockClear();
    game.truck.tryLeave = vi.fn(() => false);
    press(game, 'exitVehicle');
    driveActions(game);
    expect(game.beginPlayerExit).not.toHaveBeenCalled();
    expect(game.hud.flash).toHaveBeenCalledWith("Can't leave truck. Select Park.");
  });

  it('leaves the truck in place when the reset key is pressed while driving', async () => {
    const { game } = await setup({ onFoot: false });
    press(game, 'resetVehicle');
    expect(driveActions(game)).toBe(false);
    expect(game.truck.physics.reset).not.toHaveBeenCalled();
  });

  it('asks for a recentre after a camera reset, except in the cockpit', async () => {
    const { game } = await setup({ onFoot: false });
    game.cameraRig.review = 'top';
    press(game, 'cameraReset');
    expect(driveActions(game)).toBe(true);
    expect(game.cameraRig.review).toBe('follow');

    game.cameraRig.displayMode = 'cockpit';
    game.truck.cabinView = { resetView: vi.fn(), handleKeys: vi.fn(), handleStick: vi.fn() };
    press(game, 'cameraReset');
    expect(driveActions(game)).toBe(false);
    expect(game.truck.cabinView.resetView).toHaveBeenCalledExactlyOnceWith(game.cameraRig.camera);
    expect(game.truck.cabinView.handleKeys).toHaveBeenCalled();
  });

  it('resets the cockpit view with L3 and keeps Neutral on the keyboard', async () => {
    const { game } = await setup({ onFoot: false });
    const resetView = vi.fn();
    game.truck.cabinView = { resetView, handleKeys: vi.fn(), handleStick: vi.fn() };
    game.cameraRig.displayMode = 'cockpit';
    game.truck.gear = 'D';
    game.input.cockpit = true;
    game.input.gamepad.poll = vi.fn(() => ({
      connected: true, meaningful: true, cabinResetEdge: true, lookMag: 0, lookStickX: 0, lookStickY: 0,
    }));
    game.input.pollGamepad('vehicle', 0.05);
    driveActions(game);
    expect(resetView).toHaveBeenCalledExactlyOnceWith(game.cameraRig.camera);
    expect(game.truck.gear).toBe('D');

    press(game, 'neutral');
    driveActions(game);
    expect(game.truck.gear).toBe('N');
  });

  it('selects Neutral with R1 in the cockpit and leaves the cabin view alone', async () => {
    const { game } = await setup({ onFoot: false });
    const resetView = vi.fn();
    game.truck.cabinView = { resetView, handleKeys: vi.fn(), handleStick: vi.fn() };
    game.cameraRig.displayMode = 'cockpit';
    game.truck.gear = 'D';
    game.input.cockpit = true;
    game.input.gamepad.poll = vi.fn(() => ({
      connected: true, meaningful: true, neutralEdge: true, lookMag: 0, lookStickX: 0, lookStickY: 0,
    }));
    game.input.pollGamepad('vehicle', 0.05);
    driveActions(game);
    expect(game.truck.gear).toBe('N');
    expect(resetView).not.toHaveBeenCalled();
  });

  it('keeps L3 as Neutral in the exterior truck view', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.gear = 'D';
    game.input.cockpit = false;
    game.input.gamepad.poll = vi.fn(() => ({
      connected: true, meaningful: true, cabinResetEdge: true, lookMag: 0, lookStickX: 0, lookStickY: 0,
    }));
    game.input.pollGamepad('vehicle', 0.05);
    driveActions(game);
    expect(game.truck.gear).toBe('N');
  });

  it('selects Neutral with R1 in the exterior truck view', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.gear = 'D';
    game.input.cockpit = false;
    game.input.gamepad.poll = vi.fn(() => ({
      connected: true, meaningful: true, neutralEdge: true, lookMag: 0, lookStickX: 0, lookStickY: 0,
    }));
    game.input.pollGamepad('vehicle', 0.05);
    driveActions(game);
    expect(game.truck.gear).toBe('N');
  });

  it('routes the unscaled look stick to the cabin only in cockpit view', async () => {
    const { game } = await setup({ onFoot: false });
    const handleStick = vi.fn();
    game.truck.cabinView = { handleKeys: vi.fn(), handleStick };
    game.input.lookStickX = 0.8;
    game.input.lookStickY = -0.3;

    driveActions(game, 0.05);
    expect(handleStick).not.toHaveBeenCalled();
    game.cameraRig.displayMode = 'cockpit';
    driveActions(game, 0.05);
    expect(handleStick).toHaveBeenCalledExactlyOnceWith(0.8, -0.3, 0.05, game.cameraRig.camera);
  });

  it('sends the cockpit stick to the cabin only while the controller stick is clicked', async () => {
    const { game } = await setup({ onFoot: false });
    const handleStick = vi.fn();
    game.truck.cabinView = { handleKeys: vi.fn(), handleStick };
    game.cameraRig.displayMode = 'cockpit';
    game.input.activeDevice = 'gamepad';
    game.input.lookStickX = 0.8;
    game.input.lookStickY = -0.3;

    driveActions(game, 0.05);
    expect(handleStick).not.toHaveBeenCalled();

    game.input.rightStickClick = true;
    driveActions(game, 0.05);
    expect(handleStick).toHaveBeenCalledExactlyOnceWith(0.8, -0.3, 0.05, game.cameraRig.camera);

    handleStick.mockClear();
    game.input.rightStickClick = false;
    game.input.activeDevice = 'mouse';
    game.input.lookMag = 0.8;
    driveActions(game, 0.05);
    expect(handleStick).not.toHaveBeenCalled();
  });

  it.each(['exterior', 'cockpit'])('toggles the gun reticle with the pad in %s view', async (mode) => {
    const { game } = await setup({ onFoot: false });
    const select = vi.fn();
    game.truck.cabinView = { select, handleKeys: vi.fn(), handleStick: vi.fn() };
    game.cameraRig.displayMode = mode;
    vi.spyOn(game.input.gamepad, 'poll').mockReturnValueOnce({
      ...game.input.gamepad.emptySnapshot(), gunTargetEdge: true,
    });
    game.input.pollGamepad('vehicle', 0);
    driveActions(game);
    expect(game.hud.toggleTarget).toHaveBeenCalledOnce();
    expect(select).not.toHaveBeenCalled();
    driveActions(game);
    expect(game.hud.toggleTarget).toHaveBeenCalledOnce();
  });

  it('leaves the camera review unchanged when B is pressed while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.snapCamera = false;
    game.input.pulse('KeyB');
    driveActions(game);
    expect(game.cameraRig.cycleReview).not.toHaveBeenCalled();
    expect(game.snapCamera).toBe(false);
  });

  it('fires the gun of the truck with vibration', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.vibrate = vi.fn();
    press(game, 'fireWeapon');
    driveActions(game);
    expect(game.truck.fire).toHaveBeenCalledExactlyOnceWith('weapon-1');
    expect(game.input.vibrate).toHaveBeenCalledWith(35, 0.4, 0.2);
  });

  it('drops the pad fire action in the truck but keeps reload and weapon cycling', async () => {
    const { game } = await setup({ onFoot: false });
    game.reloadActiveWeapon = vi.fn();
    game.cycleActiveWeapon = vi.fn();
    game.input.padActions.fire = true;
    game.input.padActions.reload = true;
    game.input.padActions.nextWeapon = true;
    driveActions(game);
    expect(game.input.padActions.fire).toBe(false);
    expect(game.reloadActiveWeapon).toHaveBeenCalledOnce();
    expect(game.cycleActiveWeapon).toHaveBeenCalledWith(1);
  });

  it('toggles the target and returns no recentre by default', async () => {
    const { game } = await setup({ onFoot: false });
    press(game, 'hudTarget');
    expect(driveActions(game)).toBe(false);
    expect(game.hud.toggleTarget).toHaveBeenCalledOnce();
  });
});

describe('leavingActions', () => {
  it('swallows the truck codes', async () => {
    const { game } = await setup();
    press(game, 'resetVehicle');
    press(game, 'displayMode');
    leavingActions(game);
    expect(game.truck.physics.reset).not.toHaveBeenCalled();
    const recenter = routeActions(game, { leaving: false, onFoot: false, driving: true }, NO_PROMPTS);
    expect(recenter).toBe(false);
    expect(game.truck.physics.reset).not.toHaveBeenCalled();
  });
});

describe('commonActions', () => {
  const DRIVING = { leaving: false, onFoot: false, driving: true };
  const FOOT = { leaving: false, onFoot: true, driving: false };

  it('quick saves', async () => {
    const { game } = await setup();
    game.saveProgress = vi.fn();
    press(game, 'quickSave');
    commonActions(game, 0.1, FOOT);
    expect(game.saveProgress).toHaveBeenCalledOnce();
  });

  it('does not quick save when the game is not playing', async () => {
    const { game } = await setup({ playing: false });
    game.saveProgress = vi.fn();
    press(game, 'quickSave');
    commonActions(game, 0.1, FOOT);
    expect(game.saveProgress).not.toHaveBeenCalled();
  });

  it('hides the target view when the player is not driving', async () => {
    const { game } = await setup();
    game.hud.targetActive = true;
    commonActions(game, 0.1, FOOT);
    expect(game.hud.setTargetVisible).toHaveBeenCalledWith(false);
    game.hud.setTargetVisible.mockClear();
    commonActions(game, 0.1, DRIVING);
    expect(game.hud.setTargetVisible).not.toHaveBeenCalled();
  });

  it('changes the HUD size and the map zoom', async () => {
    const { game } = await setup();
    press(game, 'navSize');
    press(game, 'navZoomIn');
    press(game, 'navZoomOut');
    commonActions(game, 0.1, FOOT);
    expect(game.hud.cycleNavSize).toHaveBeenCalledOnce();
    expect(game.hud.adjustNavZoom).toHaveBeenCalledWith(1);
    expect(game.hud.adjustNavZoom).toHaveBeenCalledWith(-1);
  });

  it('mutes the sound and shows a message', async () => {
    const { game } = await setup();
    press(game, 'mute');
    commonActions(game, 0.1, FOOT);
    expect(game.hud.flash).toHaveBeenCalledWith('Sound muted');
  });

  it('advances the clock and updates the missions while playing', async () => {
    const { game } = await setup();
    game.missions.update = vi.fn();
    commonActions(game, 0.25, FOOT);
    expect(game.world.time.advance).toHaveBeenCalledWith(0.25);
    expect(game.missions.update).toHaveBeenCalledWith(game.truck);
  });

  it('does not advance the clock when the game is not playing', async () => {
    const { game } = await setup({ playing: false });
    commonActions(game, 0.25, FOOT);
    expect(game.world.time.advance).not.toHaveBeenCalled();
  });
});

describe('stepSimulation', () => {
  it('resets the stepper and returns one when the game is not playing', async () => {
    const { game } = await setup({ playing: false });
    game.stepper = { reset: vi.fn(), advance: vi.fn(), alpha: 0.5 };
    expect(stepSimulation(game, 0.1)).toBe(1);
    expect(game.stepper.reset).toHaveBeenCalledOnce();
    expect(game.stepper.advance).not.toHaveBeenCalled();
  });

  it('runs the fixed steps of the stepper and returns its alpha', async () => {
    const { game } = await setup();
    game.stepper = { reset: vi.fn(), advance: vi.fn(() => 3), alpha: 0.25 };
    expect(stepSimulation(game, 0.1)).toBe(0.25);
    expect(game.stepper.advance).toHaveBeenCalledWith(0.1);
    expect(game.truck.physics.step).toHaveBeenCalledTimes(3);
    expect(game.player.step).toHaveBeenCalledTimes(3);
  });

  it('does not step the player while it leaves the truck or when it is in the truck', async () => {
    const { game } = await setup();
    game.stepper = { reset: vi.fn(), advance: vi.fn(() => 2), alpha: 0 };
    game.leaveSeq = { phase: 'open', age: 0 };
    stepSimulation(game, 0.1);
    expect(game.player.step).not.toHaveBeenCalled();
    expect(game.truck.physics.step).toHaveBeenCalledTimes(2);

    game.leaveSeq = null;
    game.player.active = false;
    stepSimulation(game, 0.1);
    expect(game.player.step).not.toHaveBeenCalled();
  });

  it('engages the drive gear when the truck accelerates and park is off', async () => {
    const { game } = await setup({ onFoot: false });
    game.stepper = { reset: vi.fn(), advance: vi.fn(() => 1), alpha: 0 };
    game.driveInput = vi.fn(() => ({ accelerate: true, reverse: false, gear: 'P', handbrake: true, engine: true }));
    game.truck.gear = 'N';
    stepSimulation(game, 0.1);
    expect(game.truck.setGear).toHaveBeenCalledWith('D');
    const used = game.truck.physics.step.mock.calls[0][1];
    expect(used.gear).toBe('D');
    expect(used.handbrake).toBe(false);
  });

  it('engages reverse', async () => {
    const { game } = await setup({ onFoot: false });
    game.stepper = { reset: vi.fn(), advance: vi.fn(() => 1), alpha: 0 };
    game.driveInput = vi.fn(() => ({ accelerate: false, reverse: true, engine: true }));
    stepSimulation(game, 0.1);
    expect(game.truck.setGear).toHaveBeenCalledWith('R');
  });

  it.each([['D', 'accelerate', 5, false], ['R', 'reverse', -5, true]])(
    'selects Neutral when the %s input is released',
    async (gear, direction, speed, brake) => {
      const { game } = await setup({ onFoot: false });
      game.truck.engineOn = true;
      game.truck.gear = gear;
      game.truck.physics.speed = speed;
      game.stepper = { reset: vi.fn(), advance: vi.fn(() => 1), alpha: 0 };
      const input = { [direction]: false, engine: true, brake };
      game.driveInput = () => ({ ...input });

      stepSimulation(game, 0.1);
      expect(game.truck.gear).toBe('N');
      expect(game.truck.physics.step.mock.lastCall[1]).toMatchObject({
        gear: 'N', handbrake: false, engine: true, brake,
      });

      input[direction] = true;
      input.brake = false;
      stepSimulation(game, 0.1);
      expect(game.truck.gear).toBe(gear);
    },
  );

  it.each([['D', 5], ['R', -5]])('keeps %s engaged until cruise is cancelled', async (gear, speed) => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.truck.gear = gear;
    game.truck.physics.cruise = speed;
    game.truck.physics.toggleCruise.mockImplementation(() => { game.truck.physics.cruise = null; });

    stepSimulation(game, 0.1);
    expect(game.truck.gear).toBe(gear);
    expect(game.truck.physics.cruise).toBe(speed);

    press(game, 'cruise');
    driveActions(game);
    stepSimulation(game, 0.1);
    expect(game.truck.gear).toBe('N');
  });

  it('keeps Drive while light controller throttle still applies power', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.gear = 'D';
    const input = { accelerate: false, reverse: false, throttle: 0.15, engine: true };
    game.driveInput = () => ({ ...input });

    stepSimulation(game, 0.1);
    expect(game.truck.gear).toBe('D');

    input.throttle = 0;
    stepSimulation(game, 0.1);
    expect(game.truck.gear).toBe('N');
  });

  it.each(['P', 'N'])('keeps %s until the held drive input is released', async (gear) => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.truck.gear = 'D';
    game.stepper = { reset: vi.fn(), advance: vi.fn(() => 1), alpha: 0 };
    const input = { accelerate: true, reverse: false, engine: true };
    game.driveInput = () => ({ ...input });

    game.hud.onGearChange(gear);
    stepSimulation(game, 0.1);
    expect(game.truck.physics.step.mock.lastCall[1]).toMatchObject({ gear, handbrake: gear === 'P' });

    input.accelerate = false;
    stepSimulation(game, 0.1);
    expect(game.truck.gear).toBe(gear);
    input.reverse = true;
    stepSimulation(game, 0.1);
    expect(game.truck.gear).toBe('R');
  });
});

describe('updateCameraAndHud', () => {
  it('moves the leave sequence while the player leaves the truck', async () => {
    const { game } = await setup();
    game.leaveSeq = { phase: 'open', age: 0 };
    game.updateLeaveSeq = vi.fn();
    updateCameraAndHud(game, 0.1, false);
    expect(game.updateLeaveSeq).toHaveBeenCalledWith(0.1);
    expect(calls).not.toContain('cameraRig.followPlayer');
    expect(game.hud.setDashVisible).toHaveBeenCalledWith(false);
  });

  it('follows the player on foot when the review mode is follow', async () => {
    const { game } = await setup();
    game.snapCamera = true;
    updateCameraAndHud(game, 0.1, false);
    expect(game.cameraRig.followPlayer).toHaveBeenCalledWith(game.player, 0.1, true);
    expect(game.snapCamera).toBe(false);
  });

  it('returns an overview camera to the player follow view while walking', async () => {
    const { game } = await setup();
    game.cameraRig.review = 'top';
    updateCameraAndHud(game, 0.1, false);
    expect(game.cameraRig.review).toBe('follow');
    expect(game.cameraRig.followPlayer).toHaveBeenCalled();
    expect(game.cameraRig.follow).not.toHaveBeenCalled();
  });

  it('updates the labels while playing and the HUD with the player heading on foot', async () => {
    const { game } = await setup();
    game.updatePlaceLabels = vi.fn();
    game.player.yaw = 1.25;
    updateCameraAndHud(game, 0.1, false);
    expect(game.updatePlaceLabels).toHaveBeenCalledOnce();
    const args = game.hud.update.mock.calls[0];
    expect(args[7]).toEqual({ heading: 1.25, showTruck: true });
    expect(args[2]).toBe('12:00');
    expect(args[8]).toBe('Day 1');
    expect(game.hud.setDashVisible).toHaveBeenCalledWith(false);
  });

  it('uses the truck heading while driving, and shows the dash', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.object.rotation.y = 0.5;
    game.truck.object.updateMatrixWorld(true);
    updateCameraAndHud(game, 0.1, true);
    const args = game.hud.update.mock.calls[0];
    expect(args[7].heading).toBeCloseTo(0.5);
    expect(args[7].showTruck).toBe(false);
    expect(game.hud.setDashVisible).toHaveBeenCalledWith(true);
  });

  it('shows the paused clock label', async () => {
    const { game } = await setup();
    game.world.time.paused = true;
    updateCameraAndHud(game, 0.1, false);
    expect(game.hud.update.mock.calls[0][2]).toBe('12:00 paused');
  });

  it('does not update the HUD when the chrome is hidden, and it closes a stale local map', async () => {
    const { game } = await setup();
    game.controls.chromeHidden = true;
    game.mapRendering.localOpen = true;
    updateCameraAndHud(game, 0.1, false);
    expect(game.hud.update).not.toHaveBeenCalled();
    expect(game.mapRendering.setLocalMapOpen).toHaveBeenCalledWith(false);
  });

  it('syncs the HUD map viewport when the HUD wants the world map', async () => {
    const { game } = await setup();
    game.hud.wantsHudWorldMap = () => true;
    game.hud.terrainMap = { zoom: 2 };
    game.player.at = { x: 7, y: 1, z: 9 };
    updateCameraAndHud(game, 0.1, false);
    expect(game.mapRendering.syncHudViewport).toHaveBeenCalledWith({
      focusX: 7,
      focusZ: 9,
      heading: game.player.yaw,
      zoom: 2,
    });
    expect(game.mapRendering.tick).toHaveBeenCalledWith(0.1, { hud: true, local: false });
  });
});
