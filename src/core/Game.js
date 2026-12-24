import { FIXED_DT } from './PhysicsWorld.js';
import { Camera } from './Camera.js';
import { NEUTRAL } from './Input.js';
import { tickBody as tickFrame } from './gameTick.js';
import { audioDetails, failureContext, frameStatistics, rendererDetails, settingsDetails } from './gameDiagnostics.js';
import { reportFatalError, setFatalErrorContext, setFatalErrorSaver } from './FatalError.js';
import { parseSaveText } from '../systems/saveImport.js';
import { audioMixer } from '../audio/AudioMixer.js';
import { bindWindowKeys, buildActors, buildInputAndUi, buildMap, buildMenus, buildRenderingAndWorld, buildSystems } from './gameBuild.js';
import { beginNewGame } from './newGame.js';
import { onGameUiClosed, openGameUi, closeGameUi, toggleGameUi, readGameUiMapState, setGamePaused, toggleGamePause } from './gameFieldKit.js';
import { resetCampaignWorld, quitToMainMenu, silenceWorldAudio, showMenu, applyMenuCamera, play } from './gameSession.js';
import { activeCombatant, cycleActiveWeapon, reloadActiveWeapon, firePlayerWeapon, commandTruck, driveInput } from './gameWeapons.js';
import { resize, setDisplayMode, toggleDisplayMode, applyDetailTier, applyVideoQuality } from './gameDisplay.js';
import { syncPadAimCursor, syncWorldCursor } from './gameAim.js';
import { warmDrivingLights, warmLighting } from './gameWarmup.js';
import { disposeGame } from './gameDispose.js';

export class Game {
  constructor({ container, RAPIER }) {
    if (!container) throw new Error('Missing #game');
    buildRenderingAndWorld(this, { container, RAPIER });
    buildActors(this);
    buildInputAndUi(this);
    buildMenus(this);
    buildMap(this);
    buildSystems(this);
    bindWindowKeys(this);
  }

  /** Reset the state and place the player for a new game. */
  beginNewGame() { beginNewGame(this); }

  /** Global map: offer Fast Travel to a settlement or to the truck / player mark. */
  offerFastTravel(target) { this.fastTravel.offer(target); }
  hideFastTravelPrompt() { this.fastTravel.hide(); }
  confirmFastTravel() { this.fastTravel.confirm(); }
  /** Move to the target of a fast travel offer without a prompt. */
  executeFastTravel(target) { this.fastTravel.execute(target); }
  /** Store the live on-foot pose before boarding or truck fast travel. */
  rememberFootPose() { this.fastTravel.rememberFootPose(); }
  /** Place the player on foot at a world pose and leave vehicle control. */
  putPlayerOnFoot(pose) { this.fastTravel.putPlayerOnFoot(pose); }
  teleportTruck(x, z, yaw = 0) { this.fastTravel.teleportTruck(x, z, yaw); }
  afterFastTravel() { this.fastTravel.afterTravel(); }
  /** The target of the fast travel prompt that is open now, or null. */
  get fastTravelPending() { return this.fastTravel.pending; }
  set fastTravelPending(value) { this.fastTravel.pending = value; }

  async ready(report = async () => {}) {
    const truckReady = this.truck.load(report);
    const propsReady = this.world.loadProps(report);
    await truckReady;
    if (this.truck.dashboardScreen) this.renderer.attachCockpitDashboard(this);
    this.refreshMapHideList?.();
    await propsReady;
    this.mapRendering?.renderer?.invalidate?.();
  }

