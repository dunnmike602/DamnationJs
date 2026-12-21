import { describe, expect, it } from 'vitest';
import { VehicleEquipment } from '../../vehicle/VehicleEquipment.js';
import { WorldState } from '../WorldState.js';

describe('vehicle equipment saving', () => {
  it('saves installed equipment with the vehicle ID and slot IDs', () => {
    const equipment = new VehicleEquipment();
    equipment.applySlots({ 'weapon-2': 'browning-machine-gun', 'equipment-2': 'searchlight' });
    const state = new WorldState();
    state.capture({
      equipment,
      physics: { currPos: { x: 0, y: 0, z: 0 }, currQuat: { x: 0, y: 0, z: 0, w: 1 } },
    });
    const saved = JSON.parse(JSON.stringify(state.toJSON()));
    expect(saved.vehicleEquipment).toEqual({
      vehicleId: 'hellhound',
      slots: {
        'weapon-1': null,
        'weapon-2': 'browning-machine-gun',
        'equipment-1': null,
        'equipment-2': 'searchlight',
      },
    });

    const loaded = new WorldState();
    expect(loaded.applyJSON(saved)).toBe(true);
    expect(loaded.vehicleEquipment).toEqual(saved.vehicleEquipment);
  });

  it('marks a save without equipment data as an older save', () => {
    const state = new WorldState();
    const saved = JSON.parse(JSON.stringify(state.toJSON()));
    delete saved.vehicleEquipment;
    const loaded = new WorldState();
    expect(loaded.applyJSON(saved)).toBe(true);
    expect(loaded.vehicleEquipment).toBeNull();
  });
});
