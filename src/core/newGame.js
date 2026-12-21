import { HELLHOUND_START_FUEL_L, ODOMETER_START_MILES } from '../systems/Fuel.js';
import { applyGameSettings } from '../systems/GameSettings.js';
import { PLAYER_SPAWN } from '../world/fortSable.js';
import { addPlaceableToInventory } from '../systems/ItemCatalog.js';

/** Equipment stored in the Hellhound inventory at the start of a new game. */
export const HELLHOUND_STARTING_ITEMS = ['browning-machine-gun', 'searchlight'];

export function fillHellhoundStartingInventory(inventory) {
  if (!inventory) return;
  inventory.clear();
  for (const id of HELLHOUND_STARTING_ITEMS) addPlaceableToInventory(inventory, id, 1);
}

/**
 * Reset the state and place the player for a new game.
 * The main menu calls it through `Game.beginNewGame`.
 * @param {any} game
 */
export function beginNewGame(game) {
  game.state.clearActiveSlot();
  game.state.beginNewGame();
  game.world.time.resetCampaign();
  game.state.timeSeconds = game.world.time.seconds;
  game.state.calendarDay = 0;
  game.state.odometerMiles = ODOMETER_START_MILES;
  // A new game starts with the dashboard at full size.
  game.state.setGameSettings({ dashSize: 'full' });
  game.hud.setDashSize('full');
  applyGameSettings(game.state.gameSettings);
  // The tank has a fixed size; a new game starts with a full tank.
  game.truck.fuel.fill(HELLHOUND_START_FUEL_L);
  game.state.fuelLitres = HELLHOUND_START_FUEL_L;
  game.truck.fuel.odometerMetres = 0;
  game.truck.odometerMiles = ODOMETER_START_MILES;
  game.truck._wasLowFuel = game.truck.fuel.isLow;
  game.truck.engineOn = false;
  game.truck.isAcquired = false;
  game.refreshMapHideList?.();
  game.truck.setHeadlights(false);
  game.truck.rpm = 0;
  fillHellhoundStartingInventory(game.inventory);
  game.truck.equipment?.clear();
  game.truck.applyEquipmentVisibility?.();
  game.truck.physics.reset();
  game.truck.setGear('P');
  game.truck.sync(1);
  game.state.capture(game.truck, game.inventory);
  game.player.spawnAt(PLAYER_SPAWN);
  game.cameraRig.onFoot = true;
  game.cameraRig.review = 'follow';
  game.cameraRig.mode = 'third';
  game.input.setProfile('onFoot');
  game.hud.setCockpitAvailable(false);
  game.setDisplayMode('exterior');
  game.world.refresh(game.state.position);
  game.resetCampaignWorld();
  game.hud.refreshUnits();
  game.play();
}