  /** Settle the truck while the scene shaders compile. */
  async finishStartup() {
    const compile = this.compileShaders();
    for (let i = 0; i < 140; i += 1) {
      this.truck.physics.step(FIXED_DT, NEUTRAL);
      if (i % 8 === 7) await Promise.resolve();
    }
    this.truck.physics.halt();
    this.truck.sync(1);
    await compile;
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

  /** State of the game for the fatal error report. */
  failureContext() {
    return failureContext({
      playing: this.playing,
      paused: this.gamePaused,
      truck: this.truck,
      player: this.player,
      world: this.world,
      cameraRig: this.cameraRig,
      input: this.input,
      renderer: this.renderer,
      scene: this.scene,
      perfStats: this.perfStats,
      audioContext: audioMixer.context,
    });
  }

  /** Details of the live Three.js renderer, for the failure report. */
  rendererDetails() { return rendererDetails(this.renderer, this.scene); }
  /** Frame times from the performance overlay. It records them only when it is switched on. */
  frameStatistics() { return frameStatistics(this.perfStats); }
  /** The video options, as they matter for a graphics failure. */
  settingsDetails() { return settingsDetails(); }
  audioDetails() { return audioDetails(audioMixer.context); }

  start() {
    setFatalErrorContext(() => this.failureContext());
    setFatalErrorSaver(() => this.saveForFailure());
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
    if (this.playing && !this.gamePaused && !(import.meta.env.DEV && this.designMode?.active)) {
      this.autoQuality.sample(frameDt);
    }
    if (!Number.isFinite(frameDt) || frameDt < 0) frameDt = 0;
    if (frameDt > 0.1) frameDt = 0.1;

    try {
      this.tickBody(frameDt);
    } finally {
      this.input.endFrame();
      this.perfStats?.endFrame(frameDt, this.renderer?.renderer);
    }
  }

  tickBody(frameDt) {
    if (import.meta.env.DEV && this.designMode?.render(frameDt)) return;
    tickFrame(this, frameDt);
  }
  beginPlayerExit() { this.leaveSequence.begin(); }
  updateLeaveSeq(dt) { this.leaveSequence.update(dt); }
  beginDrive() { this.leaveSequence.beginDrive(); }
  /** The state of the sequence of leaving the truck, or null. */
  get leaveSeq() { return this.leaveSequence.seq; }
  set leaveSeq(value) { this.leaveSequence.seq = value; }
  hideEnterPrompt() { this.prompts.hideEnter(); }
  hideResetPrompt() { this.prompts.hideReset(); }
  hideStartPrompt() { this.prompts.hideStart(); }
  confirmResetRange() { this.prompts.confirmReset(); }
  confirmStartExercise() { this.prompts.confirmStart(); }
  bindWorldHoverCursor() { this.worldProbe.bind(); }
  setWorldCursor(hand, pointer = null) { this.worldProbe.setCursor(hand, pointer); }
  /** Show Interact hint beside the active cursor. */
  syncInteractHint(visible, pointer = null) { this.worldProbe.syncHint(visible, pointer); }
  get worldCursorHand() { return this.worldProbe.worldCursorHand; }
  set worldCursorHand(value) { this.worldProbe.worldCursorHand = value; }
  get hoverPending() { return this.worldProbe.hoverPending; }
  set hoverPending(value) { this.worldProbe.hoverPending = value; }
  get hoverCursorX() { return this.worldProbe.hoverCursorX; }
  get hoverCursorY() { return this.worldProbe.hoverCursorY; }
  /** Canvas client rect used for pad free-cursor bounds. */
  padAimBounds() { return this.padAim.bounds(); }
  /** Keep the pad free-cursor inside the game canvas. */
  clampPadAimToCanvas() { this.padAim.clamp(); }
  /** Place or reset the pad free-cursor at canvas centre. */
  resetPadAimToCentre() { this.padAim.resetToCentre(); }
  /** Apply pad free-cursor client position to the aim pip and CSS vars. */
  applyPadAimDom() { this.padAim.applyDom(); }
  /** NDC under the pad free-cursor (same ray as a mouse at that point). */
  padAimNdc() { return this.padAim.ndc(); }
  /** Lock-on: the aim point reached an interactable. Stop walking and camera turning until the sticks centre. */
  lockPadAim() { this.padAim.lock(); }
  get padAimActive() { return this.padAim.active; }
  set padAimActive(value) { this.padAim.active = value; }
  get padAimX() { return this.padAim.x; }
  set padAimX(value) { this.padAim.x = value; }
  get padAimY() { return this.padAim.y; }
  set padAimY(value) { this.padAim.y = value; }
  /** Last frame: pad aim was over an interactable. */
  get padAimOverInteract() { return this.padAim.overInteract; }
  set padAimOverInteract(value) { this.padAim.overInteract = value; }

  pointerToNdc(event) { return this.worldProbe.pointerToNdc(event); }
  /** Skip light / searchlight beam volumes; they extend past solid geometry. */
  isTruckClickMesh(object) { return this.worldProbe.isTruckClickMesh(object); }
  /** True when the ray hits the truck and nothing in the fort blockout is closer. */
  isTruckRayUnobstructed() { return this.worldProbe.isTruckRayUnobstructed(); }
  probeWorldAt(ndcX, ndcY, opts = {}) { return this.worldProbe.probe(ndcX, ndcY, opts); }
  /** Largest distance from the truck origin to any corner of its model bounds. */
  truckProbeReach() { return this.worldProbe.truckProbeReach(); }
  computeWorldProbe(ndcX, ndcY) { return this.worldProbe.compute(ndcX, ndcY); }
  isWorldClickTargetAt(ndcX, ndcY) { return this.worldProbe.isTargetAt(ndcX, ndcY); }
  isWorldClickTarget(event) { return this.worldProbe.isTarget(event); }
  updateWorldHoverCursor(event) { this.worldProbe.updateHover(event); }
  /** Run the pending mouse hover probe (at most once per frame). */
  flushWorldHover() { this.worldProbe.flushHover(); }

  /** Activate the world target under NDC (mouse click or pad centre aim). */
  activateWorldAt(ndcX, ndcY, opts = {}) { this.worldProbe.activate(ndcX, ndcY, opts); }
  handleWorldTap(event) { this.worldProbe.handleTap(event); }
  updatePlaceLabels() { this.placeLabels.update(); }
  /** Ids of the places and of the truck that the actor is near now. */
  get labelNear() { return this.placeLabels.near; }

  captureGameSettings() { this.gameSave.captureGameSettings(); }
  /** Record the controlled actor, the on-foot pose and the camera in the world state. */
  captureActor() { this.gameSave.captureActor(); }
  /** Apply the actor, pose and camera of the loaded state. */
  restoreActor() { this.gameSave.restoreActor(); }
  /** Record the moving parts of the world: doors, targets, moved objects, ammo, truck motion. */
  captureDynamics() { this.gameSave.captureDynamics(); }
  /** Put the moved world objects back. Call before the world chunks refresh. */
  restoreMovableObjects() { this.gameSave.restoreMovableObjects(); }
  /** Put doors, targets, score, ammo and truck motion back. Call after the truck pose is set. */
  restoreDynamics() { this.gameSave.restoreDynamics(); }
  saveProgress() { return this.gameSave.saveProgress(); }
  saveNamedProgress(name) { return this.gameSave.saveNamedProgress(name); }
  /**
   * Read the text of a save file and load it into the live game. For the debug upload.
   * The caller must start or resume the play after a successful result.
   * @param {string} text
   * @returns {{ ok: boolean, message: string }}
   */
  runSaveText(text) {
    const parsed = parseSaveText(text);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    try {
      if (!this.gameSave.loadSaveData(parsed.data)) {
        return { ok: false, message: 'The game could not load the save.' };
      }
    } catch (error) {
      return {
        ok: false,
        message: `The save could not be run: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    return { ok: true, message: 'The save is running.' };
  }
  /** Save the live game as a new quick save after a failure. */
  saveForFailure() { return this.gameSave.saveForFailure(); }
  loadProgress(slotId) { return this.gameSave.loadProgress(slotId); }

  stop(error) {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.playing = false;
    if (import.meta.env.DEV && this.designMode?.active) this.designMode.exit();
    reportFatalError(error, 'game loop');
  }

  /**
   * Tear down the game. Stops the loop, removes listeners, and frees the renderer,
   * physics, maps and input. Safe to call more than once.
   */
  dispose() {
    disposeGame(this);
  }

  // The methods below call the functions of the other game modules.
  onGameUiClosed() { return onGameUiClosed(this); }
  openGameUi(screenId, options) { return openGameUi(this, screenId, options); }
  closeGameUi() { return closeGameUi(this); }
  toggleGameUi(screenId) { return toggleGameUi(this, screenId); }
  readGameUiMapState() { return readGameUiMapState(this); }
  setGamePaused(on, options) { return setGamePaused(this, on, options); }
  toggleGamePause(options) { return toggleGamePause(this, options); }
  resetCampaignWorld() { return resetCampaignWorld(this); }
  quitToMainMenu(quicksave) { return quitToMainMenu(this, quicksave); }
  silenceWorldAudio() { return silenceWorldAudio(this); }
  showMenu() { return showMenu(this); }
  applyMenuCamera() { return applyMenuCamera(this); }
  play(options = {}) { return play(this, options); }
  activeCombatant() { return activeCombatant(this); }
  cycleActiveWeapon(delta) { return cycleActiveWeapon(this, delta); }
  reloadActiveWeapon() { return reloadActiveWeapon(this); }
  firePlayerWeapon() { return firePlayerWeapon(this); }
  commandTruck(action) { return commandTruck(this, action); }
  driveInput() { return driveInput(this); }
  resize() { return resize(this); }
  setDisplayMode(mode) { return setDisplayMode(this, mode); }
  toggleDisplayMode() { return toggleDisplayMode(this); }
  applyDetailTier(scale) { return applyDetailTier(this, scale); }
  applyVideoQuality(settings) { return applyVideoQuality(this, settings); }
  syncPadAimCursor(_dt = 0) { return syncPadAimCursor(this, _dt); }
  syncWorldCursor(dt = 0) { return syncWorldCursor(this, dt); }
  async warmDrivingLights() { return warmDrivingLights(this); }
  async warmLighting() { return warmLighting(this); }

  /** Capture the HUD map once while the loading screen is still visible. */
  prewarmHudMap() {
    const at = this.truck?.object?.position;
    if (!at || !this.mapRendering) return;
    this.mapRendering.syncHudViewport({
      focusX: at.x,
      focusZ: at.z,
      heading: 0,
      zoom: 1,
    });
    this.mapRendering.renderer?.invalidate?.();
    this.mapRendering.tick(1, { hud: true, local: false });
  }
}
