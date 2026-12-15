import { MeshBasicMaterial } from 'three';

/** Paint BUTTON_1 red / BUTTON_2 blue so lighting cannot wash them out. */
export function bindRangeSwitch(object) {
  const red = namedPart(object, 'BUTTON_1');
  const blue = namedPart(object, 'BUTTON_2');
  if (red) {
    red.userData.rangeButton = 'reset';
    paintButton(red, 0xff1a1a);
  }
  if (blue) {
    blue.userData.rangeButton = 'start';
    paintButton(blue, 0x1a6bff);
  }
  object.userData.rangeSwitch = true;
}

function paintButton(part, hex) {
  part.traverse((child) => {
    if (!child.isMesh) return;
    const mat = new MeshBasicMaterial({
      color: hex,
      toneMapped: false,
    });
    if (child.material && !Array.isArray(child.material)) child.material.dispose?.();
    child.material = mat;
    child.userData.rangeButton = part.userData.rangeButton;
  });
}

/**
 * Pick only the painted button meshes (exact mesh bounds, no soft radius).
 * @returns {'reset'|'start'|null}
 */
export function pickRangeButton(raycaster, root) {
  if (!root) return null;
  const switchRoot = root.getObjectByName('range-switch');
  if (!switchRoot) return null;

  const red = namedPart(switchRoot, 'BUTTON_1');
  const blue = namedPart(switchRoot, 'BUTTON_2');
  const targets = [red, blue].filter(Boolean);
  if (!targets.length) return null;

  const hits = raycaster.intersectObjects(targets, true);
  for (const hit of hits) {
    let node = hit.object;
    while (node) {
      if (node.userData.rangeButton) return node.userData.rangeButton;
      if (node.name === 'BUTTON_1') return 'reset';
      if (node.name === 'BUTTON_2') return 'start';
      if (node === switchRoot) break;
      node = node.parent;
    }
  }
  return null;
}

function namedPart(root, name) {
  let found = null;
  root.traverse((child) => {
    if (!found && child.name === name) found = child;
  });
  return found;
}
