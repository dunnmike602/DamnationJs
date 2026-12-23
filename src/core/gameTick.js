import { FIXED_DT } from './PhysicsWorld.js';
import { headingOfObject } from './FastTravel.js';
import { fireTruckWeapon, selectTruckGear, setTruckCruise, setTruckEngine } from './gameWeapons.js';
import {
  consumeAction,
  truckControlCodes,
} from '../input/KeyBindingsRuntime.js';
import { typingInField } from '../vehicle/CabinView.js';
import { DRIVE_THROTTLE_DEADZONE } from '../vehicle/VehiclePhysics.js';
import { audioMixer } from '../audio/AudioMixer.js';
import { updateDoors } from '../world/doors.js';
import { updateHangarDoors } from '../world/hangarDoors.js';
import { consumeRangeCommenceNotice, consumeRangeCompleteNotice } from '../world/fortSableRange.js';
import { truckHasBeenAcquired } from './workshopAccess.js';

/**
 * The work of one frame, split by the state of the game.
 *
 * Each function gets the `Game` as its first argument. The `Game` holds the collaborators and
 * the flags: this file holds the order of the work. A frame goes through one of four ways:
 * the landing menu, the pause menu, the Field Kit, or play.
 *
 * @typedef {import('./Game.js').Game} Game
 * @typedef {{ leaving: boolean, onFoot: boolean, driving: boolean }} TickMode
 */

/** An input that has no key down: the gun of the truck reads it while the player is on foot. */
const SILENT_INPUT = { down: () => false, consume: () => false };

/**
 * Who has control in this frame.
 * @param {Game} game
 * @returns {TickMode}
 */
export function tickMode(game) {
  const leaving = !!game.leaveSeq;
  return {
    leaving,
    onFoot: game.playing && game.player.active && !leaving,
    driving: game.playing && !game.player.active && !leaving,
  };
}

/**
 * Gameplay pad actions that no gameplay branch reads in this frame.
 * @param {Game} game
 * @param {string[]} names
 */
function dropPadActions(game, names) {
  for (const name of names) game.input.consumePadAction(name);
}

/**
 * The truck cursor owns the right stick while the pad is in use.
 * A deflected stick keeps that control even before the device claim lands.
 * @param {{ activeDevice?: string, padStickHeld?: () => boolean }} input
 */
function padOwnsTruckCursor(input) {
  return input.activeDevice === 'gamepad' || !!input.padStickHeld?.();
}

/**
 * @param {Game} game
 * @param {number} frameDt
 */
export function tickBody(game, frameDt) {
  let mode = tickMode(game);
  let profile = game.playing && game.player.active ? 'onFoot' : 'vehicle';
  game.input.promptModal = !!(game.playing && game.prompts.anyVisible());

  if (game.menu?.visible && !game.playing) {
    game.truck.setBrakeLights(false);
    tickMenu(game, frameDt);
    if (!game.playing) return;
    // The menu started the game. Run the play frame now, so the camera is placed before anything is drawn.
    mode = tickMode(game);
    profile = game.player.active ? 'onFoot' : 'vehicle';
    game.input.promptModal = game.prompts.anyVisible();
  }

  // Gameplay pad poll (also feeds pause / Field Kit edges while overlays are closed).
  if (game.playing) {
    game.input.cockpit = profile === 'vehicle' && game.cameraRig?.displayMode === 'cockpit';
    game.input.pollGamepad(profile, frameDt);
  }

  if (game.playing && game.input.consumePadAction('pause')) {
    game.toggleGamePause();
  }
  if (game.playing && !game.gameMenu?.visible && consumeAction(game.input, 'togglePause')) {
    game.toggleGamePause({ menu: false });
  }

  if (
    game.playing
    && !game.gamePaused
    && !game.menu?.visible
    && (consumeAction(game.input, 'fieldKit') || game.input.consumePadAction('map'))
  ) {
    game.toggleGameUi();
  }

  if (game.gamePaused) {
    tickPaused(game, frameDt);
    return;
  }

  if (game.gameUi?.isOpen?.()) {
    tickFieldKit(game, frameDt);
    return;
  }

  tickPlay(game, frameDt, mode);
}

