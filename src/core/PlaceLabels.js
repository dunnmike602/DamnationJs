import * as THREE from 'three';
import { discoverablePlaces } from '../systems/map/MapCatalog.js';

/** Distance (metres) from the edge of a place where its name shows. */
export const LABEL_APPROACH = 18;
/** On-foot distance (metres) to the truck hull where the name of the truck shows. */
export const TRUCK_LABEL_RANGE = 3;
export const TRUCK_LABEL_ID = 'vehicle-hellhound';

/**
 * Distance from a point to the box of a place, on the ground plane.
 * The distance is zero inside the box.
 * @param {number} x
 * @param {number} z
 * @param {{ x: number, z: number, hx?: number, hz?: number }} place
 */
export function distanceToPlace(x, z, place) {
  const hx = Number.isFinite(place.hx) ? place.hx : 0;
  const hz = Number.isFinite(place.hz) ? place.hz : 0;
  const dx = Math.max(Math.abs(x - place.x) - hx, 0);
  const dz = Math.max(Math.abs(z - place.z) - hz, 0);
  return Math.hypot(dx, dz);
}

/**
 * The name of a place or of the truck shows once when the actor comes near.
 * A place is also marked as discovered.
 *
 * @typedef {object} PlaceLabelsDeps
 * @property {any} player
 * @property {any} truck
 * @property {any} state  World state: `discoverLocation(id)`.
 * @property {any} hud  `flash(text, worldPoint)`.
 * @property {() => Array<{ id: string, label: string, x: number, y?: number, z: number, hx?: number, hz?: number }>} [places]
 */
export class PlaceLabels {
  /**
   * @param {PlaceLabelsDeps} deps
   */
  constructor(deps) {
    this.deps = deps;
    /** Ids of the places and of the truck that the actor is near now. */
    this.near = new Set();
    this.labelPoint = new THREE.Vector3();
    this.point = new THREE.Vector3();
    this.closest = new THREE.Vector3();
    this.box = new THREE.Box3();
  }

  update() {
    const { player, truck, state, hud } = this.deps;
    const places = this.deps.places ?? discoverablePlaces;
    let x;
    let z;
    if (player.active && player.body) {
      const at = player.body.translation();
      x = at.x;
      z = at.z;
    } else {
      x = truck.object.position.x;
      z = truck.object.position.z;
    }
    for (const place of places()) {
      const near = distanceToPlace(x, z, place) < LABEL_APPROACH;
      if (near && !this.near.has(place.id)) {
        this.near.add(place.id);
        state.discoverLocation(place.id);
        this.labelPoint.set(place.x, place.y ?? 0, place.z);
        hud.flash(place.label, this.labelPoint);
      } else if (!near) {
        this.near.delete(place.id);
      }
    }

    // On foot only: name the Hellhound within 3 m of the hull.
    if (player.active && player.body && truck.model) {
      const at = player.body.translation();
      this.point.set(at.x, at.y, at.z);
      this.box.setFromObject(truck.model);
      this.box.clampPoint(this.point, this.closest);
      const nearTruck = this.point.distanceTo(this.closest) < TRUCK_LABEL_RANGE;
      if (nearTruck && !this.near.has(TRUCK_LABEL_ID)) {
        this.near.add(TRUCK_LABEL_ID);
        this.box.getCenter(this.labelPoint);
        hud.flash(truck.label || truck.name || 'Vehicle', this.labelPoint);
      } else if (!nearTruck) {
        this.near.delete(TRUCK_LABEL_ID);
      }
    } else {
      this.near.delete(TRUCK_LABEL_ID);
    }
  }
}
