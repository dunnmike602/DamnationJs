import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  LABEL_APPROACH,
  PlaceLabels,
  TRUCK_LABEL_ID,
  TRUCK_LABEL_RANGE,
  distanceToPlace,
} from '../PlaceLabels.js';

describe('distanceToPlace', () => {
  const place = { x: 100, z: 200, hx: 10, hz: 5 };

  it('is zero inside the box', () => {
    expect(distanceToPlace(100, 200, place)).toBe(0);
    expect(distanceToPlace(109, 204, place)).toBe(0);
  });

  it('measures from the edge of the box', () => {
    expect(distanceToPlace(130, 200, place)).toBe(20);
    expect(distanceToPlace(100, 175, place)).toBe(20);
  });

  it('measures from the corner on a diagonal', () => {
    expect(distanceToPlace(113, 209, place)).toBeCloseTo(5);
  });

  it('treats a missing half size as zero', () => {
    expect(distanceToPlace(103, 204, { x: 100, z: 200 })).toBe(5);
    expect(distanceToPlace(103, 204, { x: 100, z: 200, hx: Number.NaN, hz: undefined })).toBe(5);
  });
});

function makeLabels({ onFoot = true } = {}) {
  const truckObject = new THREE.Object3D();
  const model = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 6), new THREE.MeshBasicMaterial());
  truckObject.add(model);
  truckObject.position.set(500, 0, 500);
  truckObject.updateMatrixWorld(true);
  const player = { active: onFoot, at: { x: 0, y: 0, z: 0 }, body: null };
  player.body = { translation: () => player.at };
  const truck = { object: truckObject, model, label: 'Hellhound', name: 'Truck' };
  const state = { discoverLocation: vi.fn() };
  const hud = { flash: vi.fn() };
  const places = [
    { id: 'camp', label: 'Camp Alpha', x: 100, y: 3, z: 0, hx: 4, hz: 4 },
    { id: 'tower', label: 'Tower', x: -100, z: 0 },
  ];
  const labels = new PlaceLabels({ player, truck, state, hud, places: () => places });
  return { labels, player, truck, state, hud, places };
}

describe('PlaceLabels places', () => {
  it('names a place once when the player comes near and marks it as discovered', () => {
    const { labels, player, state, hud } = makeLabels();
    player.at = { x: 100 - 4 - LABEL_APPROACH + 1, y: 0, z: 0 };
    labels.update();
    expect(state.discoverLocation).toHaveBeenCalledWith('camp');
    expect(hud.flash).toHaveBeenCalledTimes(1);
    expect(hud.flash.mock.calls[0][0]).toBe('Camp Alpha');
    expect(hud.flash.mock.calls[0][1].toArray()).toEqual([100, 3, 0]);
    labels.update();
    labels.update();
    expect(hud.flash).toHaveBeenCalledTimes(1);
    expect(labels.near.has('camp')).toBe(true);
  });

  it('names a place again after the player went away and came back', () => {
    const { labels, player, hud } = makeLabels();
    player.at = { x: 100, y: 0, z: 0 };
    labels.update();
    player.at = { x: 0, y: 0, z: 0 };
    labels.update();
    expect(labels.near.has('camp')).toBe(false);
    player.at = { x: 100, y: 0, z: 0 };
    labels.update();
    expect(hud.flash).toHaveBeenCalledTimes(2);
  });

  it('does not name a place that is further than the approach distance', () => {
    const { labels, player, hud } = makeLabels();
    player.at = { x: 100 - 4 - LABEL_APPROACH - 1, y: 0, z: 0 };
    labels.update();
    expect(hud.flash).not.toHaveBeenCalled();
  });

  it('uses a height of zero for a place without a height', () => {
    const { labels, player, hud } = makeLabels();
    player.at = { x: -100, y: 0, z: 0 };
    labels.update();
    expect(hud.flash.mock.calls[0][1].y).toBe(0);
  });

  it('uses the truck position when the player is not on foot', () => {
    const { labels, truck, state } = makeLabels({ onFoot: false });
    truck.object.position.set(100, 0, 0);
    labels.update();
    expect(state.discoverLocation).toHaveBeenCalledWith('camp');
  });

  it('uses the truck position when the player has no body', () => {
    const { labels, player, truck, state } = makeLabels();
    player.body = null;
    truck.object.position.set(-100, 0, 0);
    labels.update();
    expect(state.discoverLocation).toHaveBeenCalledWith('tower');
  });
});

describe('PlaceLabels truck', () => {
  it('names the truck once when the player is within range of the hull', () => {
    const { labels, player, hud } = makeLabels();
    player.at = { x: 500, y: 0, z: 500 + 3 + TRUCK_LABEL_RANGE - 0.5 };
    labels.update();
    expect(hud.flash).toHaveBeenCalledTimes(1);
    expect(hud.flash.mock.calls[0][0]).toBe('Hellhound');
    expect(hud.flash.mock.calls[0][1].toArray()).toEqual([500, 0, 500]);
    expect(labels.near.has(TRUCK_LABEL_ID)).toBe(true);
    labels.update();
    expect(hud.flash).toHaveBeenCalledTimes(1);
  });

  it('forgets the truck when the player leaves its range', () => {
    const { labels, player } = makeLabels();
    player.at = { x: 500, y: 0, z: 500 };
    labels.update();
    expect(labels.near.has(TRUCK_LABEL_ID)).toBe(true);
    player.at = { x: 500, y: 0, z: 500 + 3 + TRUCK_LABEL_RANGE + 1 };
    labels.update();
    expect(labels.near.has(TRUCK_LABEL_ID)).toBe(false);
  });

  it('does not name the truck for a driver, and it forgets the truck', () => {
    const { labels, hud } = makeLabels({ onFoot: false });
    labels.near.add(TRUCK_LABEL_ID);
    labels.update();
    expect(labels.near.has(TRUCK_LABEL_ID)).toBe(false);
    expect(hud.flash).not.toHaveBeenCalled();
  });

  it('uses the name or a default when the truck has no label', () => {
    const named = makeLabels();
    named.truck.label = '';
    named.player.at = { x: 500, y: 0, z: 500 };
    named.labels.update();
    expect(named.hud.flash.mock.calls[0][0]).toBe('Truck');

    const bare = makeLabels();
    bare.truck.label = '';
    bare.truck.name = '';
    bare.player.at = { x: 500, y: 0, z: 500 };
    bare.labels.update();
    expect(bare.hud.flash.mock.calls[0][0]).toBe('Vehicle');
  });

  it('does not name a truck without a model', () => {
    const { labels, player, truck, hud } = makeLabels();
    truck.model = null;
    player.at = { x: 500, y: 0, z: 500 };
    labels.update();
    expect(hud.flash).not.toHaveBeenCalled();
  });
});
