import * as THREE from 'three';
import { Renderer } from './Renderer.js';
import { PhysicsWorld, FIXED_DT, FixedStepper } from './PhysicsWorld.js';
import { warmLightPrograms, whenIdle } from './lightWarmup.js';
import { Camera } from './Camera.js';
import { Input, NEUTRAL } from './Input.js';
import { World } from './World.js';
import { loadedPowerState } from '../vehicle/loadedPowerState.js';
import { reportFatalError, setFatalErrorContext } from './FatalError.js';
import { Truck } from '../vehicle/Truck.js';
import { HELLHOUND_START_FUEL_L, ODOMETER_START_MILES } from '../systems/Fuel.js';
import { getUnitSystem, METRES_PER_MILE } from '../systems/UnitSystem.js';
import { HUD } from '../ui/HUD.js';
import { Controls } from '../ui/Controls.js';
import { MainMenu } from '../ui/MainMenu.js';
import { GameMenu } from '../ui/GameMenu.js';
import { createGameUi } from '../ui/gameUi/GameUi.js';
import { WorldState } from '../world/WorldState.js';
import { Player } from '../player/Player.js';
import { Inventory } from '../systems/Inventory.js';
import { Missions } from '../systems/Missions.js';
import { MapSystem } from '../systems/map/MapSystem.js';
import { MapRenderingSystem } from '../systems/map/render/MapRenderingSystem.js';
import { mapQualityFor } from '../systems/map/render/MapConfiguration.js';
import {
  DoorState,
  doorsAnimating,
  setDoorStates,
  updateDoors,
} from '../world/doors.js';
import { resetMovables, restoreMovables, snapshotMovables } from '../world/movable.js';
import { discoverablePlaces } from '../systems/map/MapCatalog.js';
import { resetDummyTargets, restoreDummyTargets, snapshotDummyTargets } from '../world/dummyTargets.js';
import {
  consumeRangeCommenceNotice,
  consumeRangeCompleteNotice,
  rangeScore,
  cancelRangeAudio,
  resetRangeScore,
  restoreRangeScore,
  snapshotRangeScore,
  startRangeBout,
} from '../world/fortSableRange.js';
import { pickRangeButton } from '../world/rangeSwitch.js';
import {
  hangarDoorProgress,
  pickHangarButton,
  resetHangarDoors,
  restoreHangarDoors,
  setHangarDoors,
  snapshotHangarDoors,
  updateHangarDoors,
} from '../world/hangarDoors.js';
import { PLAYER_SPAWN } from '../world/fortSable.js';
import { findClearSpawnXZ } from '../world/clearSpawn.js';
import { typingInField } from '../vehicle/CabinView.js';
import { audioMixer } from '../audio/AudioMixer.js';
import { applyGameSettings } from '../systems/GameSettings.js';
import { setGameplaySettingsApplyHandler } from '../systems/GameplaySettingsSession.js';
import {
  codeFor,
  consumeAction,
  truckControlCodes,
} from '../input/KeyBindingsRuntime.js';
import {
  loadVideoSettings,
  onVideoSettingsChange,
} from '../systems/VideoSettings.js';
import {
  loadDebugSettings,
  onDebugSettingsChange,
} from '../systems/DebugSettings.js';
import { setColliderOutlinesVisible } from '../world/colliderOutline.js';
import { PerfStatsOverlay } from '../systems/PerfStats.js';
import { AutoQuality } from '../systems/AutoQuality.js';

const SILENT_INPUT = { down: () => false, consume: () => false };
const LABEL_APPROACH = 18;
/** On-foot distance (metres) to the truck bounds within which the truck can be entered. */
const ENTER_RANGE = 5;
/** Look stick magnitude (0–1, after deadzone) below which the aim lock-on ends. */
const PAD_LOOK_RELEASE = 0.15;
const TRUCK_LABEL_RANGE = 3;
const TRUCK_LABEL_ID = 'vehicle-hellhound';
const LEAVE_BLEND = 0.85;
const LEAVE_OPEN_MIN = 0.4;
/** Pad free-cursor speed (CSS px / s at full left-stick deflection). */
const PAD_CURSOR_SPEED = 1200;

