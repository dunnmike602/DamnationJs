import { describe, expect, it } from 'vitest';
import {
  WORKSHOP_ASSOCIATIONS,
  activeWorkbenches,
  associationForHangar,
  associationForWorkbench,
} from '../workshopAssociations.js';

describe('workshop associations', () => {
  it('links hangar 1 and its workbench to the Hellhound', () => {
    expect(associationForWorkbench('hangar-workbench')).toMatchObject({
      hangarId: 'hangar',
      vehicleId: 'hellhound',
    });
    expect(associationForHangar('hangar')?.vehicleId).toBe('hellhound');
  });

  it('has entries for hangar 2 and hangar 3 without an assigned vehicle', () => {
    expect(associationForHangar('hangar-02')).toMatchObject({ vehicleId: null });
    expect(associationForHangar('hangar-03')).toMatchObject({ vehicleId: null });
    expect(WORKSHOP_ASSOCIATIONS).toHaveLength(3);
    expect(activeWorkbenches().map((entry) => entry.workbenchId)).toEqual(['hangar-workbench']);
  });
});
