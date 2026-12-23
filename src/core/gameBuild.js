import * as THREE from 'three';
import { Renderer } from './Renderer.js';
import { PhysicsWorld, FixedStepper } from './PhysicsWorld.js';
import { Camera } from './Camera.js';
import { Input } from './Input.js';
import { World } from './World.js';
import { GameSave } from './GameSave.js';
import { fireTruckWeapon, selectTruckGear, setTruckCruise, setTruckEngine } from './gameWeapons.js';
import { FastTravel } from './FastTravel.js';
import { PadAimCursor } from './PadAimCursor.js';
import { WorldProbe } from './WorldProbe.js';
import { Prompts } from './Prompts.js';
import { LeaveSequence } from './LeaveSequence.js';
import { PlaceLabels } from './PlaceLabels.js';
import { Truck } from '../vehicle/Truck.js';
import { HUD } from '../ui/HUD.js';
import { Controls } from '../ui/Controls.js';
import { MainMenu } from '../ui/MainMenu.js';
import { GameMenu } from '../ui/GameMenu.js';
import { createGameUi } from '../ui/gameUi/GameUi.js';
import { WorldState } from '../world/WorldState.js';
import { Player } from '../player/Player.js';
import { Inventory } from '../systems/Inventory.js';
import { fillHellhoundStartingInventory } from './newGame.js';
import { truckHasBeenAcquired, workshopAccess } from './workshopAccess.js';
import { Missions } from '../systems/Missions.js';
import { MapSystem } from '../systems/map/MapSystem.js';
import { MapRenderingSystem } from '../systems/map/render/MapRenderingSystem.js';
import { mapQualityFor } from '../systems/map/render/MapConfiguration.js';
import { typingInField } from '../vehicle/CabinView.js';
import { applyGameSettings } from '../systems/GameSettings.js';
import { setGameplaySettingsApplyHandler } from '../systems/GameplaySettingsSession.js';
import { codeFor } from '../input/KeyBindingsRuntime.js';
import { loadVideoSettings, onVideoSettingsChange } from '../systems/VideoSettings.js';
import { loadDebugSettings, onDebugSettingsChange } from '../systems/DebugSettings.js';
import { setNavGridDebugVisible } from '../ai/navGridDebug.js';
import { setColliderOutlinesVisible } from '../world/colliderOutline.js';
import { setRegionBordersVisible } from '../world/regionBorders.js';
import { PerfStatsOverlay } from '../systems/PerfStats.js';
import { AutoQuality } from '../systems/AutoQuality.js';

/*
 * The constructor of Game calls these functions in this order.
 * Each function creates fields on the game object.
 * A later function can use the fields of an earlier function.
 * Do not change the order without a change to the test of the construction order.
 */

/** The renderer, the settings listeners, the scene, the physics, the saved state and the world. */
export function buildRenderingAndWorld(game, { container, RAPIER }) {
  game.container = container;
  game.playing = false;
  game.snapCamera = true;
  game.frame = 0;
  game.stepper = new FixedStepper();
  game.lastTime = 0;
  /** @type {Array<() => void>} Functions that undo listeners and other setup. */
  game._disposers = [];
  game._disposed = false;

  const video = loadVideoSettings();
  game.renderer = new Renderer(container, {
    antialias: video.antialiasing,
    renderScale: video.renderScale / 100,
    shadows: video.shadows !== 'off',
  });
  game.frameInterval = 0;
  game.nextFrameAt = 0;
  game.perfStats = new PerfStatsOverlay();
  game.autoQuality = new AutoQuality((scale) => {
    game.renderer.setRenderScale(scale);
    game.applyDetailTier(scale);
    game.perfStats?.setRenderScale(scale, game.autoQuality.enabled);
  });
  {
    game._videoHudWorldMap = video.hudWorldMap;
    const debug = loadDebugSettings();
    game.perfStats.setEnabled(debug.showPerfStats);
    setColliderOutlinesVisible(debug.showColliders);
    setNavGridDebugVisible(debug.showNavGrid);
    setRegionBordersVisible(debug.showRegionBorders);
  }
  game._unsubVideo = onVideoSettingsChange((settings) => {
    game._videoHudWorldMap = settings.hudWorldMap;
    game.hud?.setHudWorldMap?.(settings.hudWorldMap);
    game.applyVideoQuality(settings);
  });
  game._unsubDebug = onDebugSettingsChange((settings) => {
    game.perfStats?.setEnabled(settings.showPerfStats);
    setColliderOutlinesVisible(settings.showColliders);
    setNavGridDebugVisible(settings.showNavGrid);
    setRegionBordersVisible(settings.showRegionBorders);
  });
  game.scene = new THREE.Scene();
  game.physics = new PhysicsWorld(RAPIER);
  game.state = new WorldState();
  game.world = new World(game.physics, game.scene, game.state);
  game.applyVideoQuality(video);
}

