/* The Field Kit screens, the map exploration and the pause state. */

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

export function openGameUi(game, screenId) {
  if (!game.playing || game.gamePaused || game.menu?.visible) return;
  game.world.time.paused = true;
  game.input.clearGamepadHolds();
  game.input.clearAxes();
  game.input.gamepad.disarmTriggers();
  game.input.clearPadCombatActions();
  game.gameUi?.open(screenId || 'inventory');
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

/** Sync map observer pose from the live player / truck. */
export function updateExploration(game) {
  if (!game.mapSystem || !game.playing) return;
  const at = game.player.active && game.player.body
    ? game.player.body.translation()
    : game.truck.object.position;
  game.mapSystem.update(at.x, at.z, game.player.active ? 'walk' : 'drive');
}

export function captureExploration(game) {
  if (!game.mapSystem) return;
  game.state.exploration = game.mapSystem.serialize();
}

export function restoreExploration(game) {
  if (!game.mapSystem) return;
  if (game.state.exploration) game.mapSystem.deserialize(game.state.exploration);
  else game.mapSystem.reset();
  game.updateExploration();
}

export function setGamePaused(game, on) {
  const next = !!on;
  if (next) game.closeGameUi();
  if (next === game.gamePaused) {
    if (next && game.gameMenu && !game.gameMenu.visible) {
      game.gameMenu.show(() => game.setGamePaused(false));
    }
    return;
  }
  game.gamePaused = next;
  if (game.gamePaused) {
    game.world.time.paused = true;
    game.input.clearGamepadHolds();
    game.input.clearAxes();
    game.input.gamepad.disarmTriggers();
    game.gameMenu?.show(() => game.setGamePaused(false));
  } else {
    game.gameMenu?.hide();
    if (game.playing) {
      game.world.time.paused = false;
      game.input.gamepad.disarmTriggers();
      game.input.edges.clear();
    }
  }
}

export function toggleGamePause(game) {
  if (!game.playing) return;
  game.setGamePaused(!game.gamePaused);
}