/**
 * Landing menu: UI pad only, no gameplay stick mapping.
 * @param {Game} game
 * @param {number} frameDt
 */
export function tickMenu(game, frameDt) {
  game.menu.pollGamepad(game.input, frameDt);
  // The menu owns the pad here. Keep the gameplay baseline current so a held button is not a new press when play starts.
  game.input.gamepad?.syncEdges?.();
  game.input.clearPadCombatActions();
  // The menu may have started the game. Draw nothing here; the play frame places the camera first.
  if (game.playing) return;
  game.syncWorldCursor(0);
  game.cameraRig.addLookStick(0, 0, frameDt);
  game.renderer.render(game.scene, game.cameraRig.camera);
}

/**
 * Pause menu owns the pad; drop gameplay axes so walk and drive cannot bleed through.
 * @param {Game} game
 * @param {number} frameDt
 */
export function tickPaused(game, frameDt) {
  game.truck.setBrakeLights(false);
  game.input.clearAxes();
  consumeAction(game.input, 'cabinSeat5');
  consumeAction(game.input, 'cancelPrompt');
  game.input.clearGamepadHolds();
  game.syncWorldCursor(0);
  dropPadActions(game, ['fire', 'reload', 'prevWeapon', 'nextWeapon', 'map', 'interact']);
  game.gameMenu?.pollGamepad(game.input, frameDt);
  game.cameraRig.addLookStick(0, 0, frameDt);
  game.renderer.render(game.scene, game.cameraRig.camera);
}

/**
 * Field Kit and map: UI pad only. Clear gameplay sticks before the UI reads the pad.
 * @param {Game} game
 * @param {number} frameDt
 */
export function tickFieldKit(game, frameDt) {
  game.truck.setBrakeLights(false);
  game.input.clearAxes();
  consumeAction(game.input, 'cabinSeat5');
  game.input.clearGamepadHolds();
  game.syncWorldCursor(0);
  dropPadActions(game, ['fire', 'reload', 'prevWeapon', 'nextWeapon', 'interact', 'pause']);
  game.prompts.handleFastTravelInput();
  consumeAction(game.input, 'cancelPrompt');

  game.mapRendering?.setLocalMapOpen(!!game.gameUi?.isLocalMapOpen?.());
  game.gameUi.pollGamepad(game.input, frameDt);
  game.gameUi.refresh();
  game.cameraRig.addLookStick(0, 0, frameDt);
  game.renderer.render(game.scene, game.cameraRig.camera);
}

/**
 * Normal frame: look, prompts, actions, simulation, camera and HUD.
 * @param {Game} game
 * @param {number} frameDt
 * @param {TickMode} mode
 */
export function tickPlay(game, frameDt, mode) {
  if (game.playing) {
    // Over an interactable the controller look is slow (see PadAimCursor.setOver).
    const scale = game.padAim.moveScale();
    const truckCursor = !game.player.active && !game.leaveSeq
      && padOwnsTruckCursor(game.input)
      && !game.input.rightStickClick;
    // In the truck the right stick moves the cursor. Clicking the stick orbits the camera.
    if (truckCursor) game.cameraRig.addLookStick(0, 0, frameDt);
    else game.cameraRig.addLookStick(game.input.lookX * scale, game.input.lookY * scale, frameDt);
  }

  game.syncWorldCursor(frameDt);

  // The workshop prompt is available only while the truck is in the garage of the workbench.
  if (game.prompts.isWorkshopVisible?.() && (!game.worldProbe.truckInWorkbenchGarage() || !truckHasBeenAcquired(game.truck))) {
    game.prompts.hideWorkshop();
  }
  const promptWasOpen = game.prompts.anyVisible();
  const prompts = game.prompts.handleInput(mode.onFoot);
  // Confirming the enter prompt can start boarding in this frame.
  if (game.leaveSeq && !mode.leaving) mode = tickMode(game);
  // A prompt owns its cancel key for the whole frame, even when it closes.
  if (promptWasOpen || !mode.driving) consumeAction(game.input, 'cancelPrompt');
  const recenter = routeActions(game, mode, prompts, frameDt);
  commonActions(game, frameDt, mode);

  const streamFocus = game.player.active && game.player.body
    ? game.player.body.translation()
    : game.truck.object.position;
  game.world?.terrain?.streamAt?.(streamFocus.x, streamFocus.z);
  const alpha = stepSimulation(game, frameDt);
  game.player.renderAlpha = alpha;
  game.truck.sync(alpha);
  updateTruckSystems(game, frameDt);
  if (recenter) {
    game.cameraRig.recenter(game.truck);
    game.snapCamera = true;
  }
  updateWorld(game, frameDt);
  if (game.truck.model) updateDoors(game.truck.model, frameDt);
  updateCameraAndHud(game, frameDt, mode.driving);
  game.truck.syncExteriorInterior(game.player.active && game.cameraRig.displayMode === 'exterior');
  game.controls.update(game.player);
  updateHangarDoors(game.world.blockout, frameDt);
  game.renderer.render(game.scene, game.cameraRig.camera);
}

