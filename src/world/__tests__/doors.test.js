import { Group, Object3D } from 'three';
import { expect, it } from 'vitest';
import { DoorState, applyDoorProtocol, doorsAnimating, setDoorState, updateDoors } from '../doors.js';

it('swings WHOLE_LEFT_DOOR as DOOR_L and finishes the animation', () => {
  const model = new Group();
  const whole = new Group();
  whole.name = 'WHOLE_LEFT_DOOR';
  whole.userData.swingHinge = { position: [0, 0, 0], openSign: -1, duration: 0.8 };
  const panel = new Object3D();
  panel.name = 'DOOR_L';
  const glass = new Object3D();
  glass.name = 'WINDOW_L';
  whole.add(panel, glass);
  model.add(whole);

  applyDoorProtocol(model, [{ id: 'DOOR_L', state: DoorState.UnlockedClosed }]);
  expect(panel.parent).toBe(whole);
  expect(glass.parent).toBe(whole);
  expect(whole.userData.doorPivot.name).toBe('DOOR_L_HINGE');

  setDoorState(model, 'DOOR_L', DoorState.Open, true);
  expect(panel.userData.doorAnimate).toBeFalsy();
  expect(doorsAnimating(model)).toBe(true);

  updateDoors(model, 0.8);
  expect(doorsAnimating(model)).toBe(false);
  expect(whole.userData.doorAngle).toBeCloseTo(-Math.PI / 2);
  expect(glass.parent).toBe(whole);
});
