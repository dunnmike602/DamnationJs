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

/** Retry delay when no switch was found (the scene may still be loading). */
const TARGET_RETRY_MS = 1000;
/** @type {WeakMap<object, { switchRoot: object, targets: object[] } | { switchRoot: null, at: number }>} */
const rangeTargetCache = new WeakMap();

function isUnder(object, root) {
  for (let node = object; node; node = node.parent) {
    if (node === root) return true;
  }
  return false;
}

/**
 * Range switch root and button meshes under `root`. Cached so a probe does not search the scene.
 * @returns {{ switchRoot: object, targets: object[] } | null}
 */
function rangeButtonTargets(root) {
  const now = performance.now();
  const cached = rangeTargetCache.get(root);
  if (cached) {
    if (cached.switchRoot) {
      if (isUnder(cached.switchRoot, root)) return cached;
    } else if (now - cached.at < TARGET_RETRY_MS) {
      return null;
    }
  }
  const switchRoot = root.getObjectByName('range-switch');
  const targets = switchRoot
    ? [namedPart(switchRoot, 'BUTTON_1'), namedPart(switchRoot, 'BUTTON_2')].filter(Boolean)
    : [];
  if (!switchRoot || !targets.length) {
    rangeTargetCache.set(root, { switchRoot: null, at: now });
    return null;
  }
  const entry = { switchRoot, targets };
  rangeTargetCache.set(root, entry);
  return entry;
}

/**
 * Pick only the painted button meshes (exact mesh bounds, no soft radius).
 * @returns {'reset'|'start'|null}
 */
export function pickRangeButton(raycaster, root) {
  if (!root) return null;
  const found = rangeButtonTargets(root);
  if (!found) return null;
  const { switchRoot, targets } = found;

  const hits = raycaster.intersectObjects(targets, true);
  for (const hit of hits) {
    if (!isUnder(hit.object, switchRoot)) continue;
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
