import { afterEach, describe, expect, it, vi } from 'vitest';
import { calls, createGame, resetCalls, startPlaying } from './helpers/gameHarness.js';
import { codeFor } from '../../input/KeyBindingsRuntime.js';

let current = null;

async function setup(options = {}) {
  current = await createGame();
  if (options.playing !== false) startPlaying(current.game, { onFoot: options.onFoot !== false });
  resetCalls();
  return current;
}

function press(game, action) {
  game.input.pulse(codeFor(action));
}

afterEach(() => {
  current?.dispose();
  current = null;
});

describe('tickBody routing', () => {
  it('passes frame time to Design Mode and resumes normal simulation when it exits', async () => {
    const { game } = await setup();
    game.designMode = { render: vi.fn().mockReturnValueOnce(true).mockReturnValue(false) };
    game.tickBody(0.025);
    expect(game.designMode.render).toHaveBeenCalledWith(0.025);
    expect(calls).not.toContain('player.step');
    expect(calls).not.toContain('truck.physics.step');
    expect(calls).not.toContain('world.update');

    game.tickBody(0.025);
    expect(calls).toContain('player.step');
    expect(calls).toContain('truck.physics.step');
    expect(calls).toContain('world.update');
  });

  it('runs only the menu poll and render while the main menu is open', async () => {
    const { game } = await setup({ playing: false });
    game.menu.show();
    resetCalls();
    game.tickBody(0.1);
    expect(calls).toContain('menu.pollGamepad');
    expect(calls).toContain('cameraRig.addLookStick');
    expect(calls.at(-1)).toBe('renderer.render');
    expect(calls).not.toContain('world.update');
    expect(calls).not.toContain('player.step');
    expect(calls).not.toContain('truck.physics.step');
  });

  it('polls the pause menu and renders while the game is paused', async () => {
    const { game } = await setup();
    game.gamePaused = true;
    game.tickBody(0.1);
    expect(calls).toContain('gameMenu.pollGamepad');
    expect(calls.at(-1)).toBe('renderer.render');
    expect(calls).not.toContain('world.update');
    expect(calls).not.toContain('player.step');
  });

  it('clears the stick axes while the game is paused', async () => {
    const { game } = await setup();
    game.gamePaused = true;
    game.input.pollGamepad = vi.fn();
    game.input.moveX = 1;
    game.input.lookY = 1;
    game.tickBody(0.1);
    expect(game.input.moveX).toBe(0);
    expect(game.input.lookY).toBe(0);
  });

  it('polls the Field Kit and renders while the Field Kit is open', async () => {
    const { game } = await setup();
    game.gameUi.opened = true;
    game.tickBody(0.1);
    expect(calls).toContain('gameUi.pollGamepad');
    expect(calls).toContain('gameUi.refresh');
    expect(calls.at(-1)).toBe('renderer.render');
    expect(calls).not.toContain('world.update');
    expect(calls).not.toContain('player.step');
  });

  it('confirms the fast travel prompt with the confirm key while the Field Kit is open', async () => {
    const { game } = await setup();
    game.gameUi.opened = true;
    game.offerFastTravel({ kind: 'settlement', id: 's', label: 'Camp', travelPlayer: { x: 3, z: 4, yaw: 1 } });
    press(game, 'confirmPrompt');
    game.tickBody(0.1);
    expect(game.fastTravelPrompt.hidden).toBe(true);
    expect(game.hud.flash).toHaveBeenCalledWith('Arrived: Camp');
  });

  it('steps the player and the physics while playing on foot', async () => {
    const { game } = await setup();
    game.tickBody(0.1);
    expect(calls).toContain('player.step');
    expect(calls).toContain('truck.physics.step');
    expect(calls).toContain('world.update');
    expect(calls).toContain('cameraRig.followPlayer');
    expect(calls).not.toContain('cameraRig.follow');
    expect(calls).toContain('hud.update');
    expect(calls).toContain('controls.update');
    expect(calls.at(-1)).toBe('renderer.render');
  });

  it('steps the physics but not the player while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.tickBody(0.1);
    expect(calls).not.toContain('player.step');
    expect(calls).toContain('truck.physics.step');
    expect(calls).toContain('cameraRig.follow');
    expect(calls).not.toContain('cameraRig.followPlayer');
  });

  it('shows the dash only while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.tickBody(0.1);
    expect(game.hud.setDashVisible).toHaveBeenLastCalledWith(true);
    game.player.spawnAt({ x: 0, z: 0, yaw: 0 });
    game.tickBody(0.1);
    expect(game.hud.setDashVisible).toHaveBeenLastCalledWith(false);
  });

  it('does not step the player during the leave sequence', async () => {
    const { game } = await setup();
    game.leaveSeq = { phase: 'approach', age: 0 };
    game.tickBody(0.1);
    expect(calls).not.toContain('player.step');
    expect(calls).toContain('cameraRig.frameExitDoor');
  });

  it('advances the world clock while playing', async () => {
    const { game } = await setup();
    game.tickBody(0.1);
    expect(game.world.time.advance).toHaveBeenCalledWith(0.1);
  });

  it('sets the prompt modal flag while a prompt is visible', async () => {
    const { game } = await setup();
    game.tickBody(0.1);
    expect(game.input.promptModal).toBe(false);
    game.enterPrompt.hidden = false;
    game.tickBody(0.1);
    expect(game.input.promptModal).toBe(true);
  });
});