/**
 * Read the actions of the current mode.
 * @param {Game} game
 * @param {TickMode} mode
 * @param {{ offering: boolean, resetting: boolean, starting: boolean }} prompts
 * @param {number} [frameDt]
 * @returns {boolean} True when the camera must recentre behind the truck.
 */
export function routeActions(game, mode, prompts, frameDt = 0) {
  if (mode.leaving) {
    leavingActions(game);
    return false;
  }
  if (mode.onFoot) {
    footActions(game, prompts);
    return false;
  }
  if (mode.driving) return driveActions(game, frameDt);
  return false;
}

/**
 * The player gets into or out of the truck: discard movement and combat input edges.
 * @param {Game} game
 */
export function leavingActions(game) {
  for (const code of truckControlCodes()) game.input.consume(code);
  consumeAction(game.input, 'handbrakeJump');
  consumeAction(game.input, 'togglePace');
  consumeAction(game.input, 'resetVehicle');
  consumeAction(game.input, 'cameraReset');
  consumeAction(game.input, 'displayMode');
  game.input.consumePadAction('gunTarget');
  dropPadActions(game, ['fire', 'reload', 'prevWeapon', 'nextWeapon', 'interact']);
}

/**
 * @param {Game} game
 * @param {{ offering: boolean, resetting: boolean, starting: boolean }} prompts
 */
export function footActions(game, prompts) {
  const { input } = game;
  if (consumeAction(input, 'handbrakeJump')) game.player.jump(input);
  if (consumeAction(input, 'togglePace')) game.player.togglePace();
  consumeAction(input, 'resetVehicle');
  if (consumeAction(input, 'cameraReset')) {
    game.player.levelLook();
    game.cameraRig.resetFov();
  }
  if (input.consumePadAction('fire')) game.firePlayerWeapon();
  if (input.consumePadAction('reload')) game.reloadActiveWeapon();
  if (input.consumePadAction('prevWeapon')) game.cycleActiveWeapon(-1);
  if (input.consumePadAction('nextWeapon')) game.cycleActiveWeapon(1);
  if (
    game.padAimActive
    && !prompts.offering
    && !prompts.resetting
    && !prompts.starting
    && !prompts.workshop
    && input.consumePadAction('interact')
  ) {
    const aim = game.padAimNdc();
    game.activateWorldAt(aim.x, aim.y, { flashFar: true });
  }
  for (const code of truckControlCodes()) input.consume(code);
}

/**
 * @param {Game} game
 * @param {number} [frameDt]
 * @returns {boolean} True when the camera must recentre behind the truck.
 */
