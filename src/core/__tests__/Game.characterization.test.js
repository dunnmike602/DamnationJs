import { afterEach, describe, expect, it, vi } from 'vitest';
import { calls, createGame, resetCalls, startPlaying } from './helpers/gameHarness.js';
import { codeFor } from '../../input/KeyBindingsRuntime.js';
import { audioMixer, isGameAudioHeld } from '../../audio/AudioMixer.js';
import { PLAYER_SPAWN } from '../../world/fortSable.js';
import { discoverablePlaces } from '../../systems/map/MapCatalog.js';
import { BOARD_OPEN_HOLD, LEAVE_APPROACH } from '../LeaveSequence.js';

let current = null;

async function setup({ onFoot = true, playing = true } = {}) {
  current = await createGame();
  if (playing) startPlaying(current.game, { onFoot });
  resetCalls();
  return current;
}

afterEach(() => {
  current?.dispose();
  current = null;
});

describe('construction', () => {
  it('creates the game with the fake collaborators in the idle state', async () => {
    const { game } = await setup({ playing: false });
    expect(game.playing).toBe(false);
    expect(game.gamePaused).toBe(false);
    expect(game.player.active).toBe(false);
    expect(game.leaveSeq).toBeNull();
    expect(game.padAimActive).toBe(false);
    expect(game.fastTravelPending).toBeNull();
  });

  it('runs the set-up calls in a fixed order', async () => {
    current = await createGame();
    expect(current.constructionCalls).toEqual([
      'perfStats.setEnabled',
      'renderer.setRenderScale',
      'world.setDetailTier',
      'perfStats.setRenderScale',
      'renderer.setShadowsEnabled',
      'hud.setHudWorldMap',
      'mapRendering.setQuality',
      'mapRendering.bind',
      'mapRendering.renderer.setHiddenObjects',
      'hud.setMapRendering',
      'cameraRig.resize',
      'renderer.setView',
    ]);
  });

  it('finds the page elements', async () => {
    const { game, dom } = await setup({ playing: false });
    expect(game.centreCursor).toBe(dom.elements['#centre-cursor']);
    expect(game.interactHint).toBe(dom.elements['#interact-hint']);
    expect(game.enterPrompt).toBe(dom.elements['#enter-prompt']);
    expect(game.resetPrompt).toBe(dom.elements['#reset-range-prompt']);
    expect(game.startPrompt).toBe(dom.elements['#start-exercise-prompt']);
    expect(game.fastTravelPrompt).toBe(dom.elements['#fast-travel-prompt']);
  });

  it('connects the camera events to the player and the world', async () => {
    const { game } = await setup({ playing: false });
    game.cameraRig.onLook(1, 2, { stick: true });
    expect(game.player.look).toHaveBeenCalledWith(1, 2, { stick: true });
    game.handleWorldTap = vi.fn();
    game.cameraRig.onTap({ clientX: 1 });
    expect(game.handleWorldTap).toHaveBeenCalledWith({ clientX: 1 });
  });

  it('gives a menu and a pause menu their callbacks', async () => {
    const { game } = await setup({ playing: false });
    for (const name of ['hasSave', 'listSaves', 'saveProblem', 'getGameSettings', 'onContinue', 'onNewGame', 'onLoadSlot', 'onDeleteSlot']) {
      expect(typeof game.menu.options[name]).toBe('function');
    }
    for (const name of ['listSaves', 'saveProblem', 'getGameSettings', 'onQuickSave', 'onNamedSave', 'onLoadSlot', 'onQuit']) {
      expect(typeof game.gameMenu.options[name]).toBe('function');
    }
    expect(game.menu.options.hasSave()).toBe(false);
    expect(game.menu.options.listSaves()).toEqual([]);
    expect(game.menu.options.saveProblem()).toBeNull();
  });

  it('gives the Field Kit its data callbacks', async () => {
    const { game } = await setup();
    const hooks = game.gameUi.hooks;
    expect(hooks.getModeLabel()).toBe('On foot');
    expect(hooks.getCargoCapacityKg()).toBe(1000);
    expect(hooks.getLiveInventory().map((item) => item.id)).toEqual(['browning-machine-gun', 'searchlight']);
    expect(hooks.getMapState()).toMatchObject({ showTruck: true, truckAcquired: true, vehicleName: 'Hellhound' });
    expect(hooks.isPromptBlocking()).toBe(false);
    game.fastTravelPrompt.hidden = false;
    expect(hooks.isPromptBlocking()).toBe(true);
    game.player.active = false;
    expect(hooks.getModeLabel()).toBe('Vehicle crew');
  });

  it('refreshes the Field Kit when the inventory changes while it is open', async () => {
    const { game } = await setup();
    game.inventory.onChange();
    expect(calls).not.toContain('gameUi.refresh');
    game.gameUi.opened = true;
    game.inventory.onChange();
    expect(calls).toContain('gameUi.refresh');
  });
});

