import * as THREE from 'three';
import { Renderer } from './Renderer.js';
import { PhysicsWorld, FIXED_DT } from './PhysicsWorld.js';
import { Camera } from './Camera.js';
import { Input, NEUTRAL } from './Input.js';
import { World } from './World.js';
import { Truck } from '../vehicle/Truck.js';
import { HELLHOUND_START_FUEL_L, ODOMETER_START_MILES } from '../systems/Fuel.js';
import { getUnitSystem, METRES_PER_MILE } from '../systems/UnitSystem.js';
import { HUD } from '../ui/HUD.js';
import { Controls } from '../ui/Controls.js';
import { MainMenu } from '../ui/MainMenu.js';
import { GameMenu } from '../ui/GameMenu.js';
import { WorldState } from '../world/WorldState.js';
import { Player } from '../player/Player.js';
import { doorsAnimating, updateDoors } from '../world/doors.js';
import { NAMED_PLACES } from '../world/fortSableLayout.js';
import { resetDummyTargets } from '../world/dummyTargets.js';
import {
  consumeRangeCommenceNotice,
  consumeRangeCompleteNotice,
  rangeScore,
  resetRangeScore,
  startRangeBout,
} from '../world/fortSableRange.js';
import { pickRangeButton } from '../world/rangeSwitch.js';
import { typingInField } from '../vehicle/CabinView.js';
import { audioMixer } from '../audio/AudioMixer.js';
import { applyGameSettings } from '../systems/GameSettings.js';
import { setGameplaySettingsApplyHandler } from '../systems/GameplaySettingsSession.js';
import {
  codeFor,
  consumeAction,
  truckControlCodes,
} from '../input/KeyBindingsRuntime.js';

const SILENT_INPUT = { down: () => false, consume: () => false };
const LABEL_APPROACH = 18;
const TRUCK_LABEL_RANGE = 3;
const TRUCK_LABEL = 'IMW-840 TITAN - Callsign: HELLHOUND';
const TRUCK_LABEL_ID = 'vehicle-hellhound';
const LEAVE_BLEND = 0.85;
const LEAVE_OPEN_MIN = 0.4;

const MAX_STEPS = 5;