export function driveActions(game, frameDt = 0) {
  const { input, truck, hud, cameraRig } = game;
  let recenter = false;
  if (consumeAction(input, 'park')) selectTruckGear(game, 'P');
  if (consumeAction(input, 'neutral')) selectTruckGear(game, 'N');
  if (consumeAction(input, 'headlights')) truck.toggleHeadlights();
  if (consumeAction(input, 'engine')) setTruckEngine(game);
  if (consumeAction(input, 'rightVehicle')) {
    const { accelerate, reverse } = input.read();
    truck.physics.right(reverse && !accelerate);
  }
  if (consumeAction(input, 'exitVehicle')) {
    if (truck.tryLeave()) game.beginPlayerExit();
    else hud.flash("Can't leave truck. Select Park.");
  }
  if (consumeAction(input, 'cruise')) setTruckCruise(game);
  // Reset Vehicle stays bound, and only Design Mode uses that key.
  consumeAction(input, 'resetVehicle');
  if (consumeAction(input, 'cameraReset')) {
    if (cameraRig.displayMode === 'cockpit') {
      truck.cabinView?.resetView?.(cameraRig.camera);
    } else {
      cameraRig.review = 'follow';
      recenter = true;
    }
  }
  consumeAction(input, 'togglePace');
  if (consumeAction(input, 'displayMode')) {
    game.toggleDisplayMode();
  }
  const { cabinView } = truck;
  const { camera } = cameraRig;
  if (cameraRig.displayMode === 'cockpit' && !game.leaveSeq && cabinView) {
    if (input.consumePadAction('cabinReset')) cabinView.resetView?.(camera);
    const padCursor = padOwnsTruckCursor(input) && !input.rightStickClick;
    if (!cabinView.handleKeys(input, camera) && !padCursor) {
      cabinView.handleStick(input.lookStickX, input.lookStickY, frameDt, camera);
    }
  } else {
    consumeAction(input, 'cabinSeat5');
    input.consumePadAction('cabinReset');
  }
  if (consumeAction(input, 'fireWeapon')) {
    fireTruckWeapon(game, 'weapon-1');
  }
  input.consumePadAction('fire');
  if (input.consumePadAction('reload')) game.reloadActiveWeapon();
  if (input.consumePadAction('prevWeapon')) game.cycleActiveWeapon(-1);
  if (input.consumePadAction('nextWeapon')) game.cycleActiveWeapon(1);
  const padGunTarget = input.consumePadAction('gunTarget');
  if (consumeAction(input, 'hudTarget') || (padGunTarget && !typingInField())) hud.toggleTarget();
  return recenter;
}

/**
 * Shared controls and per-frame updates for the clock and missions.
 * @param {Game} game
 * @param {number} frameDt
 * @param {TickMode} mode
 */
export function commonActions(game, frameDt, mode) {
  const { input, hud, world } = game;
  if (!mode.driving && hud.targetActive) hud.setTargetVisible(false);
  if (consumeAction(input, 'quickSave') && game.playing) game.saveProgress();
  if (game.playing && !typingInField()) {
    if (consumeAction(input, 'navSize')) hud.cycleNavSize();
    if (consumeAction(input, 'mute')) {
      const muted = audioMixer.toggleMute().muted;
      hud.flash(muted ? 'Sound muted' : 'Sound on');
    }
    if (consumeAction(input, 'navZoomIn')) hud.adjustNavZoom(1);
    if (consumeAction(input, 'navZoomOut')) hud.adjustNavZoom(-1);
  }
  if (game.playing) {
    world.time.advance(frameDt);
    game.missions?.update?.(game.truck);
  }
}

/**
 * Run the fixed physics steps of the frame.
 * @param {Game} game
 * @param {number} frameDt
 * @returns {number} Interpolation factor between the last two steps.
 */
export function stepSimulation(game, frameDt) {
  const { truck, player } = game;
  if (!game.playing) {
    game.stepper.reset();
    return 1;
  }
  const steps = game.stepper.advance(frameDt);
  const input = game.driveInput();
  if (!player.active) {
    // Keep an engaged Drive gear with light analogue throttle, below the
    // controller threshold used to select Drive from Park or Neutral.
    const hasThrottle = input.throttle > DRIVE_THROTTLE_DEADZONE;
    const forward = input.accelerate || (truck.gear === 'D' && hasThrottle);
    const requested = forward ? 'D' : input.reverse ? 'R' : null;
    if (!requested) {
      if ((truck.gear === 'D' || truck.gear === 'R') && truck.physics.cruise == null) {
        truck.setGear('N');
        truck.waitForDriveRelease = false;
      } else if (!hasThrottle) {
        // A held pedal must not override a manual Park or Neutral selection.
        truck.waitForDriveRelease = false;
      }
    } else if (!truck.waitForDriveRelease && input.engine && requested !== truck.gear) {
      truck.setGear(requested);
    }
    input.gear = truck.gear;
    input.handbrake = truck.gear === 'P';
  }
  // Fixed step size. A long frame runs at most MAX_CATCH_UP_STEPS steps, then drops the rest.
  for (let step = 0; step < steps; step += 1) {
    if (player.active && !game.leaveSeq) player.step(FIXED_DT, game.input);
    truck.physics.step(FIXED_DT, input);
  }
  return game.stepper.alpha;
}

