/**
 * Engine state and gear of the truck after a load.
 * Call it with the fuel that was restored from the save, not with the fuel of the live game.
 *
 * @param {{ engineOn?: boolean, gear?: string }} saved  Values from the save.
 * @param {boolean} fuelEmpty  True when the restored tank is empty.
 * @returns {{ engineOn: boolean, gear: 'P' | 'R' | 'N' | 'D' }}
 */
export function loadedPowerState(saved, fuelEmpty) {
  const engineOn = !!saved.engineOn && !fuelEmpty;
  const gear = saved.gear === 'P' || saved.gear === 'R' || saved.gear === 'N' || saved.gear === 'D'
    ? saved.gear
    : 'P';
  // An engine-off truck can be coasting in Neutral. Do not invent Park on load.
  return { engineOn, gear: engineOn || gear === 'N' ? gear : 'P' };
}
