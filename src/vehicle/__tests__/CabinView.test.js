import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { CABIN_VIEW, CabinView } from '../CabinView.js';

function setup({ extraMarker = false, wall = false } = {}) {
  const object = new Group();
  object.rotation.y = Math.PI / 3;
  const interiorModel = new Group();
  interiorModel.scale.setScalar(3);
  object.add(interiorModel);
  const driver = new Group();
  driver.name = 'POV_1';
  const passenger = new Group();
  passenger.name = 'POV_2';
  passenger.position.x = -0.5;
  interiorModel.add(driver, passenger);
  const pov3 = new Group();
  pov3.name = 'POV_3';
  pov3.position.set(0.2, 0.1, -0.3);
  pov3.rotation.x = Math.PI / 6;
  if (extraMarker) interiorModel.add(pov3);
  if (wall) {
    const trim = new Mesh(new BoxGeometry(0.1, 1, 1), new MeshBasicMaterial());
    trim.position.x = 0.1;
    trim.layers.set(1);
    interiorModel.add(trim);
  }
  const cabin = new CabinView();
  cabin.mount({ object, interiorModel });
  const rig = { camera: new PerspectiveCamera(), look: new Vector3() };
  cabin.activate(rig);
  cabin.update(rig, 0, true);
  return { cabin, passenger, pov3, object, rig };
}

it('uses POV_2 for the right window even when POV_3 exists, and preserves the saved passenger view', () => {
  const { cabin, passenger, object } = setup({ extraMarker: true });
  cabin.restoreState({ viewId: 2, zoom: 0, preference: true });
  expect(cabin.currentSeat().node).toBe(passenger);
  expect(cabin.handleKeys({ consume: (code) => code === 'Numpad4' })).toBe(true);
  expect(cabin.currentSeat().node).toBe(passenger);
  expect(cabin.toPos.distanceTo(passenger.getWorldPosition(new Vector3()))).toBeLessThan(1e-6);
  const right = new Vector3(-1, 0, 0).transformDirection(object.matrixWorld);
  expect(cabin.toDirection.distanceTo(right)).toBeLessThan(1e-6);
});

it('uses the position and direction of POV_3 for key 5 and its numpad alias', () => {
  const { cabin, pov3 } = setup({ extraMarker: true });
  const position = pov3.getWorldPosition(new Vector3());
  const direction = pov3.getWorldDirection(new Vector3());
  for (const key of ['Digit5', 'Numpad5']) {
    cabin.select(1, true);
    expect(cabin.handleKeys({ consume: (code) => code === key })).toBe(true);
    expect(cabin.currentSeat().node).toBe(pov3);
    expect(cabin.toPos.distanceTo(position)).toBeLessThan(1e-6);
    expect(cabin.toDirection.distanceTo(direction)).toBeLessThan(1e-6);
  }
});

it('keeps the active view on older cabin models without POV_3', () => {
  const { cabin } = setup();
  expect(cabin.handleKeys({ consume: (code) => code === 'Digit5' })).toBe(false);
  cabin.restoreState({ viewId: 5, zoom: 0, preference: true });
  expect(cabin.viewId).toBe(1);
});

it('cycles the three driver views once per deflection when the console view is missing', () => {
  const { cabin, passenger, rig } = setup();
  const push = (x, y = 0) => cabin.handleStick(x, y, 1 / 60, rig.camera);
  push(0.4);
  expect(cabin.viewId).toBe(1);
  push(-0.9);
  expect(cabin.viewId).toBe(3);
  push(-0.35);
  push(-0.9);
  expect(cabin.viewId).toBe(3);
  push(0);
  push(-1);
  expect(cabin.viewId).toBe(4);
  expect(cabin.currentSeat().node).toBe(passenger);
  push(0);
  push(-1);
  expect(cabin.viewId).toBe(1);
  cabin.select(2, true);
  push(0);
  push(1);
  expect(cabin.viewId).toBe(4);
  push(0);
  push(1);
  expect(cabin.viewId).toBe(3);
  push(0);
  push(1);
  expect(cabin.viewId).toBe(1);
});

it('sweeps through the console view in both directions when POV_3 is present', () => {
  const { cabin, pov3, rig } = setup({ extraMarker: true });
  const push = (x) => cabin.handleStick(x, 0, 1 / 60, rig.camera);
  const sweep = (direction) => Array.from({ length: 4 }, () => {
    push(0);
    push(direction);
    if (cabin.viewId === 5) expect(cabin.currentSeat().node).toBe(pov3);
    return cabin.viewId;
  });
  expect(sweep(1)).toEqual([4, 5, 3, 1]);
  expect(sweep(-1)).toEqual([3, 5, 4, 1]);
});

it('zooms with the vertical stick, respects each view limit, and stays inside the cabin', () => {
  const { cabin, rig } = setup({ wall: true });
  const zoom = (y, dt, x = 0) => cabin.handleStick(x, y, dt, rig.camera);
  zoom(-1, 0.1, 0.6);
  expect(cabin.viewId).toBe(1);
  expect(cabin.zoom).toBeCloseTo(CABIN_VIEW.zoom.stickRate * 0.1);
  zoom(-1, 2);
  expect(cabin.zoom).toBe(CABIN_VIEW.zoom.max);
  zoom(1, 2);
  expect(cabin.zoom).toBe(CABIN_VIEW.zoom.min);

  cabin.select(3, true);
  cabin.resetZoom();
  zoom(-1, 1);
  expect(cabin.zoom).toBe(0);
  cabin.select(4, true);
  cabin.adjustZoom(0.08);
  cabin.resetView(rig.camera);
  expect(cabin.viewId).toBe(cabin.entryViewId);
  expect(cabin.zoom).toBe(cabin.entryZoom);
  cabin.deactivate();
  zoom(1, 1);
  expect(cabin.zoom).toBe(0);
});

it('returns to the view that was active when the cockpit was entered', () => {
  const { cabin, rig } = setup();
  cabin.select(3, true);
  cabin.adjustZoom(0.08);
  cabin.deactivate();
  cabin.activate(rig);
  expect(cabin.viewId).toBe(3);
  expect(cabin.entryViewId).toBe(3);
  cabin.select(4, false, rig.camera);
  cabin.adjustZoom(0.04);
  cabin.resetView(rig.camera);
  expect(cabin.viewId).toBe(3);
  expect(cabin.zoom).toBeCloseTo(0.08);
});

it('keeps a valid aim during a transition between opposite window views', () => {
  const { cabin, rig } = setup();
  cabin.select(3, true);
  cabin.update(rig, 0, true);
  cabin.select(4, false, rig.camera);
  cabin.update(rig, CABIN_VIEW.transition / 2);
  expect(rig.look.distanceTo(rig.camera.position)).toBeCloseTo(CABIN_VIEW.lookAhead);
  cabin.update(rig, CABIN_VIEW.transition / 2);
  expect(rig.camera.getWorldDirection(new Vector3()).distanceTo(cabin.toDirection)).toBeLessThan(1e-6);
});