/** The truck, the player and the camera rig. */
export function buildActors(game) {
  game.truck = new Truck(game.physics);
  game.player = new Player(game.physics);
  game.scene.add(game.truck.object);
  game.scene.add(game.truck.tracers);
  game.cameraRig = new Camera(game.container);
  game.cameraRig.onLook = (dx, dy, opts) => game.player.look(dx, dy, opts);
  game.cameraRig.onCabinZoom = (delta) => game.truck.cabinView?.applyWheel(delta);
  game.cameraRig.onTap = (event) => game.handleWorldTap(event);
}

/** The page elements, the pad aim cursor, the input, the HUD and the controls. */
export function buildInputAndUi(game) {
  game.centreCursor = document.querySelector('#centre-cursor');
  game.interactHint = document.querySelector('#interact-hint');
  game.padAim = new PadAimCursor({
    getCanvas: () => game.renderer?.renderer?.domElement ?? null,
    centreCursor: game.centreCursor,
    root: document.documentElement,
    getViewport: () => ({ width: window.innerWidth, height: window.innerHeight }),
    isFieldKitOpen: () => !!game.gameUi?.isOpen?.(),
    isWorldCursorHand: () => game.worldProbe.worldCursorHand,
    hideInteractHint: () => game.worldProbe.syncHint(false),
    setMoveScale: (scale) => game.player.setPadMoveScale(scale),
    resetLookSmoothing: () => {
      game.cameraRig.smoothLookX = 0;
      game.cameraRig.smoothLookY = 0;
    },
  });
  game.enterPrompt = document.querySelector('#enter-prompt');
  game.enterYes = document.querySelector('#enter-yes');
  game.enterNo = document.querySelector('#enter-no');
  game.resetPrompt = document.querySelector('#reset-range-prompt');
  game.resetYes = document.querySelector('#reset-range-yes');
  game.resetNo = document.querySelector('#reset-range-no');
  game.startPrompt = document.querySelector('#start-exercise-prompt');
  game.startYes = document.querySelector('#start-exercise-yes');
  game.startNo = document.querySelector('#start-exercise-no');
  game.workshopPrompt = document.querySelector('#workshop-prompt');
  game.workshopYes = document.querySelector('#workshop-yes');
  game.workshopNo = document.querySelector('#workshop-no');
  game.fastTravelPrompt = document.querySelector('#fast-travel-prompt');
  game.fastTravelYes = document.querySelector('#fast-travel-yes');
  game.fastTravelNo = document.querySelector('#fast-travel-no');
  game.fastTravelLabel = document.querySelector('[data-fast-travel-label]');
  /** Last on-foot pose before boarding or fast-travel to the truck. */
  /** @type {{ x: number, z: number, yaw: number } | null} */
  game.lastFootPose = null;
  game.input = new Input();
  game.input.onDeviceChanged((device) => {
    // Refresh interact prompt text when keyboard / mouse / gamepad switches.
    if (game.interactHint && !game.interactHint.hidden) {
      game.syncInteractHint(true);
    }
    if (game.hud) game.hud.inputDevice = device;
  });
  game.hud = new HUD();
  game.hud.inputDevice = game.input.activeDevice;
  game.hud.setHudWorldMap(game._videoHudWorldMap === true);
  game.hud.onDisplayMode = (mode) => game.setDisplayMode(mode);
  const commandDashboard = (action) => {
    if (game.leaveSeq || game.gamePaused || game.gameUi?.isOpen?.()) return;
    game.commandTruck(action);
  };
  game.hud.onEngineChange = (on) => commandDashboard(() => {
    setTruckEngine(game, on);
    game.hud.setEngineRunning(game.truck.engineOn);
  });
  game.hud.onLightsChange = (on) => commandDashboard(() => {
    game.truck.setHeadlights(on ?? !game.truck.headlightsOn);
    game.hud.setLightsOn(game.truck.headlightsOn);
  });
  game.hud.onGearChange = (gear) => commandDashboard(() => selectTruckGear(game, gear));
  game.hud.onTruckAction = (action, on) => commandDashboard(() => {
    if (action === 'cruise') {
      setTruckCruise(game, on);
      return;
    }
    if (action === 'hudTarget') {
      game.hud.setTargetVisible(on ?? !game.hud.targetActive);
      return;
    }
    if (action === 'fireWeapon2') {
      fireTruckWeapon(game, 'weapon-2');
      return;
    }
    game.input.pulse(codeFor(action));
  });
  // Nav HUD size/zoom is an installation preference (HUD localStorage), not a save field.
  game.controls = new Controls(game.input, {
    blocked: () => game.player.active,
  });
  setGameplaySettingsApplyHandler((settings) => {
    game.state.setGameSettings(settings);
    applyGameSettings(settings);
    game.hud.refreshUnits();
    // The starting fuel applies to a new game only. Saving options during play
    // must not change the fuel in the live tank.
  });
}

