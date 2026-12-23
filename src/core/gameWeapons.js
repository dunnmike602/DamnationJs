/* The active weapon and the input of the truck. */

import { audioMixer } from '../audio/AudioMixer.js';

export function activeCombatant(game) {
  return game.player.active ? game.player.combatant : game.truck.combatant;
}

export function cycleActiveWeapon(game, delta) {
  const combatant = game.activeCombatant();
  if (!combatant) return;
  // An uninstalled truck gun stays on the combatant for ammo, but it is not selectable.
  if (!game.player.active && !combatant.selectedWeapon) return;
  combatant.cycleWeapon(delta);
}

export function reloadActiveWeapon(game) {
  const weapon = game.activeCombatant()?.selectedWeapon;
  if (!weapon) return;
  weapon.reload();
}

/** On-foot fire gate: ammo + empty sound; no separate ammo logic. */
export function firePlayerWeapon(game) {
  const weapon = game.player.combatant.selectedWeapon;
  if (!weapon) return;
  if (!weapon.canFire()) {
    game.truck.gun?.playEmptyClick(weapon.emptyAmmoSound);
    return;
  }
  weapon.tryConsume(1);
  game.input.vibrate(28, 0.25, 0.12);
}

export function commandTruck(game, action) {
  if (!game.playing || game.player.active) return;
  action();
}

/**
 * Fire one truck weapon slot. A missing gun flashes instead of firing.
 * @param {import('./Game.js').Game} game
 * @param {'weapon-1' | 'weapon-2'} slotId
 */
export function fireTruckWeapon(game, slotId) {
  if (game.truck.fire(slotId) === false) {
    game.hud.flash('NO WEAPON INSTALLED');
    return;
  }
  game.input.vibrate(35, 0.4, 0.2);
}

/** Set the engine from the rocker, or toggle it when no state is specified. */
export function setTruckEngine(game, on = !game.truck.engineOn) {
  const { truck, hud } = game;
  if (!!truck.engineOn === on) return;
  const changed = truck.toggleEngine();
  if (changed === false && truck.fuel.isEmpty) hud.flash('Out of fuel');
}

/** Apply a driver gear selection and report a rejected Park request. */
export function selectTruckGear(game, gear) {
  const { truck, hud } = game;
  if (truck.setGear(gear) === false) {
    if (gear === 'P') {
      hud.flash('Stop the truck before selecting Park.');
      audioMixer.playWarningBeep();
    }
    return;
  }
  hud.setGearLamp(truck.gear);
}

/** Cruise can start only when the engine and a drive gear are engaged. */
export function setTruckCruise(game, on) {
  const { truck } = game;
  const active = truck.physics.cruise != null;
  const requested = on ?? !active;
  if (requested === active) return;
  if (requested && (!truck.engineOn || (truck.gear !== 'D' && truck.gear !== 'R'))) return;
  truck.physics.toggleCruise();
}

export function driveInput(game) {
  const input = game.input.read();
  input.engine = game.truck.engineOn;
  input.gear = game.truck.gear;
  input.handbrake = game.truck.gear === 'P';
  input.loadSpeedFactor = game.truck.loadSpeedFactor();
  input.loadAccelFactor = game.truck.loadAccelFactor();
  input.loadBrakeFactor = game.truck.loadBrakeFactor();
  input.loadFuelMultiplier = game.truck.loadFuelMultiplier();
  if (!game.player.active) return input;
  input.accelerate = false;
  input.brake = false;
  input.reverse = false;
  input.left = false;
  input.right = false;
  input.steer = 0;
  input.throttle = 0;
  input.brakeAxis = 0;
  // Unmanned: keep Park brake if left in P; otherwise free-roll / coast.
  input.handbrake = game.truck.gear === 'P';
  return input;
}