describe('window keys', () => {
  function keydown(dom, action, extra = {}) {
    const event = { code: codeFor(action), preventDefault: vi.fn(), repeat: false, ...extra };
    dom.fireWindow('keydown', event);
    return event;
  }

  it('pauses with the pause key while playing', async () => {
    const { game, dom } = await setup();
    const event = keydown(dom, 'pauseMenu');
    expect(game.gamePaused).toBe(true);
    expect(game.gameMenu.show).toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('opens the pause menu from an F1 pause', async () => {
    const { game, dom } = await setup();
    game.setGamePaused(true, { menu: false });
    keydown(dom, 'pauseMenu');
    expect(game.gamePaused).toBe(true);
    expect(game.gameMenu.show).toHaveBeenCalled();
    expect(document.getElementById('game-paused').hidden).toBe(true);
  });

  it('ignores the pause key while the main menu is open', async () => {
    const { game, dom } = await setup();
    game.menu.visible = true;
    keydown(dom, 'pauseMenu');
    expect(game.gamePaused).toBe(false);
  });

  it('ignores the pause key when the game is not playing', async () => {
    const { game, dom } = await setup({ playing: false });
    keydown(dom, 'pauseMenu');
    expect(game.gamePaused).toBe(false);
  });

  it('does not open the pause menu a second time', async () => {
    const { game, dom } = await setup();
    game.gameMenu.visible = true;
    keydown(dom, 'pauseMenu');
    expect(game.gamePaused).toBe(false);
  });

  it('swallows the Field Kit key so the browser does not use it', async () => {
    const { dom } = await setup();
    const event = keydown(dom, 'fieldKit');
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('lets the open Field Kit handle a key first', async () => {
    const { game, dom } = await setup();
    game.gameUi.opened = true;
    game.gameUi.handleKey = vi.fn(() => true);
    keydown(dom, 'pauseMenu');
    expect(game.gamePaused).toBe(false);
    expect(game.gameUi.handleKey).toHaveBeenCalled();
  });
});

describe('prompts', () => {
  it('hides each prompt', async () => {
    const { game } = await setup();
    game.enterPrompt.hidden = false;
    game.resetPrompt.hidden = false;
    game.startPrompt.hidden = false;
    game.hideEnterPrompt();
    game.hideResetPrompt();
    game.hideStartPrompt();
    expect(game.enterPrompt.hidden).toBe(true);
    expect(game.resetPrompt.hidden).toBe(true);
    expect(game.startPrompt.hidden).toBe(true);
  });

  it('runs the action of a prompt button', async () => {
    const { game } = await setup();
    game.beginDrive = vi.fn();
    game.hideEnterPrompt = vi.fn();
    game.confirmResetRange = vi.fn();
    game.hideResetPrompt = vi.fn();
    game.confirmStartExercise = vi.fn();
    game.hideStartPrompt = vi.fn();
    game.confirmFastTravel = vi.fn();
    game.hideFastTravelPrompt = vi.fn();
    game.enterYes.emit('click');
    game.enterNo.emit('click');
    game.resetYes.emit('click');
    game.resetNo.emit('click');
    game.startYes.emit('click');
    game.startNo.emit('click');
    game.fastTravelYes.emit('click');
    game.fastTravelNo.emit('click');
    expect(game.beginDrive).toHaveBeenCalledTimes(1);
    expect(game.hideEnterPrompt).toHaveBeenCalledTimes(1);
    expect(game.confirmResetRange).toHaveBeenCalledTimes(1);
    expect(game.hideResetPrompt).toHaveBeenCalledTimes(1);
    expect(game.confirmStartExercise).toHaveBeenCalledTimes(1);
    expect(game.hideStartPrompt).toHaveBeenCalledTimes(1);
    expect(game.confirmFastTravel).toHaveBeenCalledTimes(1);
    expect(game.hideFastTravelPrompt).toHaveBeenCalledTimes(1);
  });

  it('resets the range and shows a message', async () => {
    const { game } = await setup();
    game.resetPrompt.hidden = false;
    game.confirmResetRange();
    expect(game.resetPrompt.hidden).toBe(true);
    expect(game.hud.flash).toHaveBeenCalledWith('RANGE RESET');
  });

  it('starts the exercise and shows a message', async () => {
    const { game } = await setup();
    game.startPrompt.hidden = false;
    game.confirmStartExercise();
    expect(game.startPrompt.hidden).toBe(true);
    expect(game.hud.flash).toHaveBeenCalledWith('Exercise Started');
  });

  it('confirms the enter prompt with the confirm key', async () => {
    const { game } = await setup();
    game.enterPrompt.hidden = false;
    game.input.pulse(codeFor('confirmPrompt'));
    game.input.padActions.fire = true;
    game.firePlayerWeapon = vi.fn();
    game.tickBody(0.1);
    expect(game.truck.openDriverDoor).toHaveBeenCalled();
    expect(game.player.standDown).not.toHaveBeenCalled();
    expect(game.firePlayerWeapon).not.toHaveBeenCalled();
    expect(game.enterPrompt.hidden).toBe(true);
  });

  it('cancels the enter prompt with the cancel key', async () => {
    const { game } = await setup();
    game.enterPrompt.hidden = false;
    game.input.pulse(codeFor('cancelPrompt'));
    game.tickBody(0.1);
    expect(game.enterPrompt.hidden).toBe(true);
    expect(game.truck.board).not.toHaveBeenCalled();
  });

  it('confirms the reset prompt with the pad confirm action', async () => {
    const { game } = await setup();
    game.resetPrompt.hidden = false;
    game.input.padActions.confirm = true;
    game.input.pollGamepad = vi.fn();
    game.tickBody(0.1);
    expect(game.hud.flash).toHaveBeenCalledWith('RANGE RESET');
  });

  it('confirms the start prompt before the reset prompt when both are shown', async () => {
    const { game } = await setup();
    game.resetPrompt.hidden = false;
    game.startPrompt.hidden = false;
    game.input.pulse(codeFor('confirmPrompt'));
    game.tickBody(0.1);
    expect(game.hud.flash).toHaveBeenCalledWith('Exercise Started');
    expect(game.hud.flash).not.toHaveBeenCalledWith('RANGE RESET');
  });
});

describe('boarding and leaving the truck', () => {
  function finishBoarding(game) {
    game.updateLeaveSeq(0.01);
    game.updateLeaveSeq(BOARD_OPEN_HOLD);
    game.updateLeaveSeq(0.01);
  }

  it('boards the truck from on foot', async () => {
    const { game } = await setup();
    game.player.spawnAt({ x: 3, z: 4, yaw: 0.2 });
    resetCalls();
    game.beginDrive();
    expect(game.lastFootPose).toEqual({ x: 3, z: 4, yaw: 0.2 });
    expect(game.snapCamera).toBe(true);
    expect(game.player.standDown).not.toHaveBeenCalled();
    finishBoarding(game);
    expect(game.player.standDown).toHaveBeenCalled();
    expect(game.cameraRig.onFoot).toBe(false);
    expect(game.cameraRig.review).toBe('follow');
    expect(game.cameraRig.resetFov).toHaveBeenCalled();
    expect(game.hud.setCockpitAvailable).toHaveBeenLastCalledWith(true);
    expect(game.input.profile).toBe('vehicle');
    expect(game.truck.board).toHaveBeenCalled();
    expect(game.cameraRig.placed).toBe(false);
    expect(game.hud.flash).not.toHaveBeenCalled();
  });

  it('announces the truck the first time the player boards it', async () => {
    const { game } = await setup();
    game.truck.isAcquired = false;
    game.beginDrive();
    finishBoarding(game);
    expect(game.hud.flash).toHaveBeenCalledWith('Hellhound has been acquired');
    expect(calls).toContain('mapRendering.renderer.setHiddenObjects');
  });

  it('does not board when the player is not on foot, not playing, or leaving', async () => {
    const { game } = await setup({ onFoot: false });
    game.beginDrive();
    game.player.active = true;
    game.playing = false;
    game.beginDrive();
    game.playing = true;
    game.leaveSeq = { phase: 'open', age: 0 };
    game.beginDrive();
    expect(game.truck.board).not.toHaveBeenCalled();
  });

  it('hides the prompts when boarding', async () => {
    const { game } = await setup();
    game.enterPrompt.hidden = false;
    game.resetPrompt.hidden = false;
    game.startPrompt.hidden = false;
    game.beginDrive();
    expect(game.enterPrompt.hidden).toBe(true);
    expect(game.resetPrompt.hidden).toBe(true);
    expect(game.startPrompt.hidden).toBe(true);
  });

  it('starts the leave sequence in the exterior view', async () => {
    const { game } = await setup({ onFoot: false });
    game.beginPlayerExit();
    expect(game.player.spawn).toHaveBeenCalledWith(game.truck);
    expect(game.lastFootPose).toBeNull();
    expect(game.cameraRig.onFoot).toBe(false);
    expect(game.cameraRig.displayMode).toBe('exterior');
    expect(game.cameraRig.recenter).toHaveBeenCalledWith(game.truck);
    expect(game.leaveSeq).toEqual({ phase: 'approach', age: 0 });
    expect(game.input.profile).toBe('onFoot');
    expect(game.hud.setCockpitAvailable).toHaveBeenCalledWith(false);
  });

  it('keeps the camera on the left cab while the driver door opens', async () => {
    const { game } = await setup({ onFoot: false });
    game.leaveSeq = { phase: 'open', age: 0.1 };
    game.updateLeaveSeq(0.1);
    expect(game.leaveSeq.phase).toBe('open');
    expect(game.cameraRig.frameExitDoor).toHaveBeenCalledWith(game.truck, 1, expect.any(Number));
  });

  it('starts the camera approach before opening the door', async () => {
    const { game } = await setup({ onFoot: false });
    game.beginPlayerExit();
    game.updateLeaveSeq(LEAVE_APPROACH / 2);
    expect(game.cameraRig.frameExitDoor).toHaveBeenCalledWith(game.truck, 0.5, expect.any(Number));
    expect(game.truck.openDriverDoor).not.toHaveBeenCalled();
    game.updateLeaveSeq(LEAVE_APPROACH / 2);
    expect(game.leaveSeq.phase).toBe('open');
    expect(game.cameraRig.frameExitDoor).toHaveBeenLastCalledWith(game.truck, 1, expect.any(Number));
    expect(game.truck.openDriverDoor).toHaveBeenCalledOnce();
  });

  it('blends the camera to the player and then ends the sequence', async () => {
    const { game } = await setup({ onFoot: false });
    game.player.spawnAt({ x: 5, z: 5, yaw: 0 });
    game.leaveSeq = { phase: 'open', age: 0 };
    game.updateLeaveSeq(0.5);
    expect(game.leaveSeq.phase).toBe('blend');
    expect(game.leaveSeq.age).toBe(0);
    game.updateLeaveSeq(0.4);
    expect(game.leaveSeq).not.toBeNull();
    expect(game.cameraRig.aim).toHaveBeenCalled();
    game.updateLeaveSeq(0.6);
    expect(game.leaveSeq).toBeNull();
    expect(game.cameraRig.onFoot).toBe(true);
    expect(game.cameraRig.chaseYaw).toBe(0);
    expect(game.cameraRig.placed).toBe(true);
    expect(game.cameraRig.camera.position.x).toBeCloseTo(5);
    expect(game.cameraRig.camera.position.y).toBeCloseTo(2.6);
  });

  it('does nothing without a sequence', async () => {
    const { game } = await setup();
    game.updateLeaveSeq(0.5);
    expect(calls).toEqual([]);
  });
});

describe('pause and Field Kit', () => {
  it('pauses the game and shows the pause menu', async () => {
    const { game } = await setup();
    game.world.droneSounds = { suspendFlight: vi.fn() };
    game.setGamePaused(true);
    expect(game.gamePaused).toBe(true);
    expect(game.world.time.paused).toBe(true);
    expect(game.world.droneSounds.suspendFlight).toHaveBeenCalledTimes(1);
    expect(game.gameMenu.show).toHaveBeenCalledTimes(1);
    expect(isGameAudioHeld()).toBe(true);
  });

  it('holds game audio while paused and releases it afterwards', async () => {
    const { game } = await setup();
    game.setGamePaused(true);
    expect(isGameAudioHeld()).toBe(true);
    game.setGamePaused(false);
    expect(isGameAudioHeld()).toBe(false);
  });

  it('closes the Field Kit when the game pauses', async () => {
    const { game } = await setup();
    game.gameUi.opened = true;
    game.setGamePaused(true);
    expect(game.gameUi.isOpen()).toBe(false);
  });

  it('shows the pause menu again when it is hidden while paused', async () => {
    const { game } = await setup();
    game.setGamePaused(true);
    game.gameMenu.visible = false;
    game.setGamePaused(true);
    expect(game.gameMenu.show).toHaveBeenCalledTimes(2);
  });

  it('resumes the game and hides the pause menu', async () => {
    const { game } = await setup();
    game.setGamePaused(true);
    game.input.edges.add('KeyX');
    game.setGamePaused(false);
    expect(game.gamePaused).toBe(false);
    expect(game.world.time.paused).toBe(false);
    expect(game.gameMenu.hide).toHaveBeenCalled();
    expect(game.input.edges.size).toBe(0);
  });

  it('resumes through the callback of the pause menu', async () => {
    const { game } = await setup();
    game.setGamePaused(true);
    const resume = game.gameMenu.show.mock.calls[0][0];
    resume();
    expect(game.gamePaused).toBe(false);
  });

  it('toggles the pause only while playing', async () => {
    const { game } = await setup();
    game.toggleGamePause();
    expect(game.gamePaused).toBe(true);
    game.toggleGamePause();
    expect(game.gamePaused).toBe(false);
    game.playing = false;
    game.toggleGamePause();
    expect(game.gamePaused).toBe(false);
  });

  it('pauses without the menu and shows GAME PAUSED', async () => {
    const { game } = await setup();
    game.setGamePaused(true, { menu: false });
    expect(game.gamePaused).toBe(true);
    expect(game.world.time.paused).toBe(true);
    expect(game.gameMenu.show).not.toHaveBeenCalled();
    expect(isGameAudioHeld()).toBe(true);
    expect(document.getElementById('game-paused').hidden).toBe(false);
    game.setGamePaused(true);
    expect(game.gameMenu.show).toHaveBeenCalledTimes(1);
    expect(document.getElementById('game-paused').hidden).toBe(true);
  });

  it('opens the Field Kit, stops the clock and clears the pad input', async () => {
    const { game } = await setup();
    game.openGameUi();
    expect(game.gameUi.open).toHaveBeenCalledWith('inventory');
    expect(game.world.time.paused).toBe(true);
    game.openGameUi('map');
    expect(game.gameUi.open).toHaveBeenLastCalledWith('map');
  });

  it.each([
    ['not playing', (game) => { game.playing = false; }],
    ['paused', (game) => { game.gamePaused = true; }],
    ['menu visible', (game) => { game.menu.visible = true; }],
  ])('does not open the Field Kit while %s', async (_name, change) => {
    const { game } = await setup();
    change(game);
    game.openGameUi();
    expect(game.gameUi.open).not.toHaveBeenCalled();
    expect(game.world.time.paused).toBe(false);
  });

  it('toggles the Field Kit and changes the screen when it is open', async () => {
    const { game } = await setup();
    game.toggleGameUi('map');
    expect(game.gameUi.isOpen()).toBe(true);
    game.toggleGameUi('missions');
    expect(game.gameUi.setScreen).toHaveBeenCalledWith('missions');
    expect(game.gameUi.isOpen()).toBe(true);
    game.toggleGameUi();
    expect(game.gameUi.isOpen()).toBe(false);
  });

  it('resumes the clock when the Field Kit closes', async () => {
    const { game } = await setup();
    game.openGameUi();
    game.closeGameUi();
    expect(game.world.time.paused).toBe(false);
    expect(game.mapRendering.setLocalMapOpen).toHaveBeenCalledWith(false);
    expect(game.fastTravelPrompt.hidden).toBe(true);
  });

  it('keeps the clock stopped when the Field Kit closes while paused', async () => {
    const { game } = await setup();
    game.gamePaused = true;
    game.world.time.paused = true;
    game.onGameUiClosed();
    expect(game.world.time.paused).toBe(true);
  });

  it('does nothing when closing a Field Kit that is not open', async () => {
    const { game } = await setup();
    game.closeGameUi();
    expect(game.gameUi.close).not.toHaveBeenCalled();
  });
});

describe('menus and the game lifecycle', () => {
  it('shows the menu, hides the HUD and frames the scenic camera', async () => {
    const { game } = await setup();
    game.showMenu();
    expect(game.menu.visible).toBe(true);
    expect(game.hud.hide).toHaveBeenCalled();
    expect(game.controls.hide).toHaveBeenCalled();
    expect(game.cameraRig).toMatchObject({
      displayMode: 'exterior',
      mode: 'third',
      review: 'follow',
      onFoot: false,
      chaseYaw: 0.55,
      pitch: 0.32,
      distance: 26,
    });
    expect(game.cameraRig.recenter).toHaveBeenCalledWith(game.truck);
    expect(game.snapCamera).toBe(true);
  });

  it('starts playing with the default camera', async () => {
    const { game } = await setup({ playing: false });
    game.cameraRig.chaseYaw = 2;
    game.play();
    expect(game.playing).toBe(true);
    expect(game.gamePaused).toBe(false);
    expect(game.menu.hide).toHaveBeenCalled();
    expect(game.gameMenu.hide).toHaveBeenCalled();
    expect(game.hud.show).toHaveBeenCalled();
    expect(game.controls.show).toHaveBeenCalled();
    expect(game.truck.engineAudio.resume).toHaveBeenCalled();
    expect(game.cameraRig).toMatchObject({ chaseYaw: 0, pitch: 0.38, distance: 14 });
  });

  it('keeps the camera of a loaded save', async () => {
    const { game } = await setup({ playing: false });
    game.cameraRig.chaseYaw = 2;
    game.play({ keepCamera: true });
    expect(game.cameraRig.chaseYaw).toBe(2);
  });

  it('quits to the menu after a quick save', async () => {
    const { game } = await setup();
    game.saveProgress = vi.fn(() => true);
    game.quitToMainMenu(true);
    expect(game.saveProgress).toHaveBeenCalledTimes(1);
    expect(game.playing).toBe(false);
    expect(game.gamePaused).toBe(false);
    expect(game.world.time.paused).toBe(true);
    expect(game.menu.visible).toBe(true);
    expect(game.gameMenu.hide).toHaveBeenCalled();
  });

  it('quits to the menu without a save', async () => {
    const { game } = await setup();
    game.saveProgress = vi.fn();
    game.quitToMainMenu(false);
    expect(game.saveProgress).not.toHaveBeenCalled();
    expect(game.playing).toBe(false);
  });

  it('silences the world audio when it quits', async () => {
    const { game } = await setup();
    game.quitToMainMenu(false);
    expect(audioMixer.stopOneShots).toHaveBeenCalled();
    expect(game.truck.gun.stopSound).toHaveBeenCalled();
    expect(game.truck.engineAudio.silence).toHaveBeenCalled();
  });

  it('quits through the pause menu callback', async () => {
    const { game } = await setup();
    game.quitToMainMenu = vi.fn();
    game.gameMenu.options.onQuit(true);
    expect(game.quitToMainMenu).toHaveBeenCalledWith(true);
  });

  it('starts a new game', async () => {
    const { game } = await setup({ playing: false });
    game.menu.options.onNewGame();
    expect(game.playing).toBe(true);
    expect(game.player.spawnAt).toHaveBeenCalledWith(PLAYER_SPAWN);
    expect(game.truck.fuel.fill).toHaveBeenCalled();
    expect(game.truck.engineOn).toBe(false);
    expect(game.truck.isAcquired).toBe(false);
    expect(game.truck.setGear).toHaveBeenCalledWith('P');
    expect(game.truck.setHeadlights).toHaveBeenCalledWith(false);
    expect(game.cameraRig.onFoot).toBe(true);
    expect(game.input.profile).toBe('onFoot');
    expect(game.hud.show).toHaveBeenCalled();
    expect(game.hud.setDashSize).toHaveBeenCalledWith('full');
    expect(game.truck.combatant.resetLoadout).toHaveBeenCalled();
    expect(game.player.combatant.resetLoadout).toHaveBeenCalled();
    expect(game.leaveSeq).toBeNull();
  });

  it('starts a new game in a fixed order', async () => {
    const { game } = await setup({ playing: false });
    game.menu.options.onNewGame();
    const order = calls.filter((entry) => [
      'truck.fuel.fill',
      'truck.physics.reset',
      'player.spawnAt',
      'world.refresh',
      'truck.combatant.resetLoadout',
      'hud.show',
    ].includes(entry));
    expect(order).toEqual([
      'truck.fuel.fill',
      'truck.physics.reset',
      'player.spawnAt',
      'world.refresh',
      'truck.combatant.resetLoadout',
      'hud.show',
    ]);
  });

  it('does not continue without a save', async () => {
    const { game } = await setup({ playing: false });
    game.menu.options.onContinue();
    expect(game.playing).toBe(false);
  });

  it('continues from a save and keeps the saved camera', async () => {
    const { game } = await setup();
    game.cameraRig.chaseYaw = 0.9;
    game.saveNamedProgress('Continue');
    game.playing = false;
    game.cameraRig.chaseYaw = 0;
    game.menu.options.onContinue();
    expect(game.playing).toBe(true);
    expect(game.cameraRig.chaseYaw).toBe(0.9);
  });

  it('loads a slot from the main menu', async () => {
    const { game } = await setup();
    game.saveNamedProgress('Slot');
    const id = game.state.listSaveSlots()[0].id;
    game.playing = false;
    expect(game.menu.options.onLoadSlot('missing')).toBe(false);
    expect(game.playing).toBe(false);
    expect(game.menu.options.onLoadSlot(id)).toBe(true);
    expect(game.playing).toBe(true);
  });

  it('loads a slot from the pause menu and resumes', async () => {
    const { game } = await setup();
    game.saveNamedProgress('Slot');
    const id = game.state.listSaveSlots()[0].id;
    game.setGamePaused(true);
    expect(game.gameMenu.options.onLoadSlot('missing')).toBe(false);
    expect(game.gamePaused).toBe(true);
    expect(game.gameMenu.options.onLoadSlot(id)).toBe(true);
    expect(game.gamePaused).toBe(false);
  });

  it('saves from the pause menu', async () => {
    const { game } = await setup();
    game.gameMenu.options.onQuickSave();
    expect(game.hud.flash).toHaveBeenCalledWith('Quicksaving', null, 450);
    game.gameMenu.options.onNamedSave('From menu');
    expect(game.state.listSaveSlots().map((slot) => slot.name)).toContain('From menu');
  });

  it('deletes a slot from the main menu', async () => {
    const { game } = await setup();
    game.saveNamedProgress('Gone');
    const id = game.state.listSaveSlots()[0].id;
    game.menu.options.onDeleteSlot(id);
    expect(game.state.listSaveSlots()).toHaveLength(0);
  });

  it('resets the campaign world', async () => {
    const { game } = await setup();
    game.leaveSeq = { phase: 'open', age: 0 };
    game.enterPrompt.hidden = false;
    game.resetCampaignWorld();
    expect(game.leaveSeq).toBeNull();
    expect(game.enterPrompt.hidden).toBe(true);
    expect(game.truck.combatant.resetLoadout).toHaveBeenCalled();
    expect(game.player.combatant.resetLoadout).toHaveBeenCalled();
  });
});

describe('display mode', () => {
  it('forces the exterior view on foot', async () => {
    const { game } = await setup();
    game.setDisplayMode('cockpit');
    expect(game.cameraRig.displayMode).toBe('exterior');
    expect(game.truck.setCockpitPresentation).toHaveBeenCalledWith(false);
    expect(game.renderer.setDisplayMode).toHaveBeenCalledWith('exterior');
    expect(game.hud.setDisplayMode).toHaveBeenCalledWith('exterior');
  });

  it('allows the cockpit view while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.setDisplayMode('cockpit');
    expect(game.cameraRig.displayMode).toBe('cockpit');
    expect(game.truck.setCockpitPresentation).toHaveBeenCalledWith(true);
    expect(game.snapCamera).toBe(true);
  });

  it('toggles between the two views while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.toggleDisplayMode();
    expect(game.cameraRig.displayMode).toBe('cockpit');
    game.toggleDisplayMode();
    expect(game.cameraRig.displayMode).toBe('exterior');
  });

  it('does not enter the cockpit on foot but leaves it when set', async () => {
    const { game } = await setup();
    game.toggleDisplayMode();
    expect(game.cameraRig.displayMode).toBe('exterior');
    game.cameraRig.displayMode = 'cockpit';
    game.toggleDisplayMode();
    expect(game.cameraRig.displayMode).toBe('exterior');
  });

  it('sizes the camera and the renderer to the container', async () => {
    const { game } = await setup();
    game.container.clientWidth = 800;
    game.container.clientHeight = 600;
    game.resize();
    expect(game.cameraRig.resize).toHaveBeenLastCalledWith(800, 600);
    expect(game.renderer.setView).toHaveBeenLastCalledWith({
      width: 800,
      height: 600,
      offsetX: 0,
      offsetY: 0,
      containerWidth: 800,
      containerHeight: 600,
    });
  });
});

describe('weapons', () => {
  it('cycles and reloads the weapon of the player on foot', async () => {
    const { game } = await setup();
    game.cycleActiveWeapon(1);
    game.reloadActiveWeapon();
    expect(game.player.combatant.cycleWeapon).toHaveBeenCalledWith(1);
    expect(calls).toContain('player.combatant.weapon.reload');
  });

  it('cycles and reloads the weapon of the truck while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.cycleActiveWeapon(-1);
    game.reloadActiveWeapon();
    expect(game.truck.combatant.cycleWeapon).toHaveBeenCalledWith(-1);
    expect(calls).toContain('truck.combatant.weapon.reload');
  });

  it('returns the combatant of the controlled actor', async () => {
    const { game } = await setup();
    expect(game.activeCombatant()).toBe(game.player.combatant);
    game.player.active = false;
    expect(game.activeCombatant()).toBe(game.truck.combatant);
  });
});

describe('place labels', () => {
  function placeAndFarTruck(game) {
    const place = discoverablePlaces()[0];
    game.truck.object.position.set(1e6, 0, 1e6);
    return place;
  }

  it('announces a place when the truck comes near and discovers it', async () => {
    const { game } = await setup({ onFoot: false });
    const place = placeAndFarTruck(game);
    game.truck.object.position.set(place.x, 0, place.z);
    game.updatePlaceLabels();
    expect(game.hud.flash).toHaveBeenCalledWith(place.label, expect.anything());
    expect(game.state.discoveredLocations).toContain(place.id);
  });

  it('announces a place only once until the player leaves and returns', async () => {
    const { game } = await setup({ onFoot: false });
    const place = placeAndFarTruck(game);
    game.truck.object.position.set(place.x, 0, place.z);
    game.updatePlaceLabels();
    game.updatePlaceLabels();
    const announced = () => game.hud.flash.mock.calls.filter((call) => call[0] === place.label).length;
    expect(announced()).toBe(1);
    game.truck.object.position.set(1e6, 0, 1e6);
    game.updatePlaceLabels();
    game.truck.object.position.set(place.x, 0, place.z);
    game.updatePlaceLabels();
    expect(announced()).toBe(2);
  });

  it('uses the position of the player on foot', async () => {
    const { game } = await setup();
    const place = placeAndFarTruck(game);
    game.player.at = { x: place.x, y: 0, z: place.z };
    game.player.body = { translation: () => game.player.at };
    game.updatePlaceLabels();
    expect(game.hud.flash).toHaveBeenCalledWith(place.label, expect.anything());
  });

  it('names the truck when the player on foot is close to it', async () => {
    const { game } = await setup();
    game.truck.object.position.set(1e6, 0, 1e6);
    game.truck.object.updateMatrixWorld(true);
    game.player.at = { x: 1e6, y: 0, z: 1e6 + 5 };
    game.player.body = { translation: () => game.player.at };
    game.updatePlaceLabels();
    expect(game.hud.flash).toHaveBeenCalledWith('Hellhound', expect.anything());
    expect(game.labelNear.has('vehicle-hellhound')).toBe(true);
    game.hud.flash.mockClear();
    game.updatePlaceLabels();
    expect(game.hud.flash).not.toHaveBeenCalled();
  });

  it('forgets the truck label when the player is not on foot', async () => {
    const { game } = await setup({ onFoot: false });
    game.labelNear.add('vehicle-hellhound');
    game.updatePlaceLabels();
    expect(game.labelNear.has('vehicle-hellhound')).toBe(false);
  });
});

describe('diagnostics', () => {
  it('describes the game for a failure report', async () => {
    const { game } = await setup({ onFoot: false });
    game.truck.gear = 'D';
    game.truck.fuel.amount = 42.456;
    game.world.time.seconds = 100.129;
    const context = game.failureContext();
    expect(context).toMatchObject({
      playing: true,
      paused: false,
      playerMode: 'vehicle',
      truckPosition: [10, 1, 20],
      truckGear: 'D',
      engineOn: false,
      fuelLitres: 42.46,
      speedMetresPerSecond: 0,
      gameSeconds: 100.13,
      displayMode: 'exterior',
      inputProfile: 'vehicle',
    });
    expect(Object.keys(context)).toEqual(expect.arrayContaining([
      'Game renderer',
      'Frame statistics',
      'Game settings',
      'Audio engine',
    ]));
  });

  it('reports the player on foot', async () => {
    const { game } = await setup();
    expect(game.failureContext().playerMode).toBe('foot');
  });

  it('reports a renderer error without throwing', async () => {
    const { game } = await setup();
    expect(game.rendererDetails()).toHaveProperty('error');
  });

  it('reports no details for a missing renderer', async () => {
    const { game } = await setup();
    game.renderer = { renderer: null };
    expect(game.rendererDetails()).toEqual({});
  });

  it('reports that the frame statistics are off', async () => {
    const { game } = await setup();
    game.perfStats = { enabled: false };
    expect(game.frameStatistics()).toEqual({
      note: 'Performance stats are off. Turn them on in the Debug options.',
    });
  });

  it('reports the frame statistics when they are on', async () => {
    const { game } = await setup();
    game.perfStats = {
      enabled: true,
      fps1: 60.04,
      fps5: 59.96,
      frameMs1: 16.66,
      frameMs5: 16.7,
      maxMs1: 20,
      maxMs5: 30.25,
      renderScaleAuto: true,
    };
    expect(game.frameStatistics()).toEqual({
      'FPS (1 s, 5 s)': '60, 60',
      'Frame time ms (1 s, 5 s)': '16.7, 16.7',
      'Longest frame ms (1 s, 5 s)': '20, 30.3',
      'Auto quality': true,
    });
  });

  it('reports the video settings', async () => {
    const { game } = await setup();
    expect(game.settingsDetails()).toHaveProperty('video');
  });

  it('reports the audio engine', async () => {
    const { game } = await setup();
    expect(game.audioDetails()).toEqual({ state: 'not started' });
    audioMixer.context = { state: 'running', sampleRate: 48000, baseLatency: 0.01, outputLatency: 0.02 };
    expect(game.audioDetails()).toEqual({
      state: 'running',
      'Sample rate': 48000,
      'Base latency (s)': 0.01,
      'Output latency (s)': 0.02,
    });
    audioMixer.context = null;
  });

  it('commands the truck only while driving', async () => {
    const { game } = await setup();
    const action = vi.fn();
    game.commandTruck(action);
    expect(action).not.toHaveBeenCalled();
    game.player.active = false;
    game.commandTruck(action);
    expect(action).toHaveBeenCalledTimes(1);
    game.playing = false;
    game.commandTruck(action);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('builds the drive input without the player controls while on foot', async () => {
    const { game } = await setup();
    game.input.keys.add(codeFor('moveForward'));
    const input = game.driveInput();
    expect(input.accelerate).toBe(false);
    expect(input.brake).toBe(false);
    expect(input.handbrake).toBe(true);
    expect(input.gear).toBe('P');
  });

  it('builds the drive input from the keys while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.keys.add(codeFor('moveForward'));
    game.truck.gear = 'D';
    game.truck.engineOn = true;
    const input = game.driveInput();
    expect(input.accelerate).toBe(true);
    expect(input.engine).toBe(true);
    expect(input.gear).toBe('D');
    expect(input.handbrake).toBe(false);
  });
});

describe('video quality', () => {
  it('applies the render scale, the detail tier and the frame limit', async () => {
    const { game } = await setup({ playing: false });
    game.applyVideoQuality({
      autoQuality: false,
      renderScale: 50,
      frameLimit: 30,
      shadows: 'off',
    });
    expect(game.renderer.setRenderScale).toHaveBeenLastCalledWith(0.5);
    expect(game.renderer.setShadowsEnabled).toHaveBeenLastCalledWith(false);
    expect(game.world.setDetailTier).toHaveBeenCalled();
    expect(game.renderScaleNow).toBe(0.5);
    expect(game.frameInterval).toBeCloseTo(33.333333333333336);
    expect(game.nextFrameAt).toBe(0);
  });

  it('has no frame limit when the limit is zero', async () => {
    const { game } = await setup({ playing: false });
    game.applyVideoQuality({ autoQuality: false, renderScale: 100, frameLimit: 0, shadows: 'high' });
    expect(game.frameInterval).toBe(0);
    expect(game.renderer.setShadowsEnabled).toHaveBeenLastCalledWith(true);
  });
});

describe('start and stop', () => {
  it('stops the loop and reports the error', async () => {
    const { game } = await setup();
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);
    game.frame = 7;
    game.stop();
    vi.unstubAllGlobals();
    expect(cancel).toHaveBeenCalledWith(7);
    expect(game.frame).toBe(0);
    expect(game.playing).toBe(false);
  });

  it('runs a tick body for each frame and ends the input frame', async () => {
    const { game } = await setup();
    game.lastTime = 0;
    game.input.released.add('KeyZ');
    game.tick(100);
    expect(calls).toContain('renderer.render');
    expect(game.input.released.size).toBe(0);
    expect(game.lastTime).toBe(100);
  });

  it('limits a long frame to 0.1 seconds', async () => {
    const { game } = await setup();
    game.lastTime = 0;
    game.tick(5000);
    expect(game.world.time.advance).toHaveBeenCalledWith(0.1);
  });

  it('ends the input frame when the tick fails', async () => {
    const { game } = await setup();
    game.tickBody = () => {
      throw new Error('boom');
    };
    game.input.released.add('KeyZ');
    expect(() => game.tick(16)).toThrow('boom');
    expect(game.input.released.size).toBe(0);
  });
});