/** The main menu, the pause menu and the buttons of the prompts. */
export function buildMenus(game) {
  game.menu = new MainMenu({
    hasSave: () => game.state.hasValidSave(),
    listSaves: () => game.state.listSaveSlots(),
    saveProblem: () => game.state.saveProblem(),
    getGameSettings: () => game.state.gameSettings,
    onContinue: () => {
      if (!game.loadProgress()) return;
      game.play({ keepCamera: true });
    },
    onNewGame: () => game.beginNewGame(),
    onLoadSlot: (slotId) => {
      if (!game.loadProgress(slotId)) return false;
      game.play({ keepCamera: true });
      return true;
    },
    onDeleteSlot: (slotId) => game.state.deleteSaveSlot(slotId),
    onRunSaveText: (text) => {
      const result = game.runSaveText(text);
      if (result.ok) game.play({ keepCamera: true });
      return result;
    },
  });
  game.truck.onFuelEmpty = () => game.hud.flash('Out of fuel');
  game.gameMenu = new GameMenu({
    listSaves: () => game.state.listSaveSlots(),
    saveProblem: () => game.state.saveProblem(),
    getGameSettings: () => game.state.gameSettings,
    onQuickSave: () => game.saveProgress(),
    onNamedSave: (name) => game.saveNamedProgress(name),
    onLoadSlot: (slotId) => {
      if (!game.loadProgress(slotId)) return false;
      game.setGamePaused(false);
      return true;
    },
    onQuit: (quicksave) => game.quitToMainMenu(quicksave),
    onRunSaveText: (text) => {
      const result = game.runSaveText(text);
      if (result.ok) game.setGamePaused(false);
      return result;
    },
  });
  bindPromptClick(game, game.enterYes, () => game.beginDrive());
  bindPromptClick(game, game.enterNo, () => game.hideEnterPrompt());
  bindPromptClick(game, game.resetYes, () => game.confirmResetRange());
  bindPromptClick(game, game.resetNo, () => game.hideResetPrompt());
  bindPromptClick(game, game.startYes, () => game.confirmStartExercise());
  bindPromptClick(game, game.startNo, () => game.hideStartPrompt());
  bindPromptClick(game, game.workshopYes, () => game.prompts.confirmWorkshop());
  bindPromptClick(game, game.workshopNo, () => game.prompts.hideWorkshop());
  bindPromptClick(game, game.fastTravelYes, () => game.confirmFastTravel());
  bindPromptClick(game, game.fastTravelNo, () => game.hideFastTravelPrompt());
  game.gamePaused = false;
}

/**
 * @param {import('./Game.js').Game} game
 * @param {HTMLElement | null | undefined} button
 * @param {() => void} onClick
 */
function bindPromptClick(game, button, onClick) {
  if (!button) return;
  button.addEventListener('click', onClick);
  game._disposers.push(() => button.removeEventListener('click', onClick));
}

