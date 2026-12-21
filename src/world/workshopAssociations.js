import { HELLHOUND_ID } from '../vehicle/VehicleEquipment.js';

/**
 * Each workbench belongs to one hangar, and each hangar belongs to one vehicle.
 * A hangar with vehicleId null has no vehicle yet.
 */
export const WORKSHOP_ASSOCIATIONS = Object.freeze([
  Object.freeze({
    hangarId: 'hangar',
    workbenchId: 'hangar-workbench',
    vehicleId: HELLHOUND_ID,
  }),
  Object.freeze({
    hangarId: 'hangar-02',
    workbenchId: 'hangar-02-workbench',
    vehicleId: null,
  }),
  Object.freeze({
    hangarId: 'hangar-03',
    workbenchId: 'hangar-03-workbench',
    vehicleId: null,
  }),
]);

export function associationForWorkbench(workbenchId) {
  return WORKSHOP_ASSOCIATIONS.find((entry) => entry.workbenchId === workbenchId) ?? null;
}

export function associationForHangar(hangarId) {
  return WORKSHOP_ASSOCIATIONS.find((entry) => entry.hangarId === hangarId) ?? null;
}

/** Workbenches that exist in the scene and have an associated vehicle. */
export function activeWorkbenches() {
  return WORKSHOP_ASSOCIATIONS.filter((entry) => entry.vehicleId);
}
