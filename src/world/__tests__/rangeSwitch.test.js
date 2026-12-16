import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bindRangeSwitch, pickRangeButton } from '../rangeSwitch.js';

function button(name) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  mesh.name = name;
  return mesh;
}

function makeScene() {
  const root = new THREE.Group();
  const range = new THREE.Group();
  range.name = 'range-switch';
  range.add(button('BUTTON_1'), button('BUTTON_2'));
  range.children[0].position.set(-2, 0, 0);
  range.children[1].position.set(2, 0, 0);
  bindRangeSwitch(range);
  root.add(range);
  root.updateMatrixWorld(true);
  return { root, range };
}

function rayAt(x) {
  const raycaster = new THREE.Raycaster();
  raycaster.set(new THREE.Vector3(x, 0, 10), new THREE.Vector3(0, 0, -1));
  return raycaster;
}

describe('pickRangeButton', () => {
  it('finds the reset and start buttons', () => {
    const { root } = makeScene();
    expect(pickRangeButton(rayAt(-2), root)).toBe('reset');
    expect(pickRangeButton(rayAt(2), root)).toBe('start');
    expect(pickRangeButton(rayAt(0), root)).toBeNull();
  });

  it('does not search the scene again on later picks', () => {
    const { root } = makeScene();
    let searches = 0;
    const original = root.getObjectByName.bind(root);
    root.getObjectByName = (name) => {
      searches += 1;
      return original(name);
    };
    pickRangeButton(rayAt(2), root);
    pickRangeButton(rayAt(2), root);
    pickRangeButton(rayAt(-2), root);
    expect(searches).toBe(1);
  });

  it('finds the switch again after it is removed and added back', () => {
    const { root, range } = makeScene();
    expect(pickRangeButton(rayAt(2), root)).toBe('start');
    root.remove(range);
    expect(pickRangeButton(rayAt(2), root)).toBeNull();
    root.add(range);
    root.updateMatrixWorld(true);
    // A missing switch is retried after a short delay, so a re-added switch can take up to 1 s.
    const deadline = performance.now() + 1500;
    let found = null;
    while (!found && performance.now() < deadline) {
      found = pickRangeButton(rayAt(2), root);
    }
    expect(found).toBe('start');
  });
});