/** The inventory, the missions, the map systems and the list of objects hidden from the map. */
export function buildMap(game) {
  {
    const cap = game.truck.cargo?.maxCapacityKg;
    game.inventory = new Inventory({
      maxCapacityKg: Number.isFinite(cap) && cap > 0 ? cap : undefined,
      getExternalWeightKg: () => game.truck.equipment?.installedWeightKg() ?? 0,
    });
    game.truck.inventory = game.inventory;
    fillHellhoundStartingInventory(game.inventory);
  }
  game.missions = new Missions();
  game.mapSystem = new MapSystem();
  game.mapRendering = new MapRenderingSystem(game.renderer.renderer);
  // Video quality was applied before the map existed, so apply the map tier now.
  game.mapRendering.setQuality(mapQualityFor(game.renderScaleNow));
  const mapHide = [];
  if (game.world?.sky?.sky) mapHide.push(game.world.sky.sky);
  if (game.world?.weather?.dust) {
    game.world.weather.dust.userData.mapHide = true;
    mapHide.push(game.world.weather.dust);
  }
  if (game.truck?.tracers) {
    game.truck.tracers.userData.mapHide = true;
    mapHide.push(game.truck.tracers);
  }
  game.mapRendering.bind(game.scene, game.mapSystem, mapHide);
  game.refreshMapHideList = () => {
    const extra = [];
    for (const cone of game.truck?.cones || []) extra.push(cone);
    for (const spot of game.truck?.spots || []) extra.push(spot, spot?.target);
    if (game.truck?.searchlight?.cone) extra.push(game.truck.searchlight.cone);
    for (const { spot } of game.truck?.searchlight?.emitters ?? []) extra.push(spot, spot.target);
    // Unacquired vehicle stays off all map captures (HUD / Local / Global).
    if (game.truck && !game.truck.isAcquired) {
      if (game.truck.object) extra.push(game.truck.object);
      if (game.truck.model && game.truck.model !== game.truck.object) {
        extra.push(game.truck.model);
      }
    }
    game.mapRendering?.renderer?.setHiddenObjects([
      ...mapHide,
      ...extra.filter(Boolean),
    ]);
  };
  game.refreshMapHideList();
}

