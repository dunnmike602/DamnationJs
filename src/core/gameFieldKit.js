/* The Field Kit screens and the pause state. */
import { holdGameAudio, releaseGameAudio } from '../audio/AudioMixer.js';
import { setRangeAudioFrozen } from '../world/fortSableRange.js';

/** Soft-close field kit without toggling pause. */
export function onGameUiClosed(game) {
  game.hideFastTravelPrompt();
  game.mapRendering?.setLocalMapOpen(false);
  if (game.playing && !game.gamePaused) {
    game.world.time.paused = false;
    game.input.gamepad.disarmTriggers();
    game.input.edges.clear();
    game.input.clearPadCombatActions();
  }
}

export function openGameUi(game, screenId, options = {}) {
  if (!game.playing || game.gamePaused || game.menu?.visible) return;
  game.world.time.paused = true;
  game.input.clearGamepadHolds();
  game.input.clearAxes();
  game.input.gamepad.disarmTriggers();
  game.input.clearPadCombatActions();
  if (options && Object.keys(options).length) game.gameUi?.open(screenId || 'inventory', options);
  else game.gameUi?.open(screenId || 'inventory');
}

export function closeGameUi(game) {
  if (!game.gameUi?.isOpen?.()) return;
  game.gameUi.close();
}

export function toggleGameUi(game, screenId) {
  if (!game.playing || game.menu?.visible) return;
  if (game.gamePaused) return;
  if (game.gameUi?.isOpen?.()) {
    if (screenId) game.gameUi.setScreen(screenId);
    else game.closeGameUi();
    return;
  }
  game.openGameUi(screenId);
}

export function readGameUiMapState(game) {
  const at = game.player.active && game.player.body
    ? game.player.body.translation()
    : game.truck.object.position;
  const heading = game.player.active
    ? game.player.yaw
    : (() => {
      const q = game.truck.object.quaternion;
      const fx = 2 * (q.w * q.y + q.z * q.x);
      const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      return Math.atan2(fx, fz);
    })();
  const mission = game.missions?.active;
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
    districtId: game.state.districtId || null,
    truckX: game.truck.object.position.x,
    truckZ: game.truck.object.position.z,
    showTruck: game.player.active,
    truckAcquired: !!game.truck.isAcquired,
    vehicleName: game.truck.name || 'Vehicle',
    playerName: game.player.name || 'Soldier',
    discoveredLocations: game.state.discoveredLocations || [],
    discoveredDistricts: game.state.discoveredDistricts || [],
    missionMarkers,
  };
}

function setPausedBanner(on) {
  const banner = typeof document !== 'undefined' ? document.getElementById('game-paused') : null;
  if (!banner) return;
  banner.textContent = 'GAME PAUSED';
  banner.hidden = !on;
}

/** Hide the F1 pause label when a session leaves play. */
export function hideGamePausedBanner() {
  setPausedBanner(false);
}

/** Sync map observer pose from the live player / truck. */
export function setGamePaused(game, on, { menu = true } = {}) {
  const next = !!on;
  if (next) game.closeGameUi();
  if (next === game.gamePaused) {
    if (next && menu && game.gameMenu && !game.gameMenu.visible) {
      setPausedBanner(false);
      game.gameMenu.show(() => game.setGamePaused(false));
    }
    return;
  }
  game.gamePaused = next;
  if (game.gamePaused) {
    game.world.time.paused = true;
    game.world?.droneSounds?.suspendFlight();
    holdGameAudio(game.world?.droneSounds);
    setRangeAudioFrozen(true);
    game.input.clearGamepadHolds();
    game.input.clearAxes();
    game.input.gamepad.disarmTriggers();
    if (menu) {
      setPausedBanner(false);
      game.gameMenu?.show(() => game.setGamePaused(false));
    } else {
      setPausedBanner(true);
    }
  } else {
    setPausedBanner(false);
    game.gameMenu?.hide();
    releaseGameAudio();
    setRangeAudioFrozen(false);
    if (game.playing) {
      game.world.time.paused = false;
      game.input.gamepad.disarmTriggers();
      game.input.edges.clear();
    }
  }
}

export function toggleGamePause(game, options) {
  if (!game.playing) return;
  game.setGamePaused(!game.gamePaused, options);
}
