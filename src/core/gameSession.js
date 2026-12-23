import { DoorState, setDoorStates } from '../world/doors.js';
import { resetMovables } from '../world/movable.js';
import { resetDummyTargets } from '../world/dummyTargets.js';
import { cancelRangeAudio, resetRangeScore } from '../world/fortSableRange.js';
import { resetHangarDoors } from '../world/hangarDoors.js';
import { resetFortSableDrones } from '../world/fortSableDrones.js';
import { audioMixer, releaseAllGameAudio } from '../audio/AudioMixer.js';
import { setRangeAudioFrozen } from '../world/fortSableRange.js';
import { hideGamePausedBanner } from './gameFieldKit.js';

/* Start, quit and new-campaign state changes of a game session. */

/**
 * Restore world and actor state that lives outside WorldState (New Game).
 * Generated landscape assets are static. Interactive Fort Sable props need an explicit reset.
 */
export function resetCampaignWorld(game) {
  game.leaveSeq = null;
  game.hideEnterPrompt();
  game.hideResetPrompt();
  game.hideStartPrompt();
  game.hideFastTravelPrompt();
  resetMovables(game.physics.world);
  resetDummyTargets();
  resetRangeScore();
  resetHangarDoors(game.world.blockout);
  resetFortSableDrones(game.world?.drones);
  if (game.truck.model) setDoorStates(game.truck.model, DoorState.LockedClosed, false);
  game.truck.combatant?.resetLoadout();
  game.player.combatant?.resetLoadout();
  // resetLoadout selects the stored gun again; hide it until the Workshop installs one.
  game.truck.applyEquipmentVisibility?.();
  game.missions?.reset();
}

/**
 * @param {boolean} quicksave
 */
export function quitToMainMenu(game, quicksave) {
  if (quicksave) game.saveProgress();
  game.gamePaused = false;
  hideGamePausedBanner();
  game.closeGameUi();
  game.gameMenu?.hide();
  game.playing = false;
  game.world.time.paused = true;
  releaseAllGameAudio();
  setRangeAudioFrozen(false);
  game.silenceWorldAudio();
  game.input.clearGamepadHolds();
  game.input.clearAxes();
  game.input.edges.clear();
  game.showMenu();
}

/** Stop one-shots, queued range voices, gun fire, and engine loops. */
export function silenceWorldAudio(game) {
  cancelRangeAudio();
  audioMixer.stopOneShots();
  game.truck.gun?.stopSound();
  game.truck.engineAudio?.silence();
  game.world?.droneSounds?.suspendFlight();
}

export function showMenu(game) {
  game.gamePaused = false;
  hideGamePausedBanner();
  game.closeGameUi();
  game.gameMenu?.hide();
  game.applyMenuCamera();
  game.input.clearGamepadHolds();
  game.input.clearAxes();
  game.input.clearPadCombatActions();
  game.input.edges.clear();
  game.input.gamepad.disarmTriggers();
  game.menu.show();
  game.hud.hide();
  game.controls.hide();
}

/** Scenic framing over Fort Sable while the main menu is open. */
export function applyMenuCamera(game) {
  game.cameraRig.displayMode = 'exterior';
  game.cameraRig.mode = 'third';
  game.cameraRig.review = 'follow';
  game.cameraRig.onFoot = false;
  game.cameraRig.chaseYaw = 0.55;
  game.cameraRig.pitch = 0.32;
  game.cameraRig.distance = 26;
  game.cameraRig.recenter(game.truck);
  game.cameraRig.chaseYaw = 0.55;
  game.cameraRig.pitch = 0.32;
  game.cameraRig.distance = 26;
  game.snapCamera = true;
}

/**
 * @param {{ keepCamera?: boolean }} [options] `keepCamera` keeps the camera of a loaded save.
 */
export function play(game, options = {}) {
  game.playing = true;
  game.gamePaused = false;
  hideGamePausedBanner();
  game.gameMenu?.hide();
  game.menu.hide();
  game.world.time.paused = false;
  releaseAllGameAudio();
  setRangeAudioFrozen(false);
  if (!options.keepCamera) {
    game.cameraRig.chaseYaw = 0;
    game.cameraRig.pitch = 0.38;
    game.cameraRig.distance = 14;
  }
  game.snapCamera = true;
  game.hud.show();
  game.hud.setDisplayMode(game.cameraRig.displayMode);
  game.hud.setCockpitAvailable(!game.player.active);
  game.controls.show();
  game.input.edges.clear();
  game.truck.engineAudio.resume();
}