/** The save system, the probes, the prompts, the leave sequence, the labels, fast travel and the Field Kit. */
export function buildSystems(game) {
  game.gameSave = new GameSave({
    state: game.state,
    truck: game.truck,
    player: game.player,
    cameraRig: game.cameraRig,
    hud: game.hud,
    inventory: game.inventory,
    world: game.world,
    input: game.input,
    physics: game.physics,
    setDisplayMode: (mode) => game.setDisplayMode(mode),
    hidePrompts: () => {
      game.hideEnterPrompt();
      game.hideResetPrompt();
      game.hideStartPrompt();
      game.hideFastTravelPrompt();
      game.prompts.hideWorkshop();
    },
    clearLeaveSequence: () => {
      game.leaveSeq = null;
    },
    snapCamera: () => {
      game.snapCamera = true;
    },
    getFootPose: () => game.lastFootPose,
    setFootPose: (pose) => {
      game.lastFootPose = pose;
    },
    refreshMapHideList: () => game.refreshMapHideList?.(),
  });
  game.worldProbe = new WorldProbe({
    getCanvas: () => game.renderer?.renderer?.domElement ?? null,
    cameraRig: game.cameraRig,
    truck: game.truck,
    player: game.player,
    world: game.world,
    hud: game.hud,
    input: game.input,
    padAim: game.padAim,
    centreCursor: game.centreCursor,
    mouseReticle: document.querySelector('#mouse-reticle'),
    interactHint: game.interactHint,
    isPlaying: () => game.playing,
    isLeaving: () => !!game.leaveSeq,
    isBlocked: () => !!(game.gamePaused || game.menu?.visible || game.gameUi?.isOpen?.()),
    beginDrive: () => game.beginDrive(),
    prompts: {
      hideEnter: () => game.prompts.hideEnter(),
      hideReset: () => game.prompts.hideReset(),
      hideStart: () => game.prompts.hideStart(),
      showReset: () => game.prompts.showReset(),
      showStart: () => game.prompts.showStart(),
      hideWorkshop: () => game.prompts.hideWorkshop(),
      showWorkshop: () => game.prompts.showWorkshop(),
    },
  });
  game.bindWorldHoverCursor();

  game.prompts = new Prompts({
    elements: {
      enter: game.enterPrompt,
      reset: game.resetPrompt,
      start: game.startPrompt,
      fastTravel: game.fastTravelPrompt,
      workshop: game.workshopPrompt,
    },
    input: game.input,
    hud: game.hud,
    beginDrive: () => game.beginDrive(),
    enterWorkshop: () => {
      if (!truckHasBeenAcquired(game.truck)) return;
      game.openGameUi('workshop', { workshopEditable: true });
    },
    confirmFastTravel: () => game.confirmFastTravel(),
    cancelFastTravel: () => game.hideFastTravelPrompt(),
  });
  game.leaveSequence = new LeaveSequence({
    truck: game.truck,
    player: game.player,
    cameraRig: game.cameraRig,
    hud: game.hud,
    input: game.input,
    isPlaying: () => game.playing,
    setDisplayMode: (mode) => game.setDisplayMode(mode),
    snapCamera: () => {
      game.snapCamera = true;
    },
    hideEnterPrompt: () => game.hideEnterPrompt(),
    hideAllWorldPrompts: () => {
      game.hideEnterPrompt();
      game.hideResetPrompt();
      game.hideStartPrompt();
    },
    clearFootPose: () => {
      game.lastFootPose = null;
    },
    rememberFootPose: () => game.rememberFootPose(),
    refreshMapHideList: () => game.refreshMapHideList?.(),
  });
  game.placeLabels = new PlaceLabels({
    player: game.player,
    truck: game.truck,
    state: game.state,
    hud: game.hud,
  });
  game.fastTravel = new FastTravel({
    physics: game.physics,
    player: game.player,
    truck: game.truck,
    cameraRig: game.cameraRig,
    hud: game.hud,
    input: game.input,
    world: game.world,
    elements: { prompt: game.fastTravelPrompt, label: game.fastTravelLabel },
    isPlaying: () => game.playing,
    isLeaving: () => !!game.leaveSeq,
    clearLeaveSequence: () => {
      game.leaveSeq = null;
    },
    closeGameUi: () => game.closeGameUi(),
    setDisplayMode: (mode) => game.setDisplayMode(mode),
    snapCamera: () => {
      game.snapCamera = true;
    },
    getFootPose: () => game.lastFootPose,
    setFootPose: (pose) => {
      game.lastFootPose = pose;
    },
  });
  game.gameUi = createGameUi({
    getLiveInventory: () => game.inventory?.items || [],
    getCargoWeightKg: () => game.truck.cargoLoadKg?.() ?? game.inventory?.totalWeightKg?.() ?? 0,
    getCargoCapacityKg: () => {
      const cap = game.inventory?.maxCapacityKg;
      return Number.isFinite(cap) ? cap : null;
    },
    getActiveMission: () => game.missions?.active || null,
    getCompletedMissions: () => game.missions?.completed || [],
    getMapState: () => game.readGameUiMapState(),
    getMapSystem: () => game.mapSystem,
    getMapRendering: () => game.mapRendering,
    getCombatant: () => game.activeCombatant(),
    getModeLabel: () => (game.player.active ? 'On foot' : 'Vehicle crew'),
    onClose: () => game.onGameUiClosed(),
    onFastTravelRequest: (target) => game.offerFastTravel(target),
    isPromptBlocking: () => !!(game.fastTravelPrompt && !game.fastTravelPrompt.hidden),
    getWorkshopAccess: () => workshopAccess({
      truck: game.truck,
      player: game.player,
      fromWorkbench: !!game.gameUi?.isWorkshopFromBench?.(),
      truckInWorkbenchGarage: !!game.worldProbe?.truckInWorkbenchGarage?.(),
    }),
    getWorkshopVehicle: () => game.truck,
    getWorkshopInventory: () => game.inventory,
    getWorkshopEquipment: () => game.truck.equipment,
    getWorkshopPreviewSource: () => game.truck.model,
  });
  game.inventory.onChange = () => {
    if (game.gameUi?.isOpen?.()) game.gameUi.refresh?.();
  };
  game.hud.setMapRendering?.(game.mapRendering);
}

/** The resize observer, the window events and the first resize. */
export function bindWindowKeys(game) {
  const { container } = game;
  game.resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => game.resize())
    : null;
  game.resizeObserver?.observe(container);
  const onResize = () => game.resize();
  const onKeyDown = (event) => {
    if (!game.playing || game.menu?.visible) return;
    if (typingInField()) return;
    if (game.gameUi?.isOpen?.() && game.gameUi.handleKey(event)) return;
    if (
      event.code === codeFor('fieldKit')
      && !game.gamePaused
      && !game.gameMenu?.visible
    ) {
      event.preventDefault();
      return;
    }
    if (event.code !== codeFor('pauseMenu')) return;
    if (game.gameMenu?.visible) return;
    event.preventDefault();
    game.setGamePaused(true);
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', onKeyDown, true);
  game._disposers.push(() => {
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKeyDown, true);
  });
  game.resize();
}