export class Game {
  constructor({ container, RAPIER }) {
    if (!container) throw new Error('Missing #game');

    this.container = container;
    this.playing = false;
    this.snapCamera = true;
    this.frame = 0;
    this.accumulator = 0;
    this.lastTime = 0;

    this.renderer = new Renderer(container);
    this.scene = new THREE.Scene();
    this.physics = new PhysicsWorld(RAPIER);
    this.state = new WorldState();
    this.world = new World(this.physics, this.scene, this.state);
    this.truck = new Truck(this.physics);
    this.player = new Player(this.physics);
    this.scene.add(this.truck.object);
    this.scene.add(this.truck.tracers);
    this.cameraRig = new Camera(container);
    this.cameraRig.onLook = (dx, dy) => this.player.look(dx, dy);
    this.cameraRig.onCabinZoom = (delta) => this.truck.cabinView?.applyWheel(delta);
    this.cameraRig.onTap = (event) => this.handleWorldTap(event);
    this.pointer = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.enterPrompt = document.querySelector('#enter-prompt');
    this.enterYes = document.querySelector('#enter-yes');
    this.enterNo = document.querySelector('#enter-no');
    this.resetPrompt = document.querySelector('#reset-range-prompt');
    this.resetYes = document.querySelector('#reset-range-yes');
    this.resetNo = document.querySelector('#reset-range-no');
    this.startPrompt = document.querySelector('#start-exercise-prompt');
    this.startYes = document.querySelector('#start-exercise-yes');
    this.startNo = document.querySelector('#start-exercise-no');
    this.input = new Input();
    this.hud = new HUD();
    this.hud.onDisplayMode = (mode) => this.setDisplayMode(mode);
    // Nav HUD size/zoom is an installation preference (HUD localStorage), not a save field.
    this.controls = new Controls(this.input, {
      engine: () => this.commandTruck(() => {
        const started = this.truck.toggleEngine();
        if (started === false && this.truck.fuel.isEmpty) this.hud.flash('Out of fuel');
      }),
      lights: () => this.commandTruck(() => this.truck.toggleHeadlights()),
      blocked: () => this.player.active,
    });
    setGameplaySettingsApplyHandler((settings) => {
      this.state.setGameSettings(settings);
      applyGameSettings(settings);
      this.hud.refreshUnits();
      // Apply starting-fuel preference to the live tank when options are saved in-session.
      if (this.playing || this.gamePaused) {
        const litres = settings.startFuelLitres ?? HELLHOUND_START_FUEL_L;
        this.truck.fuel.setAmount(litres);
        this.state.fuelLitres = litres;
        this.truck._wasLowFuel = this.truck.fuel.isLow;
        if (this.truck.fuel.isEmpty) this.truck.engineOn = false;
      }
    });
    this.menu = new MainMenu({
      hasSave: () => this.state.hasValidSave(),
      listSaves: () => this.state.listSaveSlots(),
      getGameSettings: () => this.state.gameSettings,
      onContinue: () => {
        if (!this.loadProgress()) return;
        this.play();
      },
      onNewGame: () => {
        this.state.clearActiveSlot();
        this.world.time.resetCampaign();
        this.state.timeSeconds = this.world.time.seconds;
        this.state.calendarDay = 0;
        this.state.fuelLitres = null;
        this.state.odometerMetres = 0;
        this.state.odometerMiles = ODOMETER_START_MILES;
        applyGameSettings(this.state.gameSettings);
        const startFuel = this.state.gameSettings?.startFuelLitres ?? HELLHOUND_START_FUEL_L;
        this.truck.fuel.fill(startFuel);
        this.state.fuelLitres = startFuel;
        this.truck.fuel.odometerMetres = 0;
        this.truck.odometerMiles = ODOMETER_START_MILES;
        this.truck._wasLowFuel = this.truck.fuel.isLow;
        this.truck.engineOn = false;
        this.truck.rpm = 0;
        this.hud.refreshUnits();
        this.play();
      },
      onLoadSlot: (slotId) => {
        if (!this.loadProgress(slotId)) return false;
        this.play();
        return true;
      },
      onDeleteSlot: (slotId) => this.state.deleteSaveSlot(slotId),
    });
    this.truck.onFuelEmpty = () => this.hud.flash('Out of fuel');
    this.gameMenu = new GameMenu({
      listSaves: () => this.state.listSaveSlots(),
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
    this.gamePaused = false;

    this.resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => this.resize())
      : null;
    this.resizeObserver?.observe(container);
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', (event) => {
      if (!this.playing || this.menu?.visible) return;
      if (event.code !== codeFor('pauseMenu')) return;
      if (typingInField()) return;
      if (this.gameMenu?.visible) return;
      event.preventDefault();
      this.setGamePaused(true);
    }, true);
    this.resize();
  }

  setGamePaused(on) {
    const next = !!on;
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
   * @param {boolean} quicksave
   */
  quitToMainMenu(quicksave) {
    if (quicksave) this.saveProgress();
    this.gamePaused = false;
    this.gameMenu?.hide();
    this.playing = false;
    this.world.time.paused = true;
    this.input.clearGamepadHolds();
    this.input.clearAxes();
    this.input.edges.clear();
    this.showMenu();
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
    await this.world.loadProps(report);
    await report('Warming vehicle physics…');
    for (let i = 0; i < 140; i += 1) {
      this.truck.physics.step(FIXED_DT, NEUTRAL);
    }
    this.truck.physics.halt();
    this.truck.sync(1);
  }

  showMenu() {
    this.gamePaused = false;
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

  play() {
    this.playing = true;
    this.gamePaused = false;
    this.gameMenu?.hide();
    this.menu.hide();
    this.world.time.paused = false;
    this.cameraRig.chaseYaw = 0;
    this.cameraRig.pitch = 0.38;
    this.cameraRig.distance = 14;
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

  start() {
    if (this.frame) return;
    this.lastTime = performance.now();
    const loop = (now) => {
      this.frame = requestAnimationFrame(loop);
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
    if (!Number.isFinite(frameDt) || frameDt < 0) frameDt = 0;
    if (frameDt > 0.1) frameDt = 0.1;

    const leaving = !!this.leaveSeq;
    const onFoot = this.playing && this.player.active && !leaving;
    const driving = this.playing && !this.player.active && !leaving;
    const profile = onFoot ? 'onFoot' : 'vehicle';
    if (this.playing) {
      this.input.pollGamepad(profile, frameDt);
    } else if (this.menu?.visible) {
      // Landing / main menu: UI pad nav only — do not run gameplay pad mapping.
      this.menu.pollGamepad(this.input, frameDt);
      this.input.clearPadCombatActions();
    }

    if (this.playing && (this.input.consumePadAction('pause') || consumeAction(this.input, 'togglePause'))) {
      this.toggleGamePause();
    }

    if (this.gamePaused) {
      this.input.consumePadAction('fire');
      this.input.consumePadAction('reload');
      this.input.consumePadAction('prevWeapon');
      this.input.consumePadAction('nextWeapon');
      this.input.consumePadAction('map');
      this.input.consumePadAction('interact');
      this.gameMenu?.pollGamepad(this.input, frameDt);
      this.cameraRig.addLookStick(0, 0);
      this.renderer.render(this.scene, this.cameraRig.camera);
      return;
    }

    if (this.playing) {
      this.cameraRig.addLookStick(this.input.lookX, this.input.lookY);
    }

    const offering = onFoot && this.enterPrompt && !this.enterPrompt.hidden;
    const resetting = this.resetPrompt && !this.resetPrompt.hidden;
    const starting = this.startPrompt && !this.startPrompt.hidden;
    let recenter = false;
    if (starting) {
      if (consumeAction(this.input, 'confirmPrompt') || this.input.consumePadAction('interact')) this.confirmStartExercise();
      if (consumeAction(this.input, 'cancelPrompt')) this.hideStartPrompt();
    } else if (resetting) {
      if (consumeAction(this.input, 'confirmPrompt') || this.input.consumePadAction('interact')) this.confirmResetRange();
      if (consumeAction(this.input, 'cancelPrompt')) this.hideResetPrompt();
    } else if (offering) {
      if (consumeAction(this.input, 'confirmPrompt') || this.input.consumePadAction('interact')) this.beginDrive();
      if (consumeAction(this.input, 'cancelPrompt')) this.hideEnterPrompt();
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
      if (this.input.consumePadAction('map')) this.hud.cycleNavSize();
      for (const code of truckControlCodes()) this.input.consume(code);
    } else if (driving) {
      consumeAction(this.input, 'handbrakeJump');
      if (consumeAction(this.input, 'headlights')) this.truck.toggleHeadlights();
      if (consumeAction(this.input, 'engine')) {
        const started = this.truck.toggleEngine();
        if (started === false && this.truck.fuel.isEmpty) this.hud.flash('Out of fuel');
      }
      if (consumeAction(this.input, 'rightVehicle')) this.truck.physics.right();
      if (consumeAction(this.input, 'exitVehicle')) {
        if (this.truck.tryLeave()) this.beginPlayerExit();
        else this.hud.flash("Can't leave truck. Apply handbrake.");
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
      if (this.input.consumePadAction('map')) this.hud.cycleNavSize();
      if (consumeAction(this.input, 'hudTarget')) this.hud.toggleTarget();
    }
    if (!driving && this.hud.targetActive) this.hud.setTargetVisible(false);
    if (consumeAction(this.input, 'quickSave') && this.playing) this.saveProgress();
    if (consumeAction(this.input, 'quickLoad') && this.playing) this.loadProgress();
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
    if (this.playing) this.world.time.advance(frameDt);

    let alpha = 1;
    if (this.playing) {
      this.accumulator += frameDt;
      let steps = 0;
      const input = this.driveInput();
      while (this.accumulator >= FIXED_DT && steps < MAX_STEPS) {
        if (this.player.active && !this.leaveSeq) this.player.step(FIXED_DT, this.input);
        this.truck.physics.step(FIXED_DT, input);
        this.accumulator -= FIXED_DT;
        steps += 1;
      }
      if (steps === MAX_STEPS) this.accumulator = 0;
      alpha = FIXED_DT === 0 ? 1 : Math.min(this.accumulator / FIXED_DT, 1);
    } else {
      this.accumulator = 0;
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
    this.world.update(frameDt, this.truck.object.position, this.cameraRig.camera);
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
    const clock = this.world.time.format();
    const dateLabel = this.world.time.formatDate();
    const at = this.player.active && this.player.body
      ? this.player.body.translation()
      : this.truck.object.position;
    const impact = this.hud.targetActive && driving
      ? this.truck.gun?.predictImpact(this.truck.physics?.body)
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
    this.controls.update(this.truck, this.player);
    if (this.truck.model) updateDoors(this.truck.model, frameDt);
    this.renderer.render(this.scene, this.cameraRig.camera);
  }

  beginPlayerExit() {
    this.hideEnterPrompt();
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
    this.player.standDown();
    this.cameraRig.onFoot = false;
    this.cameraRig.review = 'follow';
    this.cameraRig.resetFov();
    this.hud.setDisplayMode(this.cameraRig.displayMode);
    this.hud.setCockpitAvailable(true);
    this.snapCamera = true;
    this.input.setProfile('vehicle');
    this.truck.board();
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

  handleWorldTap(event) {
    if (!this.playing || this.leaveSeq) return;
    const canvas = this.renderer.renderer.domElement;
    const bounds = canvas.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    const y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
    this.pointer.set(x, y);
    this.raycaster.setFromCamera(this.pointer, this.cameraRig.camera);

    const button = pickRangeButton(this.raycaster, this.world.blockout);
    if (button === 'start') {
      this.hideEnterPrompt();
      this.hideResetPrompt();
      if (this.startPrompt) this.startPrompt.hidden = false;
      return;
    }
    if (button === 'reset') {
      if (rangeScore.running) return;
      this.hideEnterPrompt();
      this.hideStartPrompt();
      if (this.resetPrompt) this.resetPrompt.hidden = false;
      return;
    }

    this.offerTruck(event);
  }

  offerTruck(event) {
    if (!this.playing || !this.player.active || this.leaveSeq || !this.truck.model || !this.player.body) return;
    const canvas = this.renderer.renderer.domElement;
    const bounds = canvas.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    const y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
    this.pointer.set(x, y);
    this.raycaster.setFromCamera(this.pointer, this.cameraRig.camera);
    const hit = this.raycaster.intersectObject(this.truck.object, true).length > 0;
    if (!hit) {
      if (this.enterPrompt) this.enterPrompt.hidden = true;
      return;
    }
    const at = this.player.body.translation();
    this.enterPoint.set(at.x, at.y, at.z);
    this.enterBox.setFromObject(this.truck.model);
    this.enterBox.clampPoint(this.enterPoint, this.enterClosest);
    if (this.enterPoint.distanceTo(this.enterClosest) > 5) {
      if (this.enterPrompt) this.enterPrompt.hidden = true;
      this.hud.flash('Too Far Away!');
      return;
    }
    this.hideResetPrompt();
    this.hideStartPrompt();
    if (this.enterPrompt) this.enterPrompt.hidden = false;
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
    for (const place of NAMED_PLACES) {
      const dx = Math.max(Math.abs(x - place.x) - place.hx, 0);
      const dz = Math.max(Math.abs(z - place.z) - place.hz, 0);
      const near = Math.hypot(dx, dz) < LABEL_APPROACH;
      if (near && !this.labelNear.has(place.id)) {
        this.labelNear.add(place.id);
        this.labelPoint.set(place.x, place.y, place.z);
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
        this.hud.flash(TRUCK_LABEL, this.labelPoint);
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
    if (!this.player.active) return input;
    input.accelerate = false;
    input.brake = false;
    input.reverse = false;
    input.left = false;
    input.right = false;
    input.handbrake = this.truck.parkBrake;
    return input;
  }

  captureGameSettings() {
    this.state.setGameSettings({
      unitSystem: getUnitSystem(),
      startFuelLitres: this.state.gameSettings?.startFuelLitres,
    });
  }

  saveProgress() {
    this.hud.flash('Quicksaving…');
    this.state.capture(this.truck);
    this.state.timeSeconds = this.world.time.seconds;
    this.state.calendarDay = this.world.time.calendarDay;
    this.captureGameSettings();
    const saved = this.state.quickSave();
    if (!saved) this.hud.flash('Quicksave failed');
    return saved;
  }

  /**
   * @param {string} name
   */
  saveNamedProgress(name) {
    this.hud.flash('Saving…');
    this.state.capture(this.truck);
    this.state.timeSeconds = this.world.time.seconds;
    this.state.calendarDay = this.world.time.calendarDay;
    this.captureGameSettings();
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
    this.truck.engineOn = this.state.engineOn && !this.truck.fuel.isEmpty;
    this.truck.setHeadlights(this.state.headlightsOn);
    if (typeof this.state.fuelLitres === 'number' && Number.isFinite(this.state.fuelLitres)) {
      this.truck.fuel.setAmount(this.state.fuelLitres);
    } else {
      this.truck.fuel.fill(HELLHOUND_START_FUEL_L);
    }
    this.truck.fuel.odometerMetres = Math.max(0, this.state.odometerMetres || 0);
    if (typeof this.state.odometerMiles === 'number' && Number.isFinite(this.state.odometerMiles)) {
      this.truck.odometerMiles = Math.max(0, this.state.odometerMiles);
    } else {
      this.truck.odometerMiles = ODOMETER_START_MILES
        + Math.max(0, this.state.odometerMetres || 0) / METRES_PER_MILE;
    }
    this.truck._wasLowFuel = this.truck.fuel.isLow;
    if (this.truck.fuel.isEmpty) this.truck.engineOn = false;
    applyGameSettings(this.state.gameSettings);
    this.hud.refreshUnits();
    this.world.refresh(this.state.position);
    this.snapCamera = true;
    return true;
  }

  stop(error) {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.playing = false;
    console.error(error);
    const fault = document.querySelector('#fault');
    if (!fault) return;
    fault.hidden = false;
    fault.textContent = error instanceof Error ? error.message : String(error);
  }
}
