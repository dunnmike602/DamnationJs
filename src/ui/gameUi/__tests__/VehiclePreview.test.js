import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { cloneSceneWithoutUserData } from '../VehiclePreview.js';

describe('Workshop vehicle preview copy', () => {
  it('copies a truck model whose door data refers back to scene objects', () => {
    const model = new Group();
    model.name = 'hellhound';
    const door = new Mesh(new BoxGeometry(1, 1, 0.1), new MeshBasicMaterial());
    door.name = 'DOOR_L';
    door.position.set(1, 2, 3);
    model.add(door);
    door.userData.doorPivot = door;
    model.userData.doors = [{ id: 'DOOR_L' }];

    expect(() => model.clone(true)).toThrow(/circular structure/i);

    const copy = cloneSceneWithoutUserData(model);
    const copiedDoor = copy.getObjectByName('DOOR_L');
    expect(copiedDoor).toBeTruthy();
    expect(copiedDoor.position.toArray()).toEqual([1, 2, 3]);
    expect(copiedDoor.geometry).toBe(door.geometry);
    expect(door.userData.doorPivot).toBe(door);
    expect(model.userData.doors).toEqual([{ id: 'DOOR_L' }]);
  });
});