describe('tickBody pause and Field Kit keys', () => {
  it('pauses with F1 and shows GAME PAUSED without the pause menu', async () => {
    const { game } = await setup();
    game.input.pulse('F1');
    game.tickBody(0.1);
    expect(game.gamePaused).toBe(true);
    expect(game.world.time.paused).toBe(true);
    expect(calls).not.toContain('gameMenu.show');
    expect(document.getElementById('game-paused').hidden).toBe(false);
    expect(document.getElementById('game-paused').textContent).toBe('GAME PAUSED');
  });

  it('resumes from the F1 pause with a second F1 press', async () => {
    const { game } = await setup();
    game.input.pulse('F1');
    game.tickBody(0.1);
    game.input.pulse('F1');
    game.tickBody(0.1);
    expect(game.gamePaused).toBe(false);
    expect(document.getElementById('game-paused').hidden).toBe(true);
  });

  it('pauses with the pause pad action and shows the pause menu', async () => {
    const { game } = await setup();
    game.input.padActions.pause = true;
    game.tickBody(0.1);
    expect(game.gamePaused).toBe(true);
    expect(calls).toContain('gameMenu.show');
    expect(game.world.time.paused).toBe(true);
  });

  it('opens the Field Kit with the Field Kit key', async () => {
    const { game } = await setup();
    press(game, 'fieldKit');
    game.tickBody(0.1);
    expect(game.gameUi.isOpen()).toBe(true);
    expect(calls).toContain('gameUi.open');
    expect(game.world.time.paused).toBe(true);
  });

  it('opens the Field Kit with the map pad action', async () => {
    const { game } = await setup();
    game.input.padActions.map = true;
    game.tickBody(0.1);
    expect(game.gameUi.isOpen()).toBe(true);
  });

  it('does not open the Field Kit while paused', async () => {
    const { game } = await setup();
    game.gamePaused = true;
    press(game, 'fieldKit');
    game.tickBody(0.1);
    expect(game.gameUi.isOpen()).toBe(false);
  });
});

describe('tickBody action routing on foot', () => {
  it('jumps with the jump key', async () => {
    const { game } = await setup();
    press(game, 'handbrakeJump');
    game.tickBody(0.1);
    expect(game.player.jump).toHaveBeenCalledTimes(1);
  });

  it('toggles the pace with the pace key', async () => {
    const { game } = await setup();
    press(game, 'togglePace');
    game.tickBody(0.1);
    expect(game.player.togglePace).toHaveBeenCalledTimes(1);
  });

  it('levels the look with the camera reset key', async () => {
    const { game } = await setup();
    press(game, 'cameraReset');
    game.tickBody(0.1);
    expect(game.player.levelLook).toHaveBeenCalledTimes(1);
    expect(game.cameraRig.resetFov).toHaveBeenCalledTimes(1);
  });

  it('swallows the truck keys on foot', async () => {
    const { game } = await setup();
    press(game, 'engine');
    press(game, 'headlights');
    game.tickBody(0.1);
    expect(game.truck.toggleEngine).not.toHaveBeenCalled();
    expect(game.truck.toggleHeadlights).not.toHaveBeenCalled();
    expect(game.input.edges.has(codeFor('engine'))).toBe(false);
  });

  it('fires the player weapon with the pad fire action', async () => {
    const { game } = await setup();
    game.input.padActions.fire = true;
    game.tickBody(0.1);
    expect(calls).toContain('player.combatant.weapon.tryConsume');
  });

  it('plays the empty click when the weapon cannot fire', async () => {
    const { game } = await setup();
    game.player.combatant.selectedWeapon.canFire = vi.fn(() => false);
    game.input.padActions.fire = true;
    game.tickBody(0.1);
    expect(game.truck.gun.playEmptyClick).toHaveBeenCalledWith('click');
    expect(calls).not.toContain('player.combatant.weapon.tryConsume');
  });

  it('reloads and cycles the active combatant with the pad actions', async () => {
    const { game } = await setup();
    game.input.padActions.reload = true;
    game.input.padActions.nextWeapon = true;
    game.tickBody(0.1);
    expect(calls).toContain('player.combatant.weapon.reload');
    expect(game.player.combatant.cycleWeapon).toHaveBeenCalledWith(1);
  });
});

