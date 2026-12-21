import * as THREE from 'three';

/** Distance from the player to the truck, in metres, that allows the read-only Workshop on foot. */
export const WORKSHOP_NEAR_TRUCK_METRES = 3;

const playerPoint = new THREE.Vector3();
const closestPoint = new THREE.Vector3();
const truckBox = new THREE.Box3();

/** True after the player has entered the truck for the first time. */
export function truckHasBeenAcquired(truck) {
  return !!truck && truck.isAcquired !== false;
}

/**
 * Distance from the player to the nearest point of the truck model bounds.
 * @returns {number}
 */
export function distanceFromPlayerToTruck(player, truck) {
  if (!player?.body || !truck?.object) return Infinity;
  const at = player.body.translation();
  playerPoint.set(at.x, at.y, at.z);
  if (truck.model) {
    truckBox.setFromObject(truck.model);
    if (!truckBox.isEmpty()) {
      truckBox.clampPoint(playerPoint, closestPoint);
      return playerPoint.distanceTo(closestPoint);
    }
  }
  return playerPoint.distanceTo(truck.object.position);
}

/**
 * Decide whether the Workshop tab is visible for a Field Kit session.
 *
 * Before the first entry into the truck, the Workshop is hidden.
 * Entry from the workbench shows the Workshop and allows changes while the truck is in its hangar.
 * In the truck, or on foot within 3 metres of the truck, the Workshop is visible and read only.
 * In every other circumstance, the Workshop is hidden.
 */
export function workshopAccess({ truck, player, fromWorkbench = false, truckInWorkbenchGarage = false }) {
  if (!truckHasBeenAcquired(truck)) return { visible: false, editable: false };
  if (fromWorkbench) {
    return { visible: true, editable: !!truckInWorkbenchGarage };
  }
  if (player && !player.active) return { visible: true, editable: false };
  const near = distanceFromPlayerToTruck(player, truck) <= WORKSHOP_NEAR_TRUCK_METRES;
  return { visible: near, editable: false };
}
