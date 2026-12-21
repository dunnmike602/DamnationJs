import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { distanceFromPlayerToTruck, workshopAccess } from '../workshopAccess.js';

function truckAt(acquired) {
  const object = new Group();
  const model = new Mesh(new BoxGeometry(2, 2, 6), new MeshBasicMaterial());
  model.name = 'hellhound-model';
  object.add(model);
  object.updateMatrixWorld(true);
  return { object, model, isAcquired: acquired, name: 'Hellhound' };
}

function playerAt(x, active = true) {
  return { active, body: { translation: () => ({ x, y: 0, z: 0 }) } };
}

describe('Workshop access', () => {
  it('hides the Workshop before the truck is acquired, including from the workbench', () => {
    const truck = truckAt(false);
    expect(workshopAccess({ truck, player: playerAt(0, false) })).toEqual({ visible: false, editable: false });
    expect(workshopAccess({ truck, player: playerAt(1.5), fromWorkbench: true, truckInWorkbenchGarage: true }))
      .toEqual({ visible: false, editable: false });
  });

  it('shows a read-only Workshop while the player is in the acquired truck', () => {
    expect(workshopAccess({ truck: truckAt(true), player: playerAt(0, false) }))
      .toEqual({ visible: true, editable: false });
  });

  it('shows a read-only Workshop on foot within 3 metres of the acquired truck', () => {
    const truck = truckAt(true);
    // The model extends 1 metre from the centre along X.
    expect(distanceFromPlayerToTruck(playerAt(3.5), truck)).toBeCloseTo(2.5);
    expect(workshopAccess({ truck, player: playerAt(3.5) })).toEqual({ visible: true, editable: false });
    expect(workshopAccess({ truck, player: playerAt(4) })).toEqual({ visible: true, editable: false });
  });

  it('hides the Workshop on foot more than 3 metres from the acquired truck', () => {
    expect(workshopAccess({ truck: truckAt(true), player: playerAt(4.5) }))
      .toEqual({ visible: false, editable: false });
  });

  it('allows changes when the acquired truck is managed from its workbench', () => {
    expect(workshopAccess({
      truck: truckAt(true),
      player: playerAt(20),
      fromWorkbench: true,
      truckInWorkbenchGarage: true,
    })).toEqual({ visible: true, editable: true });
  });
});