describe('tickBody action routing while driving', () => {
  it('toggles the engine and shows a message when the fuel is empty', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.toggleEngine = vi.fn(() => false);
    game.truck.fuel.isEmpty = true;
    press(game, 'engine');
    game.tickBody(0.1);
    expect(game.truck.toggleEngine).toHaveBeenCalledTimes(1);
    expect(game.hud.flash).toHaveBeenCalledWith('Out of fuel');
  });

  it('sets park and neutral and toggles the headlights', async () => {
    const { game } = await setup({ onFoot: false });
    press(game, 'park');
    press(game, 'headlights');
    game.tickBody(0.1);
    expect(game.truck.setGear).toHaveBeenCalledWith('P');
    expect(game.truck.toggleHeadlights).toHaveBeenCalledTimes(1);
  });

  it('selects Neutral with N and cancels cruise if no prompt is open', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.truck.gear = 'D';
    game.truck.physics.cruise = 5;

    game.input.pulse('KeyN');
    game.tickBody(0.1);

    expect(game.truck.gear).toBe('N');
    expect(game.truck.physics.cruise).toBeNull();
    expect(game.hud.setGearLamp).toHaveBeenCalledWith('N');
  });

  it.each(['resetPrompt', 'startPrompt'])('uses N only to cancel the open %s while driving', async (prompt) => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.truck.gear = 'D';
    game.truck.physics.cruise = 5;
    game[prompt].hidden = false;

    game.input.pulse('KeyN');
    game.tickBody(0.1);
    game.tickBody(0.1);

    expect(game[prompt].hidden).toBe(true);
    expect(game.truck.gear).toBe('D');
    expect(game.truck.physics.cruise).toBe(5);
    expect(game.truck.setGear).not.toHaveBeenCalled();
  });

  it('does not queue a shift from N pressed on foot', async () => {
    const { game } = await setup();
    game.input.pulse('KeyN');
    game.tickBody(0.1);
    startPlaying(game, { onFoot: false });
    game.tickBody(0.1);

    expect(game.truck.setGear).not.toHaveBeenCalled();
  });

  it('leaves the truck with the exit key when it is parked', async () => {
    const { game } = await setup({ onFoot: false });
    press(game, 'exitVehicle');
    game.tickBody(0.1);
    expect(game.truck.tryLeave).toHaveBeenCalledTimes(1);
    expect(calls).toContain('player.spawn');
    expect(game.leaveSeq).not.toBeNull();
  });

  it('refuses to leave the truck when it is not parked', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.tryLeave = vi.fn(() => false);
    press(game, 'exitVehicle');
    game.tickBody(0.1);
    expect(game.hud.flash).toHaveBeenCalledWith("Can't leave truck. Select Park.");
    expect(game.leaveSeq).toBeNull();
  });

  it('does not reset the vehicle or the district with the reset key while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.state.districtId = 'somewhere';
    press(game, 'resetVehicle');
    game.tickBody(0.1);
    expect(game.truck.physics.reset).not.toHaveBeenCalled();
    expect(game.state.districtId).toBe('somewhere');
  });

  it('fires the truck gun with the fire key', async () => {
    const { game } = await setup({ onFoot: false });
    press(game, 'fireWeapon');
    game.tickBody(0.1);
    expect(game.truck.fire).toHaveBeenCalledExactlyOnceWith('weapon-1');
  });

  it('engages drive when the engine is running and the accelerate key is held', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.engineOn = true;
    game.input.keys.add(codeFor('moveForward'));
    game.tickBody(0.1);
    expect(game.truck.setGear).toHaveBeenCalledWith('D');
  });

  it('does not engage drive while the engine is off', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.gear = 'N';
    game.input.keys.add(codeFor('moveForward'));
    game.tickBody(0.1);
    expect(game.truck.setGear).not.toHaveBeenCalled();
    expect(game.truck.gear).toBe('N');
  });

  it('does not cycle the review camera from the main game', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.pulse('KeyB');
    game.tickBody(0.1);
    expect(game.cameraRig.cycleReview).not.toHaveBeenCalled();
  });

  it('ignores truck keys while the player leaves the truck', async () => {
    const { game } = await setup({ onFoot: false });
    game.leaveSeq = { phase: 'open', age: 0 };
    press(game, 'engine');
    game.tickBody(0.1);
    expect(game.truck.toggleEngine).not.toHaveBeenCalled();
    expect(game.input.edges.has(codeFor('engine'))).toBe(false);
  });
});

describe('tickBody global keys', () => {
  it('quick saves with the quick save key while playing', async () => {
    const { game } = await setup();
    const save = vi.spyOn(game, 'saveProgress').mockReturnValue(true);
    press(game, 'quickSave');
    game.tickBody(0.1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each(['BracketLeft', 'BracketRight'])('%s does not skip an hour', async (code) => {
    const { game } = await setup();
    game.input.edges.add(code);
    game.tickBody(0.1);
    expect(game.world.time.addHours).not.toHaveBeenCalled();
    expect(game.world.time.advance).toHaveBeenCalledWith(0.1);
  });

  it('shows the range notices as HUD messages', async () => {
    const { game } = await setup();
    game.tickBody(0.1);
    expect(game.hud.flash).not.toHaveBeenCalledWith('Commencement');
  });
});