/**
 * Fuel, engine, lights and gun of the truck after the physics steps.
 * @param {Game} game
 * @param {number} frameDt
 */
function updateTruckSystems(game, frameDt) {
  if (!game.playing) return;
  const { truck, player } = game;
  const drive = game.driveInput();
  // Use service-brake input, including while stopped. Park alone does not light the brakes.
  truck.setBrakeLights(!player.active && !game.leaveSeq && (!!drive.brake || drive.brakeAxis > 0.05));
  truck.updateFuelAndRpm(frameDt, drive);
  truck.updateEngine(drive);
  truck.updateGun(frameDt, player.active ? SILENT_INPUT : game.input);
}

/**
 * The world and the range notices.
 * @param {Game} game
 * @param {number} frameDt
 */
function updateWorld(game, frameDt) {
  const { player, truck, hud } = game;
  const focus = player.active && player.body
    ? player.body.translation()
    : truck.object.position;
  game.world.update(frameDt, focus, game.cameraRig.camera, truck, !!player.active, {
    simulate: game.playing,
  });
  if (game.playing && consumeRangeCommenceNotice()) {
    hud.flash('Commencement');
  }
  if (game.playing && consumeRangeCompleteNotice()) {
    hud.flash('Exercise Complete');
  }
}

/**
 * Move the camera, then update the labels and the HUD.
 * @param {Game} game
 * @param {number} frameDt
 * @param {boolean} driving
 */
export function updateCameraAndHud(game, frameDt, driving) {
  const { player, truck, cameraRig, hud, world } = game;
  if (game.leaveSeq) {
    game.updateLeaveSeq(frameDt);
  } else {
    // Overview cameras are available only while Design Mode is active.
    if (cameraRig.review !== 'follow') cameraRig.review = 'follow';
    if (player.active) cameraRig.followPlayer(player, frameDt, game.snapCamera);
    else cameraRig.follow(truck, frameDt, game.snapCamera);
  }
  game.snapCamera = false;
  if (game.playing) game.updatePlaceLabels();
  const hudVisible = !game.controls?.chromeHidden;
  if (hudVisible) {
    const clock = world.time.format();
    const dateLabel = world.time.formatDate();
    const at = player.active && player.body
      ? player.body.translation()
      : truck.object.position;
    const impact = hud.targetActive && driving
      ? truck.gun?.aimPoint(truck.physics?.body)
      : null;
    const combatant = player.active ? player.combatant : truck.combatant;
    const mapHeading = player.active ? player.yaw : headingOfObject(truck.object);
    const wantWorldMap = hud.wantsHudWorldMap();
    if (wantWorldMap) {
      game.mapRendering?.syncHudViewport({
        focusX: at.x,
        focusZ: at.z,
        heading: mapHeading,
        zoom: hud.terrainMap?.zoom ?? 1,
      });
      game.mapRendering?.tick(frameDt, { hud: true, local: false });
    }
    hud.setDashVisible(!player.active && !game.leaveSeq);
    hud.update(
      truck,
      world.districtName,
      world.time.paused ? `${clock} paused` : clock,
      cameraRig.camera,
      at,
      impact,
      combatant,
      {
        heading: mapHeading,
        showTruck: player.active,
        hostiles: world.enemyMapContacts?.() ?? [],
      },
      dateLabel,
    );
  } else if (game.mapRendering?.localOpen) {
    // Local Map only runs in the Field Kit branch; clear a stale flag if HUD chrome is off.
    game.mapRendering.setLocalMapOpen(false);
  }
}