export class Game {
  constructor({ container, RAPIER }) {
    if (!container) throw new Error('Missing #game');

    this.container = container;
    this.playing = false;
    this.snapCamera = true;
    this.frame = 0;
    this.stepper = new FixedStepper();
    this.lastTime = 0;

    const video = loadVideoSettings();
    this.renderer = new Renderer(container, {
      antialias: video.antialiasing,
      renderScale: video.renderScale / 100,
      shadows: video.shadows !== 'off',
    });
    this.frameInterval = 0;
    this.nextFrameAt = 0;
    this.perfStats = new PerfStatsOverlay();
    this.autoQuality = new AutoQuality((scale) => {
      this.renderer.setRenderScale(scale);
      this.applyDetailTier(scale);
      this.perfStats?.setRenderScale(scale, this.autoQuality.enabled);
    });
    {
      this._videoHudWorldMap = video.hudWorldMap;
      const debug = loadDebugSettings();
      this.perfStats.setEnabled(debug.showPerfStats);
      setColliderOutlinesVisible(debug.showColliders);
    }
    this._unsubVideo = onVideoSettingsChange((settings) => {
      this._videoHudWorldMap = settings.hudWorldMap;
      this.hud?.setHudWorldMap?.(settings.hudWorldMap);
      this.applyVideoQuality(settings);
    });
    this._unsubDebug = onDebugSettingsChange((settings) => {
      this.perfStats?.setEnabled(settings.showPerfStats);
      setColliderOutlinesVisible(settings.showColliders);
    });
    this.scene = new THREE.Scene();
    this.physics = new PhysicsWorld(RAPIER);
    this.state = new WorldState();
    this.world = new World(this.physics, this.scene, this.state);
    this.applyVideoQuality(video);
    this.truck = new Truck(this.physics);
    this.player = new Player(this.physics);
    this.scene.add(this.truck.object);
    this.scene.add(this.truck.tracers);
    this.cameraRig = new Camera(container);
    this.cameraRig.onLook = (dx, dy, opts) => this.player.look(dx, dy, opts);
    this.cameraRig.onCabinZoom = (delta) => this.truck.cabinView?.applyWheel(delta);
    this.cameraRig.onTap = (event) => this.handleWorldTap(event);
    this.pointer = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.worldCursorHand = false;
    this.hoverCursorX = 0;
    this.hoverCursorY = 0;
    this.centreCursor = document.querySelector('#centre-cursor');
    this.interactHint = document.querySelector('#interact-hint');
    this.padAimActive = false;
    /** Pad free-cursor client position (null until first pad-aim frame). */
    this.padAimX = null;
    this.padAimY = null;
    /** Last frame: pad aim was over an interactable. */
    this.padAimOverInteract = false;
    /** Camera look is ignored after an aim lock-on until the look stick recentres. */
    this.padLookLock = false;
    this.bindWorldHoverCursor();
    this.enterPrompt = document.querySelector('#enter-prompt');
    this.enterYes = document.querySelector('#enter-yes');
    this.enterNo = document.querySelector('#enter-no');
    this.resetPrompt = document.querySelector('#reset-range-prompt');
    this.resetYes = document.querySelector('#reset-range-yes');
    this.resetNo = document.querySelector('#reset-range-no');
    this.startPrompt = document.querySelector('#start-exercise-prompt');
    this.startYes = document.querySelector('#start-exercise-yes');
    this.startNo = document.querySelector('#start-exercise-no');
    this.fastTravelPrompt = document.querySelector('#fast-travel-prompt');
    this.fastTravelYes = document.querySelector('#fast-travel-yes');
    this.fastTravelNo = document.querySelector('#fast-travel-no');
    this.fastTravelLabel = document.querySelector('[data-fast-travel-label]');
    /** @type {object | null} */
    this.fastTravelPending = null;
    /** Last on-foot pose before boarding or fast-travel to the truck. */
    /** @type {{ x: number, z: number, yaw: number } | null} */
    this.lastFootPose = null;
    this.input = new Input();
    this.input.onDeviceChanged(() => {
      // Refresh interact prompt text when keyboard / mouse / gamepad switches.
      if (this.interactHint && !this.interactHint.hidden) {
        this.syncInteractHint(true);
      }
    });
    this.hud = new HUD();
    this.hud.setHudWorldMap(this._videoHudWorldMap === true);
    this.hud.onDisplayMode = (mode) => this.setDisplayMode(mode);
    // Nav HUD size/zoom is an installation preference (HUD localStorage), not a save field.
    this.controls = new Controls(this.input, {
      engine: () => this.commandTruck(() => {
        const started = this.truck.toggleEngine();
        if (started === false && this.truck.fuel.isEmpty) this.hud.flash('Out of fuel');
      }),
      lights: () => this.commandTruck(() => this.truck.toggleHeadlights()),
      park: () => this.commandTruck(() => this.truck.setGear('P')),
      neutral: () => this.commandTruck(() => this.truck.setGear('N')),
      blocked: () => this.player.active,
    });
    setGameplaySettingsApplyHandler((settings) => {
      this.state.setGameSettings(settings);
      applyGameSettings(settings);
      this.hud.refreshUnits();
      // The starting fuel applies to a new game only. Saving options during play
      // must not change the fuel in the live tank.
    });
    this.menu = new MainMenu({
      hasSave: () => this.state.hasValidSave(),
      listSaves: () => this.state.listSaveSlots(),
      saveProblem: () => this.state.saveProblem(),
      getGameSettings: () => this.state.gameSettings,
      onContinue: () => {
        if (!this.loadProgress()) return;
        this.play({ keepCamera: true });
      },
      onNewGame: () => {
        this.state.clearActiveSlot();
        this.state.beginNewGame();
        this.mapSystem?.reset();
        this.world.time.resetCampaign();
        this.state.timeSeconds = this.world.time.seconds;
        this.state.calendarDay = 0;
        this.state.odometerMiles = ODOMETER_START_MILES;
        // A new game starts with the dashboard at full size.
        this.state.setGameSettings({ dashSize: 'full' });
        this.hud.setDashSize('full');
        applyGameSettings(this.state.gameSettings);
        // The tank has a fixed size; a new game starts with a full tank.
        this.truck.fuel.fill(HELLHOUND_START_FUEL_L);
        this.state.fuelLitres = HELLHOUND_START_FUEL_L;
        this.truck.fuel.odometerMetres = 0;
        this.truck.odometerMiles = ODOMETER_START_MILES;
        this.truck._wasLowFuel = this.truck.fuel.isLow;
        this.truck.engineOn = false;
        this.truck.isAcquired = false;
        this.refreshMapHideList?.();
        this.truck.setGear('P');
        this.truck.setHeadlights(false);
        this.truck.rpm = 0;
        this.inventory?.clear();
        this.truck.physics.reset();
        this.truck.sync(1);
        this.state.capture(this.truck, this.inventory);
        this.player.spawnAt(PLAYER_SPAWN);
        this.cameraRig.onFoot = true;
        this.cameraRig.review = 'follow';
        this.cameraRig.mode = 'third';
        this.input.setProfile('onFoot');
        this.hud.setCockpitAvailable(false);
        this.setDisplayMode('exterior');
        this.world.refresh(this.state.position);
        this.resetCampaignWorld();
        this.captureExploration();
        this.hud.refreshUnits();
        this.play();
      },
      onLoadSlot: (slotId) => {
        if (!this.loadProgress(slotId)) return false;
        this.play({ keepCamera: true });
        return true;
      },
      onDeleteSlot: (slotId) => this.state.deleteSaveSlot(slotId),
    });
    this.truck.onFuelEmpty = () => this.hud.flash('Out of fuel');
    this.gameMenu = new GameMenu({
      listSaves: () => this.state.listSaveSlots(),
      saveProblem: () => this.state.saveProblem(),
      getGameSettings: () => this.state.gameSettings,
      onQuickSave: () => this.saveProgress(),
      onNamedSave: (name) => this.saveNamedProgress(name),
      onLoadSlot: (slotId) => {
        if (!this.loadProgress(slotId)) return false;
        this.setGamePaused(false);
        return true;
      },
      onQuit: (quicksave) => this.quitToMainMenu(quicksave),
    });
    this.enterYes?.addEventListener('click', () => this.beginDrive());
    this.enterNo?.addEventListener('click', () => this.hideEnterPrompt());
    this.resetYes?.addEventListener('click', () => this.confirmResetRange());
    this.resetNo?.addEventListener('click', () => this.hideResetPrompt());
    this.startYes?.addEventListener('click', () => this.confirmStartExercise());
    this.startNo?.addEventListener('click', () => this.hideStartPrompt());
    this.fastTravelYes?.addEventListener('click', () => this.confirmFastTravel());
    this.fastTravelNo?.addEventListener('click', () => this.hideFastTravelPrompt());
    this.labelNear = new Set();
    this.labelPoint = new THREE.Vector3();
    this.leaveSeq = null;
    this.leaveFromPos = new THREE.Vector3();
    this.leaveFromLook = new THREE.Vector3();
    this.leaveToPos = new THREE.Vector3();
    this.leaveToLook = new THREE.Vector3();
    this.leaveForward = new THREE.Vector3();
    this.enterPoint = new THREE.Vector3();
    this.enterClosest = new THREE.Vector3();
    this.enterBox = new THREE.Box3();
    /** Pointer moved since the last frame (hover probe runs once per frame). */
    this.hoverPending = false;
    /** Last world probe: inputs (key) and result, reused while the inputs are unchanged. */
    this.probeKey = new Float64Array(32);
    this.probeKeyNext = new Float64Array(32);
    this.probeKeyValid = false;
    this.probeResult = null;
    /** Largest distance from the truck origin to its model bounds (metres), cached per model. */
    this.truckReach = 0;
    this.truckReachModel = null;
    this.gamePaused = false;
    {
      const cap = this.truck.cargo?.maxCapacityKg;
      this.inventory = new Inventory({
        maxCapacityKg: Number.isFinite(cap) && cap > 0 ? cap : undefined,
      });
      this.truck.inventory = this.inventory;
    }
    this.missions = new Missions();
    this.mapSystem = new MapSystem();
    this.mapRendering = new MapRenderingSystem(this.renderer.renderer);
    // Video quality was applied before the map existed, so apply the map tier now.
    this.mapRendering.setQuality(mapQualityFor(this.renderScaleNow));
    const mapHide = [];
    if (this.world?.sky) {
      this.world.sky.sky.userData.mapHide = true;
      this.world.sky.stars.userData.mapHide = true;
      this.world.sky.moon.userData.mapHide = true;
      mapHide.push(this.world.sky.sky, this.world.sky.stars, this.world.sky.moon);
    }
    if (this.world?.weather?.dust) {
      this.world.weather.dust.userData.mapHide = true;
      mapHide.push(this.world.weather.dust);
    }
    if (this.truck?.tracers) {
      this.truck.tracers.userData.mapHide = true;
      mapHide.push(this.truck.tracers);
    }
    this.mapRendering.bind(this.scene, this.mapSystem, mapHide);
    this.refreshMapHideList = () => {
      const extra = [];
      for (const cone of this.truck?.cones || []) extra.push(cone);
      for (const spot of this.truck?.spots || []) extra.push(spot, spot?.target);
      if (this.truck?.searchlight?.cone) extra.push(this.truck.searchlight.cone);
      if (this.truck?.searchlight?.spot) {
        extra.push(this.truck.searchlight.spot, this.truck.searchlight.spot.target);
      }
      // Unacquired vehicle stays off all map captures (HUD / Local / Global).
      if (this.truck && !this.truck.isAcquired) {
        if (this.truck.object) extra.push(this.truck.object);
        if (this.truck.model && this.truck.model !== this.truck.object) {
          extra.push(this.truck.model);
        }
      }
      this.mapRendering?.renderer?.setHiddenObjects([
        ...mapHide,
        ...extra.filter(Boolean),
      ]);
    };
    this.refreshMapHideList();
    this.gameUi = createGameUi({
      getLiveInventory: () => this.inventory?.items || [],
      getCargoWeightKg: () => this.inventory?.totalWeightKg?.() ?? 0,
      getCargoCapacityKg: () => {
        const cap = this.inventory?.maxCapacityKg;
        return Number.isFinite(cap) ? cap : null;
      },
      getActiveMission: () => this.missions?.active || null,
      getCompletedMissions: () => this.missions?.completed || [],
      getMapState: () => this.readGameUiMapState(),
      getMapSystem: () => this.mapSystem,
      getMapRendering: () => this.mapRendering,
      getCombatant: () => this.activeCombatant(),
      getModeLabel: () => (this.player.active ? 'On foot' : 'Vehicle crew'),
      onClose: () => this.onGameUiClosed(),
      onFastTravelRequest: (target) => this.offerFastTravel(target),
      isPromptBlocking: () => !!(this.fastTravelPrompt && !this.fastTravelPrompt.hidden),
    });
    this.inventory.onChange = () => {
      if (this.gameUi?.isOpen?.()) this.gameUi.refresh?.();
    };
    this.hud.setMapRendering?.(this.mapRendering);

    this.resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => this.resize())
      : null;
    this.resizeObserver?.observe(container);
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', (event) => {
      if (!this.playing || this.menu?.visible) return;
      if (typingInField()) return;
      if (this.gameUi?.isOpen?.() && this.gameUi.handleKey(event)) return;
      if (
        event.code === codeFor('fieldKit')
        && !this.gamePaused
        && !this.gameMenu?.visible
      ) {
        event.preventDefault();
        return;
      }
      if (event.code !== codeFor('pauseMenu')) return;
      if (this.gameMenu?.visible) return;
      event.preventDefault();
      this.setGamePaused(true);
    }, true);
    this.resize();
  }

  /** Soft-close field kit without toggling pause. */
  onGameUiClosed() {
    this.hideFastTravelPrompt();
    this.mapRendering?.setLocalMapOpen(false);
    if (this.playing && !this.gamePaused) {
      this.world.time.paused = false;
      this.input.gamepad.disarmTriggers();
      this.input.edges.clear();
      this.input.clearPadCombatActions();
    }
  }

  /**
   * Global map: offer Fast Travel to a settlement or to the truck / player mark.
   * @param {{
   *   kind: 'settlement' | 'truck' | 'player',
   *   id: string,
   *   label: string,
   *   travelPlayer?: { x: number, z: number, yaw?: number },
   *   travelTruck?: { x: number, z: number, yaw?: number },
   * }} target
   */
  offerFastTravel(target) {
    if (!this.playing || !target || this.leaveSeq) return;
    if (!this.fastTravelPrompt) return;
    if (target.kind === 'truck' && !this.truck.isAcquired) return;
    this.fastTravelPending = target;
    if (this.fastTravelLabel) {
      const name = String(target.label || 'Destination').trim() || 'Destination';
      this.fastTravelLabel.textContent = `Fast Travel — ${name}`;
    }
    this.fastTravelPrompt.hidden = false;
  }

  hideFastTravelPrompt() {
    if (this.fastTravelPrompt) this.fastTravelPrompt.hidden = true;
    this.fastTravelPending = null;
  }

  confirmFastTravel() {
    const pending = this.fastTravelPending;
    this.hideFastTravelPrompt();
    if (!pending || !this.playing) return;
    this.closeGameUi();
    this.executeFastTravel(pending);
  }

  /**
   * @param {{
   *   kind: 'settlement' | 'truck' | 'player',
   *   label?: string,
   *   travelPlayer?: { x: number, z: number, yaw?: number },
   *   travelTruck?: { x: number, z: number, yaw?: number },
   * }} target
   */
  executeFastTravel(target) {
    const inTruck = !this.player.active;
    if (target.kind === 'settlement') {
      if (inTruck) {
        const pose = target.travelTruck;
        if (!pose || !Number.isFinite(pose.x) || !Number.isFinite(pose.z)) return;
        this.teleportTruck(pose.x, pose.z, pose.yaw);
      } else {
        const pose = target.travelPlayer;
        if (!pose || !Number.isFinite(pose.x) || !Number.isFinite(pose.z)) return;
        const yaw = Number.isFinite(pose.yaw) ? pose.yaw : this.player.yaw;
        const clear = findClearSpawnXZ(this.physics, {
          x: pose.x,
          z: pose.z,
          yaw,
          kind: 'player',
          excludeBody: this.player.body,
        });
        this.player.spawnAt({
          x: clear.x,
          z: clear.z,
          yaw,
        });
      }
      this.afterFastTravel();
      this.hud.flash(`Arrived: ${target.label || 'Destination'}`);
      return;
    }

    if (target.kind === 'truck') {
      if (!this.truck.isAcquired) return;
      if (inTruck) {
        const p = this.truck.object.position;
        this.teleportTruck(p.x, p.z, headingOfObject(this.truck.object));
      } else {
        this.rememberFootPose();
        this.player.spawn(this.truck);
      }
      this.afterFastTravel();
      this.hud.flash('Arrived: vehicle');
      return;
    }

    if (target.kind === 'player') {
      const booked = this.lastFootPose;
      if (
        booked
        && Number.isFinite(booked.x)
        && Number.isFinite(booked.z)
      ) {
        this.putPlayerOnFoot(booked);
        this.lastFootPose = null;
      } else if (inTruck && this.player.body) {
        const at = this.player.body.translation();
        this.putPlayerOnFoot({
          x: at.x,
          z: at.z,
          yaw: this.player.yaw,
        });
      } else if (this.player.body) {
        const at = this.player.body.translation();
        this.player.spawnAt({
          x: at.x,
          z: at.z,
          yaw: this.player.yaw,
        });
      }
      this.afterFastTravel();
      this.hud.flash('Arrived: player');
    }
  }

  /** Store the live on-foot pose before boarding or truck fast travel. */
  rememberFootPose() {
    if (!this.player?.active || !this.player.body) return;
    const at = this.player.body.translation();
    if (!Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
    this.lastFootPose = {
      x: at.x,
      z: at.z,
      yaw: this.player.yaw,
    };
  }

  /**
   * Place the player on foot at a world pose and leave vehicle control.
   * @param {{ x: number, z: number, yaw?: number }} pose
   */
  putPlayerOnFoot(pose) {
    this.leaveSeq = null;
    const yaw = Number.isFinite(pose.yaw) ? pose.yaw : this.player.yaw;
    const clear = findClearSpawnXZ(this.physics, {
      x: pose.x,
      z: pose.z,
      yaw,
      kind: 'player',
      excludeBody: this.player.body,
    });
    this.player.spawnAt({
      x: clear.x,
      z: clear.z,
      yaw,
    });
    this.hud.setCockpitAvailable(false);
    this.setDisplayMode('exterior');
    this.cameraRig.mode = 'third';
    this.cameraRig.review = 'follow';
    this.cameraRig.onFoot = true;
    this.cameraRig.chaseYaw = 0;
    this.snapCamera = true;
    this.input.setProfile('onFoot');
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {number} [yaw]
   */
  teleportTruck(x, z, yaw = 0) {
    const clear = findClearSpawnXZ(this.physics, {
      x,
      z,
      yaw,
      kind: 'truck',
      excludeBody: this.truck.physics?.body,
    });
    this.truck.physics.placeOnGround(clear.x, clear.z, yaw);
    // Settle suspension in this frame so the next render is already at rest.
    const park = { ...NEUTRAL, gear: 'P', handbrake: true, engine: false };
    for (let i = 0; i < 48; i += 1) {
      this.truck.physics.step(FIXED_DT, park);
    }
    this.truck.physics.halt();
    // Pin to the post-settle ride height (kills any leftover bounce).
    this.truck.physics.placeOnGround(clear.x, clear.z, yaw);
    this.truck.physics.halt();
    this.truck.sync(1);
  }

  afterFastTravel() {
    this.snapCamera = true;
    const at = this.player.active && this.player.body
      ? this.player.body.translation()
      : this.truck.object.position;
    this.world.refresh(at);
    this.captureExploration?.();
    this.updateExploration?.();
  }

  openGameUi(screenId) {
    if (!this.playing || this.gamePaused || this.menu?.visible) return;
    this.world.time.paused = true;
    this.input.clearGamepadHolds();
    this.input.clearAxes();
    this.input.gamepad.disarmTriggers();
    this.input.clearPadCombatActions();
    this.gameUi?.open(screenId || 'inventory');
  }

  closeGameUi() {
    if (!this.gameUi?.isOpen?.()) return;
    this.gameUi.close();
  }

  toggleGameUi(screenId) {
    if (!this.playing || this.menu?.visible) return;
    if (this.gamePaused) return;
    if (this.gameUi?.isOpen?.()) {
      if (screenId) this.gameUi.setScreen(screenId);
      else this.closeGameUi();
      return;
    }
    this.openGameUi(screenId);
  }

  readGameUiMapState() {
    const at = this.player.active && this.player.body
      ? this.player.body.translation()
      : this.truck.object.position;
    const heading = this.player.active
      ? this.player.yaw
      : (() => {
        const q = this.truck.object.quaternion;
        const fx = 2 * (q.w * q.y + q.z * q.x);
        const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
        return Math.atan2(fx, fz);
      })();
    const mission = this.missions?.active;
    const missionMarkers = mission?.mapX != null && mission?.mapZ != null
      ? [{
        id: `mission:${mission.id}`,
        label: mission.title || 'Objective',
        description: mission.description || '',
        category: 'mission',
        x: mission.mapX,
        z: mission.mapZ,
        discovered: true,
      }]
      : [];
    return {
      focusX: at.x,
      focusZ: at.z,
      heading,
      districtId: this.state.districtId || null,
      truckX: this.truck.object.position.x,
      truckZ: this.truck.object.position.z,
      showTruck: this.player.active,
      truckAcquired: !!this.truck.isAcquired,
      vehicleName: this.truck.name || 'Vehicle',
      playerName: this.player.name || 'Soldier',
      discoveredLocations: this.state.discoveredLocations || [],
      discoveredDistricts: this.state.discoveredDistricts || [],
      missionMarkers,
    };
  }

  /** Sync map observer pose from the live player / truck. */
  updateExploration() {
    if (!this.mapSystem || !this.playing) return;
    const at = this.player.active && this.player.body
      ? this.player.body.translation()
      : this.truck.object.position;
    this.mapSystem.update(at.x, at.z, this.player.active ? 'walk' : 'drive');
  }

  captureExploration() {
    if (!this.mapSystem) return;
    this.state.exploration = this.mapSystem.serialize();
  }

  restoreExploration() {
    if (!this.mapSystem) return;
    if (this.state.exploration) this.mapSystem.deserialize(this.state.exploration);
    else this.mapSystem.reset();
    this.updateExploration();
  }

  setGamePaused(on) {
    const next = !!on;
    if (next) this.closeGameUi();
    if (next === this.gamePaused) {
      if (next && this.gameMenu && !this.gameMenu.visible) {
        this.gameMenu.show(() => this.setGamePaused(false));
      }
      return;
    }
    this.gamePaused = next;
    if (this.gamePaused) {
      this.world.time.paused = true;
      this.input.clearGamepadHolds();
      this.input.clearAxes();
      this.input.gamepad.disarmTriggers();
      this.gameMenu?.show(() => this.setGamePaused(false));
    } else {
      this.gameMenu?.hide();
      if (this.playing) {
        this.world.time.paused = false;
        this.input.gamepad.disarmTriggers();
        this.input.edges.clear();
      }
    }
  }

  toggleGamePause() {
    if (!this.playing) return;
    this.setGamePaused(!this.gamePaused);
  }

  /**
   * Restore world and actor state that lives outside WorldState (New Game).
   * Desert chunks are rebuilt by world.refresh; Fort Sable props persist and need an explicit reset.
   */
  resetCampaignWorld() {
    this.leaveSeq = null;
    this.hideEnterPrompt();
    this.hideResetPrompt();
    this.hideStartPrompt();
    this.hideFastTravelPrompt();
    resetMovables(this.physics.world);
    resetDummyTargets();
    resetRangeScore();
    resetHangarDoors();
    if (this.truck.model) setDoorStates(this.truck.model, DoorState.LockedClosed, false);
    this.truck.combatant?.resetLoadout();
    this.player.combatant?.resetLoadout();
    this.missions?.reset();
  }

  /**
   * @param {boolean} quicksave
   */
  quitToMainMenu(quicksave) {
    if (quicksave) this.saveProgress();
    this.gamePaused = false;
    this.closeGameUi();
    this.gameMenu?.hide();
    this.playing = false;
    this.world.time.paused = true;
    this.silenceWorldAudio();
    this.input.clearGamepadHolds();
    this.input.clearAxes();
    this.input.edges.clear();
    this.showMenu();
  }

  /** Stop one-shots, queued range voices, gun fire, and engine loops. */
  silenceWorldAudio() {
    cancelRangeAudio();
    audioMixer.stopOneShots();
    this.truck.gun?.stopSound();
    this.truck.engineAudio?.silence();
  }

  activeCombatant() {
    return this.player.active ? this.player.combatant : this.truck.combatant;
  }

  cycleActiveWeapon(delta) {
    const combatant = this.activeCombatant();
    if (!combatant) return;
    combatant.cycleWeapon(delta);
  }

  reloadActiveWeapon() {
    const weapon = this.activeCombatant()?.selectedWeapon;
    if (!weapon) return;
    weapon.reload();
  }

  /** On-foot fire gate: ammo + empty sound; no separate ammo logic. */
  firePlayerWeapon() {
    const weapon = this.player.combatant.selectedWeapon;
    if (!weapon) return;
    if (!weapon.canFire()) {
      this.truck.gun?.playEmptyClick(weapon.emptyAmmoSound);
      return;
    }
    weapon.tryConsume(1);
    this.input.vibrate(28, 0.25, 0.12);
  }

  async ready(report = async () => {}) {
    await this.truck.load(report);
    this.refreshMapHideList?.();
    await this.world.loadProps(report);
    this.mapRendering?.renderer?.invalidate?.();
    await report('Warming vehicle physics…');
    for (let i = 0; i < 140; i += 1) {
      this.truck.physics.step(FIXED_DT, NEUTRAL);
    }
    this.truck.physics.halt();
    this.truck.sync(1);
  }

  /**
   * Compile the shaders for the whole scene while the loading screen is still visible.
   * Without this, the first frame after the loading screen compiles them and the page stops.
   */
  async compileShaders() {
    try {
      await this.renderer.renderer.compileAsync(this.scene, this.cameraRig.camera);
    } catch (error) {
      console.warn('Shader pre-compile failed; the first frame will compile them.', error);
    }
  }

  /**
   * Compile the shaders for every combination of truck lights and for the map pass.
   * Call this once after the menu is visible. It runs in the background, one step for
   * each idle period, so the first use of a light does not stall a frame.
   */
  async warmLighting() {
    if (this.lightingWarm) return;
    this.lightingWarm = true;
    const gl = this.renderer.renderer;
    const camera = this.cameraRig.camera;
    const truck = this.truck;
    try {
      await warmLightPrograms({
        groups: [
          [...(truck.spots || []), ...(truck.rearPoints || [])],
          truck.searchlight?.spot ? [truck.searchlight.spot] : [],
          truck.cabinLight ? [truck.cabinLight] : [],
        ],
        compile: () => gl.compileAsync(this.scene, camera),
        idle: whenIdle,
      });
      await this.mapRendering?.renderer?.compileAsync?.(this.scene);
    } catch (error) {
      console.warn('Lighting shader warm-up failed; the first use compiles them.', error);
    }
  }

  showMenu() {
    this.gamePaused = false;
    this.closeGameUi();
    this.gameMenu?.hide();
    this.applyMenuCamera();
    this.input.clearGamepadHolds();
    this.input.clearAxes();
    this.input.clearPadCombatActions();
    this.input.edges.clear();
    this.input.gamepad.disarmTriggers();
    this.menu.show();
    this.hud.hide();
    this.controls.hide();
  }

  /** Scenic framing over Fort Sable while the main menu is open. */
  applyMenuCamera() {
    this.cameraRig.displayMode = 'exterior';
    this.cameraRig.mode = 'third';
    this.cameraRig.review = 'follow';
    this.cameraRig.onFoot = false;
    this.cameraRig.chaseYaw = 0.55;
    this.cameraRig.pitch = 0.32;
    this.cameraRig.distance = 26;
    this.cameraRig.recenter(this.truck);
    this.cameraRig.chaseYaw = 0.55;
    this.cameraRig.pitch = 0.32;
    this.cameraRig.distance = 26;
    this.snapCamera = true;
  }

  /**
   * @param {{ keepCamera?: boolean }} [options] `keepCamera` keeps the camera of a loaded save.
   */
  play(options = {}) {
    this.playing = true;
    this.gamePaused = false;
    this.gameMenu?.hide();
    this.menu.hide();
    this.world.time.paused = false;
    if (!options.keepCamera) {
      this.cameraRig.chaseYaw = 0;
      this.cameraRig.pitch = 0.38;
      this.cameraRig.distance = 14;
    }
    this.snapCamera = true;
    this.hud.show();
    this.hud.setDisplayMode(this.cameraRig.displayMode);
    this.hud.setCockpitAvailable(!this.player.active);
    this.controls.show();
    this.input.edges.clear();
    this.truck.engineAudio.resume();
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    // Cabin: max 1440 tall, same aspect as the window, centred with black borders.
    const view = this.cameraRig.displayMode === 'cockpit'
      ? Camera.fitCabinViewport(width, height)
      : {
        width,
        height,
        offsetX: 0,
        offsetY: 0,
        containerWidth: width,
        containerHeight: height,
      };
    this.cameraRig.resize(view.width, view.height);
    this.renderer.setView(view);
  }

  setDisplayMode(mode) {
    let next = mode === 'cockpit' ? 'cockpit' : 'exterior';
    // Interior only while driving — on foot forces exterior.
    if (next === 'cockpit' && (this.player.active || this.leaveSeq)) {
      next = 'exterior';
    }
    this.cameraRig.setDisplayMode(next);
    this.truck.setCockpitPresentation(next === 'cockpit');
    if (next === 'cockpit') this.truck.cabinView?.activate(this.cameraRig);
    else this.truck.cabinView?.deactivate(this.cameraRig);
    this.renderer.setDisplayMode(next);
    this.hud.setDisplayMode(next);
    this.resize();
    this.snapCamera = true;
  }

  toggleDisplayMode() {
    if (this.player.active || this.leaveSeq) {
      if (this.cameraRig.displayMode === 'cockpit') this.setDisplayMode('exterior');
      return;
    }
    const next = this.cameraRig.displayMode === 'cockpit' ? 'exterior' : 'cockpit';
    this.setDisplayMode(next);
  }

  /**
   * Set the detail tier from the effective render scale: map capture size and rate,
   * and the distance at which small model parts are hidden.
   * @param {number} scale  Effective render scale, 0-1.
   */
  applyDetailTier(scale) {
    this.renderScaleNow = scale;
    const tier = mapQualityFor(scale);
    this.mapRendering?.setQuality(tier);
    this.world?.setDetailTier(tier);
  }

  /**
   * Apply render scale, shadow quality, and the frame rate limit.
   * Antialiasing is fixed when the renderer is created, so it is not applied here.
   * @param {import('../systems/VideoSettings.js').VideoSettingsData} settings
   */
  applyVideoQuality(settings) {
    // Render Scale is the ceiling. Auto Quality may lower it while playing.
    const scale = this.autoQuality.configure({
      enabled: settings.autoQuality,
      ceiling: settings.renderScale / 100,
      frameLimit: settings.frameLimit,
    });
    this.renderer?.setRenderScale(scale);
    this.applyDetailTier(scale);
    this.perfStats?.setRenderScale(scale, this.autoQuality.enabled);
    this.renderer?.setShadowsEnabled(settings.shadows !== 'off');
    this.world?.sky?.setShadowQuality(settings.shadows);
    this.frameInterval = settings.frameLimit > 0 ? 1000 / settings.frameLimit : 0;
    this.nextFrameAt = 0;
  }

  /** State of the game for the fatal error report. */
  failureContext() {
    const truck = this.truck;
    const body = truck?.physics?.body;
    const at = body?.translation();
    const round = (value) => Math.round(value * 100) / 100;
    return {
      playing: this.playing,
      paused: this.gamePaused,
      playerMode: this.player?.active ? 'foot' : 'vehicle',
      truckPosition: at ? [round(at.x), round(at.y), round(at.z)] : 'unknown',
      truckGear: truck?.gear,
      engineOn: truck?.engineOn,
      fuelLitres: truck?.fuel ? round(truck.fuel.amount) : 'unknown',
      speedMetresPerSecond: truck?.physics ? round(truck.physics.speed) : 'unknown',
      gameSeconds: this.world?.time ? round(this.world.time.seconds) : 'unknown',
      displayMode: this.cameraRig?.displayMode,
      inputProfile: this.input?.profile,
      'Game renderer': this.rendererDetails(),
      'Frame statistics': this.frameStatistics(),
      'Game settings': this.settingsDetails(),
      'Audio engine': this.audioDetails(),
    };
  }

  /** Details of the live Three.js renderer, for the failure report. */
  rendererDetails() {
    try {
      const gl = this.renderer?.renderer;
      if (!gl) return {};
      const size = gl.getSize(new THREE.Vector2());
      const info = gl.info;
      return {
        'Context lost': gl.getContext().isContextLost(),
        'WebGL 2': gl.capabilities.isWebGL2,
        'Shader precision': gl.capabilities.precision,
        'Max anisotropy': gl.capabilities.getMaxAnisotropy(),
        'Canvas size': `${size.x}x${size.y}`,
        'Pixel ratio': gl.getPixelRatio(),
        'Render scale': this.renderer.renderScale,
        'Shadow maps': gl.shadowMap.enabled,
        'Geometries in memory': info.memory.geometries,
        'Textures in memory': info.memory.textures,
        'Shader programs': info.programs?.length ?? 'unknown',
        'Draw calls (last frame)': info.render.calls,
        'Triangles (last frame)': info.render.triangles,
        'Scene objects': this.scene ? countObjects(this.scene) : 'unknown',
      };
    } catch (error) {
      return { error: String(error) };
    }
  }

  /** Frame times from the performance overlay. It records them only when it is switched on. */
  frameStatistics() {
    const stats = this.perfStats;
    if (!stats?.enabled) return { note: 'Performance stats are off. Turn them on in the Debug options.' };
    const fixed = (value) => Math.round(value * 10) / 10;
    return {
      'FPS (1 s, 5 s)': `${fixed(stats.fps1)}, ${fixed(stats.fps5)}`,
      'Frame time ms (1 s, 5 s)': `${fixed(stats.frameMs1)}, ${fixed(stats.frameMs5)}`,
      'Longest frame ms (1 s, 5 s)': `${fixed(stats.maxMs1)}, ${fixed(stats.maxMs5)}`,
      'Auto quality': stats.renderScaleAuto,
    };
  }

  /** The video options, as they matter for a graphics failure. */
  settingsDetails() {
    try {
      return { video: loadVideoSettings() };
    } catch (error) {
      return { error: String(error) };
    }
  }

  audioDetails() {
    const context = audioMixer.context;
    if (!context) return { state: 'not started' };
    return {
      state: context.state,
      'Sample rate': context.sampleRate,
      'Base latency (s)': context.baseLatency,
      'Output latency (s)': context.outputLatency,
    };
  }

  start() {
    setFatalErrorContext(() => this.failureContext());
    if (this.frame) return;
    this.lastTime = performance.now();
    const loop = (now) => {
      this.frame = requestAnimationFrame(loop);
      if (this.frameInterval > 0) {
        // Skip display refreshes until the next target time (1 ms tolerance).
        if (now + 1 < this.nextFrameAt) return;
        const next = this.nextFrameAt + this.frameInterval;
        this.nextFrameAt = next <= now ? now + this.frameInterval : next;
      }
      try {
        this.tick(now);
      } catch (error) {
        this.stop(error);
      }
    };
    this.frame = requestAnimationFrame(loop);
  }

  tick(now) {
    let frameDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (this.playing && !this.gamePaused) this.autoQuality.sample(frameDt);
    if (!Number.isFinite(frameDt) || frameDt < 0) frameDt = 0;
    if (frameDt > 0.1) frameDt = 0.1;

    this.input.beginFrame();
    try {
      this.tickBody(frameDt);
    } finally {
      this.input.endFrame();
      this.perfStats?.endFrame(frameDt, this.renderer?.renderer);
    }
  }

  /**
   * @param {number} frameDt
   */
  tickBody(frameDt) {
    const leaving = !!this.leaveSeq;
    const onFoot = this.playing && this.player.active && !leaving;
    const driving = this.playing && !this.player.active && !leaving;
    const profile = onFoot ? 'onFoot' : 'vehicle';
    this.input.promptModal = !!(
      this.playing
      && (
        (this.enterPrompt && !this.enterPrompt.hidden)
        || (this.resetPrompt && !this.resetPrompt.hidden)
        || (this.startPrompt && !this.startPrompt.hidden)
        || (this.fastTravelPrompt && !this.fastTravelPrompt.hidden)
      )
    );
    if (this.menu?.visible && !this.playing) {
      // Landing menu: UI pad only — no gameplay stick mapping.
      this.menu.pollGamepad(this.input, frameDt);
      this.input.clearPadCombatActions();
      this.syncWorldCursor(0);
      this.cameraRig.addLookStick(0, 0, frameDt);
      this.renderer.render(this.scene, this.cameraRig.camera);
      return;
    }

    // Gameplay pad poll (also feeds pause / Field Kit edges while overlays are closed).
    if (this.playing) {
      this.input.pollGamepad(profile, frameDt);
    }

    if (this.playing && (this.input.consumePadAction('pause') || consumeAction(this.input, 'togglePause'))) {
      this.toggleGamePause();
    }

    if (
      this.playing
      && !this.gamePaused
      && !this.menu?.visible
      && (consumeAction(this.input, 'fieldKit') || this.input.consumePadAction('map'))
    ) {
      this.toggleGameUi();
    }

    if (this.gamePaused) {
      // Pause menu owns the pad; drop gameplay axes so walk/drive cannot bleed through.
      this.input.clearAxes();
      this.input.clearGamepadHolds();
      this.syncWorldCursor(0);
      this.input.consumePadAction('fire');
      this.input.consumePadAction('reload');
      this.input.consumePadAction('prevWeapon');
      this.input.consumePadAction('nextWeapon');
      this.input.consumePadAction('map');
      this.input.consumePadAction('interact');
      this.gameMenu?.pollGamepad(this.input, frameDt);
      this.cameraRig.addLookStick(0, 0, frameDt);
      this.renderer.render(this.scene, this.cameraRig.camera);
      return;
    }

    if (this.gameUi?.isOpen?.()) {
      // Field Kit / map: UI pad only. Clear gameplay sticks before UI reads the pad.
      this.input.clearAxes();
      this.input.clearGamepadHolds();
      this.syncWorldCursor(0);
      this.input.consumePadAction('fire');
      this.input.consumePadAction('reload');
      this.input.consumePadAction('prevWeapon');
      this.input.consumePadAction('nextWeapon');
      this.input.consumePadAction('interact');
      this.input.consumePadAction('pause');
      const traveling = this.fastTravelPrompt && !this.fastTravelPrompt.hidden;
      if (traveling) {
        if (
          consumeAction(this.input, 'confirmPrompt')
          || this.input.consumePadAction('confirm')
        ) this.confirmFastTravel();
        if (
          consumeAction(this.input, 'cancelPrompt')
          || this.input.consumePadAction('cancel')
        ) this.hideFastTravelPrompt();
      }
      this.updateExploration();
      this.mapRendering?.setLocalMapOpen(!!this.gameUi?.isLocalMapOpen?.());
      this.gameUi.pollGamepad(this.input, frameDt);
      this.gameUi.refresh();
      this.cameraRig.addLookStick(0, 0, frameDt);
      this.renderer.render(this.scene, this.cameraRig.camera);
      return;
    }

    if (this.playing) {
      // Look lock-on (see lockPadAim): ignore the look stick until it is back in the centre.
      if (this.padLookLock && this.input.lookMag < PAD_LOOK_RELEASE) {
        this.padLookLock = false;
      }
      const locked = this.padLookLock;
      this.cameraRig.addLookStick(locked ? 0 : this.input.lookX, locked ? 0 : this.input.lookY, frameDt);
    }

    this.syncWorldCursor(frameDt);

    const offering = onFoot && this.enterPrompt && !this.enterPrompt.hidden;
    const resetting = this.resetPrompt && !this.resetPrompt.hidden;
    const starting = this.startPrompt && !this.startPrompt.hidden;
    let recenter = false;
    if (starting) {
      if (
        consumeAction(this.input, 'confirmPrompt')
        || this.input.consumePadAction('confirm')
      ) this.confirmStartExercise();
      if (
        consumeAction(this.input, 'cancelPrompt')
        || this.input.consumePadAction('cancel')
      ) this.hideStartPrompt();
    } else if (resetting) {
      if (
        consumeAction(this.input, 'confirmPrompt')
        || this.input.consumePadAction('confirm')
      ) this.confirmResetRange();
      if (
        consumeAction(this.input, 'cancelPrompt')
        || this.input.consumePadAction('cancel')
      ) this.hideResetPrompt();
    } else if (offering) {
      if (
        consumeAction(this.input, 'confirmPrompt')
        || this.input.consumePadAction('confirm')
      ) this.beginDrive();
      if (
        consumeAction(this.input, 'cancelPrompt')
        || this.input.consumePadAction('cancel')
      ) this.hideEnterPrompt();
    }
    if (leaving) {
      for (const code of truckControlCodes()) this.input.consume(code);
      consumeAction(this.input, 'handbrakeJump');
      consumeAction(this.input, 'togglePace');
      consumeAction(this.input, 'resetVehicle');
      consumeAction(this.input, 'cameraReset');
      consumeAction(this.input, 'displayMode');
    } else if (onFoot) {
      if (consumeAction(this.input, 'handbrakeJump')) this.player.jump(this.input);
      if (consumeAction(this.input, 'togglePace')) this.player.togglePace();
      if (consumeAction(this.input, 'cameraReset')) this.player.levelLook();
      if (this.input.consumePadAction('fire')) this.firePlayerWeapon();
      if (this.input.consumePadAction('reload')) this.reloadActiveWeapon();
      if (this.input.consumePadAction('prevWeapon')) this.cycleActiveWeapon(-1);
      if (this.input.consumePadAction('nextWeapon')) this.cycleActiveWeapon(1);
      if (
        this.padAimActive
        && !offering
        && !resetting
        && !starting
        && this.input.consumePadAction('interact')
      ) {
        const aim = this.padAimNdc();
        this.activateWorldAt(aim.x, aim.y, { flashFar: true });
      }
      for (const code of truckControlCodes()) this.input.consume(code);
    } else if (driving) {
      if (consumeAction(this.input, 'park')) this.truck.setGear('P');
      if (consumeAction(this.input, 'neutral')) this.truck.setGear('N');
      if (consumeAction(this.input, 'headlights')) this.truck.toggleHeadlights();
      if (consumeAction(this.input, 'engine')) {
        const started = this.truck.toggleEngine();
        if (started === false && this.truck.fuel.isEmpty) this.hud.flash('Out of fuel');
      }
      if (consumeAction(this.input, 'rightVehicle')) this.truck.physics.right();
      if (consumeAction(this.input, 'exitVehicle')) {
        if (this.truck.tryLeave()) this.beginPlayerExit();
        else this.hud.flash("Can't leave truck. Select Park.");
      }
      if (consumeAction(this.input, 'cruise')) this.truck.physics.toggleCruise();
      if (consumeAction(this.input, 'resetVehicle')) {
        this.truck.physics.reset();
        this.state.districtId = 'fort-sable';
        recenter = true;
      }
      if (consumeAction(this.input, 'cameraReset')) {
        if (this.cameraRig.displayMode === 'cockpit') {
          this.truck.cabinView?.resetZoom();
        } else {
          this.cameraRig.review = 'follow';
          recenter = true;
        }
      }
      if (consumeAction(this.input, 'cycleReview')) {
        this.cameraRig.cycleReview();
        this.snapCamera = true;
      }
      if (consumeAction(this.input, 'displayMode')) {
        this.toggleDisplayMode();
      }
      if (this.cameraRig.displayMode === 'cockpit') {
        this.truck.cabinView?.handleKeys(this.input, this.cameraRig.camera);
      }
      if (consumeAction(this.input, 'fireWeapon')) {
        this.truck.fire();
        this.input.vibrate(35, 0.4, 0.2);
      }
      this.input.consumePadAction('fire');
      if (this.input.consumePadAction('reload')) this.reloadActiveWeapon();
      if (this.input.consumePadAction('prevWeapon')) this.cycleActiveWeapon(-1);
      if (this.input.consumePadAction('nextWeapon')) this.cycleActiveWeapon(1);
      if (consumeAction(this.input, 'hudTarget')) this.hud.toggleTarget();
    }
    if (!driving && this.hud.targetActive) this.hud.setTargetVisible(false);
    if (consumeAction(this.input, 'quickSave') && this.playing) this.saveProgress();
    if (this.playing && !typingInField()) {
      if (consumeAction(this.input, 'navSize')) this.hud.cycleNavSize();
      if (consumeAction(this.input, 'mute')) {
        const muted = audioMixer.toggleMute().muted;
        this.hud.flash(muted ? 'Sound muted' : 'Sound on');
      }
      if (consumeAction(this.input, 'navZoomIn')) this.hud.adjustNavZoom(1);
      if (consumeAction(this.input, 'navZoomOut')) this.hud.adjustNavZoom(-1);
    }
    if (consumeAction(this.input, 'timeBack') && this.playing) this.world.time.addHours(-1);
    if (consumeAction(this.input, 'timeForward') && this.playing) this.world.time.addHours(1);
    if (this.playing) {
      this.world.time.advance(frameDt);
      this.missions?.update?.(this.truck);
    }

    let alpha = 1;
    if (this.playing) {
      const steps = this.stepper.advance(frameDt);
      const input = this.driveInput();
      // Stick/keys forward or reverse engage D or R; release does not return to Neutral.
      if (!this.player.active) {
        if (input.accelerate) this.truck.setGear('D');
        else if (input.reverse) this.truck.setGear('R');
        input.gear = this.truck.gear;
        input.handbrake = this.truck.gear === 'P';
      }
      // Fixed step size. A long frame runs at most MAX_CATCH_UP_STEPS steps, then drops the rest.
      for (let step = 0; step < steps; step += 1) {
        if (this.player.active && !this.leaveSeq) this.player.step(FIXED_DT, this.input);
        this.truck.physics.step(FIXED_DT, input);
      }
      alpha = this.stepper.alpha;
    } else {
      this.stepper.reset();
    }

    this.truck.sync(alpha);
    if (this.playing) {
      const drive = this.driveInput();
      this.truck.updateFuelAndRpm(frameDt, drive);
      this.truck.updateEngine(drive);
      this.truck.updateGun(frameDt, this.player.active ? SILENT_INPUT : this.input);
    }
    if (recenter) {
      this.cameraRig.recenter(this.truck);
      this.snapCamera = true;
    }
    {
      const exploreAt = this.player.active && this.player.body
        ? this.player.body.translation()
        : this.truck.object.position;
      this.world.update(frameDt, exploreAt, this.cameraRig.camera);
      if (this.playing) this.mapSystem?.update(exploreAt.x, exploreAt.z, this.player.active ? 'walk' : 'drive');
    }
    if (this.playing && consumeRangeCommenceNotice()) {
      this.hud.flash('Commencement');
    }
    if (this.playing && consumeRangeCompleteNotice()) {
      this.hud.flash('Exercise Complete');
    }
    if (this.leaveSeq) {
      this.updateLeaveSeq(frameDt);
    } else if (this.player.active && this.cameraRig.review === 'follow') {
      this.cameraRig.followPlayer(this.player, frameDt, this.snapCamera);
    } else {
      this.cameraRig.follow(this.truck, frameDt, this.snapCamera);
    }
    this.snapCamera = false;
    if (this.playing) this.updatePlaceLabels();
    const hudVisible = !this.controls?.chromeHidden;
    if (hudVisible) {
      const clock = this.world.time.format();
      const dateLabel = this.world.time.formatDate();
      const at = this.player.active && this.player.body
        ? this.player.body.translation()
        : this.truck.object.position;
      const impact = this.hud.targetActive && driving
        ? this.truck.gun?.aimPoint(this.truck.physics?.body)
        : null;
      const combatant = this.player.active ? this.player.combatant : this.truck.combatant;
      const mapHeading = this.player.active
        ? this.player.yaw
        : (() => {
          const q = this.truck.object.quaternion;
          const fx = 2 * (q.w * q.y + q.z * q.x);
          const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
          return Math.atan2(fx, fz);
        })();
      const wantWorldMap = this.hud.wantsHudWorldMap();
      if (wantWorldMap) {
        this.mapRendering?.syncHudViewport({
          focusX: at.x,
          focusZ: at.z,
          heading: mapHeading,
          zoom: this.hud.terrainMap?.zoom ?? 1,
        });
        this.mapRendering?.tick(frameDt, { hud: true, local: false });
      }
      this.hud.setDashVisible(!this.player.active && !this.leaveSeq);
      this.hud.update(
        this.truck,
        this.world.districtName,
        this.world.time.paused ? `${clock} paused` : clock,
        this.cameraRig.camera,
        at,
        impact,
        combatant,
        { heading: mapHeading, showTruck: this.player.active },
        dateLabel,
      );
    } else if (this.mapRendering?.localOpen) {
      // Local Map only runs in the Field Kit branch; clear a stale flag if HUD chrome is off.
      this.mapRendering.setLocalMapOpen(false);
    }
    this.controls.update(this.truck, this.player);
    if (this.truck.model) updateDoors(this.truck.model, frameDt);
    updateHangarDoors(frameDt);
    this.renderer.render(this.scene, this.cameraRig.camera);
  }

  beginPlayerExit() {
    this.hideEnterPrompt();
    this.lastFootPose = null;
    this.player.spawn(this.truck);
    this.hud.setCockpitAvailable(false);
    this.setDisplayMode('exterior');
    this.cameraRig.mode = 'third';
    this.cameraRig.review = 'follow';
    this.cameraRig.onFoot = false;
    // Peek the left exit side so the opening hatches stay in frame.
    this.cameraRig.recenter(this.truck);
    this.cameraRig.chaseYaw = -0.7;
    this.snapCamera = true;
    this.input.setProfile('onFoot');
    this.leaveSeq = { phase: 'open', age: 0 };
  }

  updateLeaveSeq(dt) {
    const seq = this.leaveSeq;
    if (!seq) return;
    seq.age += dt;

    if (seq.phase === 'open') {
      this.cameraRig.follow(this.truck, dt, seq.age < 0.05);
      const ready = seq.age >= LEAVE_OPEN_MIN && !doorsAnimating(this.truck.model);
      if (!ready) return;
      this.leaveFromPos.copy(this.cameraRig.camera.position);
      this.leaveFromLook.copy(this.cameraRig.look);
      seq.phase = 'blend';
      seq.age = 0;
      return;
    }

    if (seq.phase === 'blend') {
      this.player.eye(this.leaveToPos);
      const planar = Math.cos(this.player.pitch);
      this.leaveForward.set(
        Math.sin(this.player.yaw) * planar,
        Math.sin(this.player.pitch),
        Math.cos(this.player.yaw) * planar,
      );
      this.leaveToLook.copy(this.leaveToPos).addScaledVector(this.leaveForward, 12);
      const t = Math.min(1, seq.age / LEAVE_BLEND);
      const s = t * t * (3 - 2 * t);
      this.cameraRig.camera.position.lerpVectors(this.leaveFromPos, this.leaveToPos, s);
      this.cameraRig.look.lerpVectors(this.leaveFromLook, this.leaveToLook, s);
      this.cameraRig.aim();
      if (t < 1) return;
      this.cameraRig.camera.position.copy(this.leaveToPos);
      this.cameraRig.look.copy(this.leaveToLook);
      this.cameraRig.aim();
      this.cameraRig.placed = true;
      this.cameraRig.onFoot = true;
      this.cameraRig.review = 'follow';
      this.cameraRig.chaseYaw = 0;
      this.leaveSeq = null;
    }
  }

  beginDrive() {
    if (!this.playing || !this.player.active || this.leaveSeq) return;
    this.hideEnterPrompt();
    this.hideResetPrompt();
    this.hideStartPrompt();
    this.rememberFootPose();
    this.player.standDown();
    this.cameraRig.onFoot = false;
    this.cameraRig.review = 'follow';
    this.cameraRig.resetFov();
    this.hud.setDisplayMode(this.cameraRig.displayMode);
    this.hud.setCockpitAvailable(true);
    this.snapCamera = true;
    this.input.setProfile('vehicle');
    const firstAcquire = !this.truck.isAcquired;
    this.truck.board();
    if (firstAcquire) {
      this.refreshMapHideList?.();
      const name = this.truck.name || 'Vehicle';
      this.hud.flash(`${name} has been acquired`);
    }
  }

  hideEnterPrompt() {
    if (this.enterPrompt) this.enterPrompt.hidden = true;
  }

  hideResetPrompt() {
    if (this.resetPrompt) this.resetPrompt.hidden = true;
  }

  hideStartPrompt() {
    if (this.startPrompt) this.startPrompt.hidden = true;
  }

  confirmResetRange() {
    this.hideResetPrompt();
    resetDummyTargets();
    resetRangeScore();
    this.hud.flash('RANGE RESET');
  }

  confirmStartExercise() {
    this.hideStartPrompt();
    startRangeBout();
    this.hud.flash('Exercise Started');
  }

  bindWorldHoverCursor() {
    const canvas = this.renderer?.renderer?.domElement;
    if (!canvas) return;
    this.onWorldPointerMove = (event) => this.updateWorldHoverCursor(event);
    this.onWorldPointerLeave = () => {
      this.hoverPending = false;
      if (!this.padAimActive) this.setWorldCursor(false, null);
    };
    canvas.addEventListener('pointermove', this.onWorldPointerMove);
    canvas.addEventListener('pointerleave', this.onWorldPointerLeave);
  }

  /**
   * @param {boolean} hand
   * @param {{ clientX?: number, clientY?: number } | null} [pointer]
   */
  setWorldCursor(hand, pointer = null) {
    const next = !!hand;
    // Only the world pad-aim pip owns #centre-cursor hand state.
    // Field Kit drives the same node separately; do not clear is-hand every frame.
    if (this.centreCursor && this.padAimActive) {
      this.centreCursor.classList.toggle('is-hand', next);
    }
    this.syncInteractHint(next, pointer);
    if (next === this.worldCursorHand) return;
    this.worldCursorHand = next;
    if (this.padAimActive) return;
    const canvas = this.renderer?.renderer?.domElement;
    if (!canvas) return;
    canvas.style.cursor = next ? 'var(--cursor-hand)' : 'var(--cursor-rad)';
  }

  /**
   * Show Interact hint beside the active cursor.
   * @param {boolean} visible
   * @param {{ clientX?: number, clientY?: number } | null} [pointer]
   */
  syncInteractHint(visible, pointer = null) {
    const hint = this.interactHint;
    if (!hint) return;
    if (!visible) {
      hint.hidden = true;
      hint.setAttribute('aria-hidden', 'true');
      return;
    }
    const pad = this.input.activeDevice === 'gamepad';
    hint.textContent = pad ? 'Interact · □' : 'Interact · Click';
    hint.hidden = false;
    hint.setAttribute('aria-hidden', 'false');
    const x = Number.isFinite(pointer?.clientX)
      ? pointer.clientX
      : (pad && Number.isFinite(this.padAimX) ? this.padAimX : this.hoverCursorX);
    const y = Number.isFinite(pointer?.clientY)
      ? pointer.clientY
      : (pad && Number.isFinite(this.padAimY) ? this.padAimY : this.hoverCursorY);
    hint.style.left = `${x}px`;
    hint.style.top = `${y}px`;
  }

  /**
   * Canvas client rect used for pad free-cursor bounds.
   * @returns {DOMRect | null}
   */
  padAimBounds() {
    const canvas = this.renderer?.renderer?.domElement;
    if (!canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
    return bounds;
  }

  /**
   * Keep the pad free-cursor inside the game canvas.
   */
  clampPadAimToCanvas() {
    const bounds = this.padAimBounds();
    if (!bounds) return;
    this.padAimX = Math.min(bounds.right - 1, Math.max(bounds.left, this.padAimX));
    this.padAimY = Math.min(bounds.bottom - 1, Math.max(bounds.top, this.padAimY));
  }

  /**
   * Place or reset the pad free-cursor at canvas centre.
   */
  resetPadAimToCentre() {
    const bounds = this.padAimBounds();
    if (!bounds) {
      this.padAimX = window.innerWidth * 0.5;
      this.padAimY = window.innerHeight * 0.5;
      return;
    }
    this.padAimX = bounds.left + bounds.width * 0.5;
    this.padAimY = bounds.top + bounds.height * 0.5;
  }

  /**
   * Apply pad free-cursor client position to the aim pip and CSS vars.
   */
  applyPadAimDom() {
    if (!Number.isFinite(this.padAimX) || !Number.isFinite(this.padAimY)) return;
    const left = `${this.padAimX}px`;
    const top = `${this.padAimY}px`;
    document.documentElement.style.setProperty('--pad-aim-left', left);
    document.documentElement.style.setProperty('--pad-aim-top', top);
    if (this.centreCursor) {
      this.centreCursor.style.left = left;
      this.centreCursor.style.top = top;
    }
  }

  /**
   * NDC under the pad free-cursor (same ray as a mouse at that point).
   * @returns {{ x: number, y: number }}
   */
  padAimNdc() {
    const bounds = this.padAimBounds();
    if (!bounds || !Number.isFinite(this.padAimX) || !Number.isFinite(this.padAimY)) {
      return { x: 0, y: 0 };
    }
    return {
      x: ((this.padAimX - bounds.left) / bounds.width) * 2 - 1,
      y: -((this.padAimY - bounds.top) / bounds.height) * 2 + 1,
    };
  }

  /**
   * On-foot pad interact aim: fixed screen centre (gameplay).
   * Left stick is walk only — Field Kit / map keep their own free cursor.
   * @param {number} [_dt=0]
   */
  /**
   * Lock-on: the aim point reached an interactable. Stop walking, and stop the camera
   * turning, until the sticks return to the centre.
   */
  lockPadAim() {
    this.player.lockPadInteractMove();
    this.padLookLock = true;
    this.cameraRig.smoothLookX = 0;
    this.cameraRig.smoothLookY = 0;
  }

  syncPadAimCursor(_dt = 0) {
    const want = !!(
      this.playing
      && this.player.active
      && !this.leaveSeq
      && !this.gamePaused
      && !this.menu?.visible
      && !this.gameUi?.isOpen?.()
      && this.input.activeDevice === 'gamepad'
    );
    if (want !== this.padAimActive) {
      this.padAimActive = want;
      document.documentElement.classList.toggle('is-pad-aim', want);
      // When Field Kit is open it owns #centre-cursor; do not hide it here.
      if (this.centreCursor && !this.gameUi?.isOpen?.()) {
        this.centreCursor.hidden = !want;
        this.centreCursor.setAttribute('aria-hidden', want ? 'false' : 'true');
      }
      const canvas = this.renderer?.renderer?.domElement;
      if (canvas) {
        if (want) canvas.style.cursor = 'none';
        else canvas.style.cursor = this.worldCursorHand ? 'var(--cursor-hand)' : 'var(--cursor-rad)';
      }
      if (want) {
        this.resetPadAimToCentre();
        this.applyPadAimDom();
      } else {
        this.syncInteractHint(false);
        this.padAimOverInteract = false;
        this.player.clearPadInteractLock();
        this.padLookLock = false;
      }
    }
    if (!want) {
      if (
        !this.playing
        || this.leaveSeq
        || this.gamePaused
        || this.menu?.visible
        || this.gameUi?.isOpen?.()
      ) {
        this.setWorldCursor(false);
      }
      return;
    }

    // Gameplay: keep the pip centred. Do not steer it with the move stick.
    this.resetPadAimToCentre();
    this.applyPadAimDom();

    const aim = this.padAimNdc();
    const over = this.isWorldClickTargetAt(aim.x, aim.y);
    // Enter only: stop walk/turn until the stick recentres (lock-on).
    if (over && !this.padAimOverInteract) this.lockPadAim();
    if (!over) this.player.clearPadInteractLock();
    this.padAimOverInteract = over;
    this.setWorldCursor(over, { clientX: this.padAimX, clientY: this.padAimY });
  }

  /**
   * @param {PointerEvent} event
   */
  pointerToNdc(event) {
    const canvas = this.renderer.renderer.domElement;
    const bounds = canvas.getBoundingClientRect();
    if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      y: -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    };
  }

  /**
   * True when the ray hits the truck and nothing in the fort blockout is closer
   * (so hangar doors / walls cannot “click through” to the vehicle).
   * Raycaster must already be set from the camera.
   */
  /**
   * Skip light / searchlight beam volumes — they extend past solid geometry.
   * @param {THREE.Object3D} object
   */
  isTruckClickMesh(object) {
    if (!object) return false;
    const name = String(object.name || '');
    if (name.endsWith('_BEAM') || name === 'SPOT_BEAM') return false;
    if (object.isLight) return false;
    return true;
  }

  isTruckRayUnobstructed() {
    if (!this.truck?.object) return false;
    const truckHits = this.raycaster
      .intersectObject(this.truck.object, true)
      .filter((hit) => this.isTruckClickMesh(hit.object));
    if (!truckHits.length) return false;
    const truckDist = truckHits[0].distance;
    const blockout = this.world?.blockout;
    let worldHits = [];
    let blocked = false;
    if (blockout) {
      worldHits = this.raycaster.intersectObject(blockout, true);
      if (worldHits.length && worldHits[0].distance < truckDist - 0.02) {
        blocked = true;
      }
    }
    if (blocked) return false;
    return true;
  }

  /**
   * @param {number} ndcX
   * @param {number} ndcY
   * @param {{ fresh?: boolean }} [opts] `fresh` ignores the cached result (used for clicks).
   * @returns {'start' | 'reset' | 'hangar-open' | 'hangar-close' | 'truck' | null}
   */
  probeWorldAt(ndcX, ndcY, opts = {}) {
    if (!this.playing || this.leaveSeq || this.gamePaused || this.menu?.visible || this.gameUi?.isOpen?.()) {
      this.probeKeyValid = false;
      return null;
    }
    // Same aim, camera, player, truck, and doors as the last probe: same answer.
    const unchanged = this.storeProbeKey(ndcX, ndcY);
    if (unchanged && this.probeKeyValid && !opts.fresh) return this.probeResult;
    this.probeResult = this.computeWorldProbe(ndcX, ndcY);
    this.probeKeyValid = true;
    return this.probeResult;
  }

  /**
   * Record every input of the world probe. The key and its result are cached together.
   * @param {number} ndcX
   * @param {number} ndcY
   * @returns {boolean} True when the inputs match the previous probe.
   */
  storeProbeKey(ndcX, ndcY) {
    const key = this.probeKeyNext;
    const camera = this.cameraRig.camera;
    const truck = this.truck.object;
    const body = this.player.body;
    const at = body ? body.translation() : null;
    let i = 0;
    key[i++] = ndcX;
    key[i++] = ndcY;
    key[i++] = camera.position.x;
    key[i++] = camera.position.y;
    key[i++] = camera.position.z;
    key[i++] = camera.quaternion.x;
    key[i++] = camera.quaternion.y;
    key[i++] = camera.quaternion.z;
    key[i++] = camera.quaternion.w;
    key[i++] = camera.fov;
    key[i++] = camera.aspect;
    key[i++] = camera.zoom;
    key[i++] = at ? at.x : 0;
    key[i++] = at ? at.y : 0;
    key[i++] = at ? at.z : 0;
    key[i++] = truck.position.x;
    key[i++] = truck.position.y;
    key[i++] = truck.position.z;
    key[i++] = truck.quaternion.x;
    key[i++] = truck.quaternion.y;
    key[i++] = truck.quaternion.z;
    key[i++] = truck.quaternion.w;
    key[i++] = this.player.active ? 1 : 0;
    key[i++] = this.truck.model ? 1 : 0;
    key[i++] = rangeScore.running ? 1 : 0;
    key[i++] = hangarDoorProgress();
    let same = true;
    for (let k = 0; k < i; k += 1) {
      if (key[k] !== this.probeKey[k]) {
        same = false;
        break;
      }
    }
    if (!same) {
      this.probeKey.set(key);
    }
    return same;
  }

  /**
   * Largest distance from the truck origin to any corner of its model bounds.
   * Measured once per truck model; the truck only rotates about its origin.
   * @returns {number}
   */
  truckProbeReach() {
    const model = this.truck.model;
    if (this.truckReachModel !== model) {
      this.truckReachModel = model;
      this.enterBox.setFromObject(model);
      const { min, max } = this.enterBox;
      const origin = this.truck.object.position;
      let reach = 0;
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) {
            this.enterClosest.set(x, y, z);
            reach = Math.max(reach, this.enterClosest.distanceTo(origin));
          }
        }
      }
      this.truckReach = reach;
    }
    return this.truckReach;
  }

  /**
   * @param {number} ndcX
   * @param {number} ndcY
   * @returns {'start' | 'reset' | 'hangar-open' | 'hangar-close' | 'truck' | null}
   */
  computeWorldProbe(ndcX, ndcY) {
    this.pointer.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointer, this.cameraRig.camera);

    // Hangar switch: on foot only.
    if (this.player.active) {
      const hangar = pickHangarButton(this.raycaster, this.world.blockout);
      if (hangar === 'open') return 'hangar-open';
      if (hangar === 'close') return 'hangar-close';
    }

    const button = pickRangeButton(this.raycaster, this.world.blockout);
    if (button === 'start') return 'start';
    if (button === 'reset' && !rangeScore.running) return 'reset';

    if (!this.player.active || !this.truck.model || !this.player.body) return null;
    const at = this.player.body.translation();
    this.enterPoint.set(at.x, at.y, at.z);
    // Cheap distance tests first; ray casts against the truck and blockout come last.
    const reach = this.truckProbeReach() + ENTER_RANGE + 2;
    if (this.enterPoint.distanceTo(this.truck.object.position) > reach) return null;
    this.enterBox.setFromObject(this.truck.model);
    this.enterBox.clampPoint(this.enterPoint, this.enterClosest);
    if (this.enterPoint.distanceTo(this.enterClosest) > ENTER_RANGE) return null;
    if (!this.isTruckRayUnobstructed()) return null;
    return 'truck';
  }

  /**
   * @param {number} ndcX
   * @param {number} ndcY
   */
  isWorldClickTargetAt(ndcX, ndcY) {
    return this.probeWorldAt(ndcX, ndcY) !== null;
  }

  /**
   * @param {PointerEvent} event
   */
  isWorldClickTarget(event) {
    if (this.cameraRig?.dragging) return false;
    const ndc = this.pointerToNdc(event);
    if (!ndc) return false;
    return this.isWorldClickTargetAt(ndc.x, ndc.y);
  }

  /**
   * @param {PointerEvent} event
   */
  updateWorldHoverCursor(event) {
    this.hoverCursorX = event.clientX;
    this.hoverCursorY = event.clientY;
    if (this.padAimActive) return;
    // Pointer events can arrive many times per frame; probe once, in the frame loop.
    this.hoverPending = true;
  }

  /**
   * Run the pending mouse hover probe (at most once per frame).
   */
  flushWorldHover() {
    if (!this.hoverPending) return;
    this.hoverPending = false;
    if (this.padAimActive) return;
    const pointer = { clientX: this.hoverCursorX, clientY: this.hoverCursorY };
    const hand = this.isWorldClickTarget(pointer);
    this.setWorldCursor(hand, pointer);
  }

  /**
   * World cursor state for the frame: mouse hover and pad aim.
   * @param {number} [dt=0]
   */
  syncWorldCursor(dt = 0) {
    this.flushWorldHover();
    this.syncPadAimCursor(dt);
  }

  /**
   * Activate the world target under NDC (mouse click or pad centre aim).
   * @param {number} ndcX
   * @param {number} ndcY
   * @param {{ flashFar?: boolean }} [opts]
   */
  activateWorldAt(ndcX, ndcY, opts = {}) {
    if (!this.playing || this.leaveSeq) return;
    const target = this.probeWorldAt(ndcX, ndcY, { fresh: true });
    if (target === 'hangar-open') {
      this.hideEnterPrompt();
      this.hideResetPrompt();
      this.hideStartPrompt();
      if (setHangarDoors('open')) this.hud.flash('Hangar doors opening');
      return;
    }
    if (target === 'hangar-close') {
      this.hideEnterPrompt();
      this.hideResetPrompt();
      this.hideStartPrompt();
      if (setHangarDoors('closed')) this.hud.flash('Hangar doors closing');
      return;
    }
    if (target === 'start') {
      this.hideEnterPrompt();
      this.hideResetPrompt();
      if (this.startPrompt) this.startPrompt.hidden = false;
      return;
    }
    if (target === 'reset') {
      this.hideEnterPrompt();
      this.hideStartPrompt();
      if (this.resetPrompt) this.resetPrompt.hidden = false;
      return;
    }
    if (target === 'truck') {
      this.hideResetPrompt();
      this.hideStartPrompt();
      if (this.enterPrompt) this.enterPrompt.hidden = false;
      return;
    }
    if (opts.flashFar && this.player.active && this.truck.model && this.player.body) {
      this.pointer.set(ndcX, ndcY);
      this.raycaster.setFromCamera(this.pointer, this.cameraRig.camera);
      // Only when the truck is the first thing along the ray (not behind doors).
      const unobstructed = this.isTruckRayUnobstructed();
      if (unobstructed) {
        if (this.enterPrompt) this.enterPrompt.hidden = true;
        this.hud.flash('Too Far Away!');
      }
    }
  }

  handleWorldTap(event) {
    if (this.padAimActive) return;
    const ndc = this.pointerToNdc(event);
    if (!ndc) return;
    this.activateWorldAt(ndc.x, ndc.y, { flashFar: true });
  }

  updatePlaceLabels() {
    let x;
    let z;
    if (this.player.active && this.player.body) {
      const at = this.player.body.translation();
      x = at.x;
      z = at.z;
    } else {
      x = this.truck.object.position.x;
      z = this.truck.object.position.z;
    }
    for (const place of discoverablePlaces()) {
      const hx = Number.isFinite(place.hx) ? place.hx : 0;
      const hz = Number.isFinite(place.hz) ? place.hz : 0;
      const dx = Math.max(Math.abs(x - place.x) - hx, 0);
      const dz = Math.max(Math.abs(z - place.z) - hz, 0);
      const near = Math.hypot(dx, dz) < LABEL_APPROACH;
      if (near && !this.labelNear.has(place.id)) {
        this.labelNear.add(place.id);
        this.state.discoverLocation(place.id);
        this.labelPoint.set(place.x, place.y ?? 0, place.z);
        this.hud.flash(place.label, this.labelPoint);
      } else if (!near) {
        this.labelNear.delete(place.id);
      }
    }

    // On foot only: name the Hellhound within 3 m of the hull.
    if (this.player.active && this.player.body && this.truck.model) {
      const at = this.player.body.translation();
      this.enterPoint.set(at.x, at.y, at.z);
      this.enterBox.setFromObject(this.truck.model);
      this.enterBox.clampPoint(this.enterPoint, this.enterClosest);
      const nearTruck = this.enterPoint.distanceTo(this.enterClosest) < TRUCK_LABEL_RANGE;
      if (nearTruck && !this.labelNear.has(TRUCK_LABEL_ID)) {
        this.labelNear.add(TRUCK_LABEL_ID);
        this.enterBox.getCenter(this.labelPoint);
        this.hud.flash(this.truck.label || this.truck.name || 'Vehicle', this.labelPoint);
      } else if (!nearTruck) {
        this.labelNear.delete(TRUCK_LABEL_ID);
      }
    } else {
      this.labelNear.delete(TRUCK_LABEL_ID);
    }
  }

  commandTruck(action) {
    if (!this.playing || this.player.active) return;
    action();
  }

  driveInput() {
    const input = this.input.read();
    input.engine = this.truck.engineOn;
    input.gear = this.truck.gear;
    input.handbrake = this.truck.gear === 'P';
    input.loadSpeedFactor = this.truck.loadSpeedFactor();
    input.loadAccelFactor = this.truck.loadAccelFactor();
    input.loadBrakeFactor = this.truck.loadBrakeFactor();
    input.loadFuelMultiplier = this.truck.loadFuelMultiplier();
    if (!this.player.active) return input;
    input.accelerate = false;
    input.brake = false;
    input.reverse = false;
    input.left = false;
    input.right = false;
    input.throttle = 0;
    input.brakeAxis = 0;
    // Unmanned: keep Park brake if left in P; otherwise free-roll / coast.
    input.handbrake = this.truck.gear === 'P';
    return input;
  }

  captureGameSettings() {
    this.state.setGameSettings({
      unitSystem: getUnitSystem(),
      dashSize: this.hud.dashSize,
    });
  }

  /** Record the controlled actor, the on-foot pose and the camera in the world state. */
  captureActor() {
    const onFoot = this.player.active && !!this.player.body;
    /** @type {{ x: number, y: number | null, z: number, yaw: number, pitch: number } | null} */
    let pose = null;
    if (onFoot) {
      const at = this.player.body.translation();
      pose = {
        x: at.x,
        y: at.y,
        z: at.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
      };
    } else if (this.lastFootPose) {
      pose = {
        x: this.lastFootPose.x,
        y: null,
        z: this.lastFootPose.z,
        yaw: this.lastFootPose.yaw,
        pitch: 0,
      };
    }
    const rig = this.cameraRig;
    this.state.captureActor({
      mode: onFoot ? 'foot' : 'vehicle',
      pose,
      camera: {
        displayMode: rig.displayMode,
        review: rig.review,
        chaseYaw: rig.chaseYaw,
        pitch: rig.pitch,
        distance: rig.distance,
        fov: rig.camera.fov,
      },
    });
  }

  /**
   * Apply the actor, pose and camera of the loaded state.
   * The truck pose and the world chunks must be ready before this call.
   */
  restoreActor() {
    const state = this.state;
    const rig = this.cameraRig;
    const camera = state.camera;
    const pose = state.playerPose;
    this.leaveSeq = null;
    this.lastFootPose = null;
    this.hideEnterPrompt();
    this.hideResetPrompt();
    this.hideStartPrompt();
    this.hideFastTravelPrompt();

    if (state.playerMode === 'foot') {
      // The player left the truck: its hatches stay open until the next boarding.
      if (this.truck.model) {
        setDoorStates(
          this.truck.model,
          this.truck.isAcquired ? DoorState.Open : DoorState.LockedClosed,
          false,
        );
      }
      if (pose) {
        this.player.spawnAt({
          x: pose.x,
          y: pose.y ?? undefined,
          z: pose.z,
          yaw: pose.yaw,
        });
        this.player.pitch = pose.pitch;
      } else {
        this.player.spawn(this.truck);
      }
      this.hud.setCockpitAvailable(false);
      this.setDisplayMode('exterior');
      rig.onFoot = true;
      this.input.setProfile('onFoot');
    } else {
      this.player.standDown();
      if (this.truck.model) setDoorStates(this.truck.model, DoorState.LockedClosed, false);
      if (pose) this.lastFootPose = { x: pose.x, z: pose.z, yaw: pose.yaw };
      rig.onFoot = false;
      this.hud.setCockpitAvailable(true);
      this.setDisplayMode(camera?.displayMode ?? 'exterior');
      this.input.setProfile('vehicle');
    }

    if (camera) {
      if (rig.displayMode !== 'cockpit') {
        rig.review = camera.review;
        rig.chaseYaw = camera.chaseYaw;
        rig.pitch = camera.pitch;
        rig.distance = camera.distance;
      }
      if (state.playerMode === 'foot' && camera.fov !== null) {
        rig.camera.fov = camera.fov;
        rig.camera.updateProjectionMatrix();
      }
    }
    rig.placed = false;
    this.snapCamera = true;
  }

  /** Record the moving parts of the world: doors, targets, moved objects, ammo, truck motion. */
  captureDynamics() {
    this.state.captureDynamics({
      hangarDoors: snapshotHangarDoors(),
      dummies: snapshotDummyTargets(),
      range: snapshotRangeScore(),
      movables: snapshotMovables(this.physics.world),
      loadouts: {
        truck: this.truck.combatant.snapshot(),
        player: this.player.combatant.snapshot(),
      },
      truck: this.truck.snapshotDynamics(),
      player: { running: this.player.running },
    });
  }

  /**
   * Put the moved world objects back. Call before the world chunks refresh,
   * so that chunks which load next get the saved state.
   */
  restoreMovableObjects() {
    const dynamics = this.state.dynamics;
    if (!dynamics?.movables) return;
    restoreMovables(this.physics.world, dynamics.movables);
  }

  /** Put doors, targets, score, ammo and truck motion back. Call after the truck pose is set. */
  restoreDynamics() {
    const dynamics = this.state.dynamics;
    if (!dynamics) return;
    restoreHangarDoors(dynamics.hangarDoors);
    restoreDummyTargets(dynamics.dummies);
    restoreRangeScore(dynamics.range);
    this.truck.combatant.restore(dynamics.loadouts?.truck ?? null);
    this.player.combatant.restore(dynamics.loadouts?.player ?? null);
    this.truck.restoreDynamics(dynamics.truck);
  }

  saveProgress() {
    this.hud.flash('Quicksaving…');
    this.state.capture(this.truck, this.inventory);
    this.captureActor();
    this.captureDynamics();
    this.state.timeSeconds = this.world.time.seconds;
    this.state.calendarDay = this.world.time.calendarDay;
    this.captureGameSettings();
    this.captureExploration();
    const saved = this.state.quickSave();
    if (!saved) this.hud.flash('Quicksave failed');
    return saved;
  }

  /**
   * @param {string} name
   */
  saveNamedProgress(name) {
    this.hud.flash('Saving…');
    this.state.capture(this.truck, this.inventory);
    this.captureActor();
    this.captureDynamics();
    this.state.timeSeconds = this.world.time.seconds;
    this.state.calendarDay = this.world.time.calendarDay;
    this.captureGameSettings();
    this.captureExploration();
    const saved = this.state.namedSave(name);
    if (!saved) this.hud.flash('Save failed');
    else this.hud.flash('Saved');
    return saved;
  }

  /**
   * @param {string} [slotId] When omitted, loads the newest valid slot (Continue).
   */
  loadProgress(slotId) {
    const ok = slotId
      ? this.state.loadSlot(slotId)
      : this.state.load();
    if (!ok) return false;
    this.world.time.paused = false;
    this.world.time.seconds = this.state.timeSeconds;
    this.world.time.calendarDay = Math.max(0, Math.floor(this.state.calendarDay) || 0);
    this.truck.physics.place(this.state.position, this.state.rotation);
    this.truck.isAcquired = !!this.state.truckAcquired;
    this.refreshMapHideList?.();
    // Restore the fuel first: the engine and the gear depend on the fuel of the save,
    // not on the fuel of the game that is running now.
    if (typeof this.state.fuelLitres === 'number' && Number.isFinite(this.state.fuelLitres)) {
      this.truck.fuel.setAmount(this.state.fuelLitres);
    } else {
      this.truck.fuel.fill(HELLHOUND_START_FUEL_L);
    }
    const power = loadedPowerState(this.state, this.truck.fuel.isEmpty);
    this.truck.engineOn = power.engineOn;
    this.truck.setGear(power.gear);
    this.truck.setHeadlights(!!this.state.headlightsOn);
    this.truck.fuel.odometerMetres = Math.max(0, this.state.odometerMetres || 0);
    if (typeof this.state.odometerMiles === 'number' && Number.isFinite(this.state.odometerMiles)) {
      this.truck.odometerMiles = Math.max(0, this.state.odometerMiles);
    } else {
      this.truck.odometerMiles = ODOMETER_START_MILES
        + Math.max(0, this.state.odometerMetres || 0) / METRES_PER_MILE;
    }
    this.truck._wasLowFuel = this.truck.fuel.isLow;
    applyGameSettings(this.state.gameSettings);
    this.hud.setDashSize(this.state.gameSettings.dashSize);
    this.inventory?.applyJSON(this.state.inventory);
    this.hud.refreshUnits();
    // Load the terrain around the actor: the player can be far from the truck.
    const focus = this.state.playerMode === 'foot' && this.state.playerPose
      ? this.state.playerPose
      : this.state.position;
    this.restoreMovableObjects();
    this.world.refresh({ x: focus.x, y: focus.y ?? this.state.position.y, z: focus.z });
    this.restoreDynamics();
    this.restoreActor();
    if (this.state.dynamics?.player && this.state.playerMode === 'foot') {
      this.player.running = this.state.dynamics.player.running;
    }
    this.restoreExploration();
    this.snapCamera = true;
    return true;
  }

  stop(error) {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.playing = false;
    reportFatalError(error, 'game loop');
  }
}

/** Count the objects in a scene graph. */
function countObjects(root) {
  let count = 0;
  root.traverse(() => {
    count += 1;
  });
  return count;
}

/** Planar yaw from an Object3D quaternion (local +Z forward). */
function headingOfObject(object) {
  const q = object.quaternion;
  const fx = 2 * (q.w * q.y + q.z * q.x);
  const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  return Math.atan2(fx, fz);
}
