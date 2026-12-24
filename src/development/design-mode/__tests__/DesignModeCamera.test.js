import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignModeManager } from '../DesignModeManager.js';
import { BASE_OFFSET } from '../../../world/fortSableScale.js';

vi.mock('../DeveloperOverlay.js', () => ({
  DeveloperOverlay: class {
    viewport = {
      style: {},
      addEventListener() {},
      removeEventListener() {},
      focus() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1600, height: 900 }),
      ownerDocument: {
        addEventListener() {},
        removeEventListener() {},
      },
    };
    root = { addEventListener() {} };
    setTimeOfDay() {}
    show() {}
    resize() {}
    hide() {}
    closeMenu() {}
    closePanel() {}
    message() {}
    updateSelection() {}
    dispose() {}
  },
}));

function inputState() {
  return {
    keys: new Set(),
    held: new Set(),
    edges: new Set(),
    released: new Set(),
    clearGamepadHolds() {},
    clearAxes() {},
    clearPadCombatActions() {},
    gamepad: { disarmTriggers() {}, syncEdges() {} },
  };
}

function enterWith(camera) {
  const game = {
    scene: new Scene(),
    cameraRig: { camera, pointers: new Map() },
    input: inputState(),
    container: {},
    world: { time: { hour: 12 } },
    renderer: { renderer: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1600, height: 900 }) } } },
  };
  const mode = new DesignModeManager(game, { suspendHeldKeys() {}, cameraMovement: { clear() {} }, dispose() {} });
  mode.enter();
  return mode;
}

beforeEach(() => {
  vi.stubGlobal('document', { exitPointerLock() {} });
});

describe('Design Mode camera on entry', () => {
  const views = [
    ['on foot', (camera) => {
      camera.position.set(10, 6, 20);
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 2, 0);
    }],
    ['top view', (camera) => {
      camera.position.set(0, 344, 0);
      camera.up.set(0, 0, 1);
      camera.lookAt(0, 4, 0);
    }],
    ['looking straight down', (camera) => {
      camera.position.set(4, 30, -8);
      camera.up.set(0, 1, 0);
      camera.lookAt(4, 0, -8);
    }],
    ['side cockpit view', (camera) => {
      camera.position.set(-60, 6, 4);
      camera.up.set(0, 1, 0);
      camera.lookAt(-60, 6, 20);
    }],
    ['rolled view', (camera) => {
      camera.position.set(2, 3, 4);
      camera.rotation.set(0.2, 0.4, 0.35, 'YXZ');
    }],
  ];

  it.each(views)('keeps the position and direction of the %s', (_name, place) => {
    const camera = new PerspectiveCamera(60, 1.7777777777777777, 0.15, 2000);
    place(camera);
    camera.updateMatrixWorld(true);
    const position = camera.getWorldPosition(new Vector3());
    const quaternion = camera.getWorldQuaternion(camera.quaternion.clone());
    const direction = camera.getWorldDirection(new Vector3());
    const up = new Vector3(0, 1, 0).applyQuaternion(quaternion);

    const mode = enterWith(camera);
    try {
      mode.camera.updateMatrixWorld(true);
      expect(mode.camera.getWorldPosition(new Vector3()).distanceTo(position)).toBeLessThan(1e-9);
      expect(mode.camera.getWorldDirection(new Vector3()).distanceTo(direction)).toBeLessThan(1e-9);
      expect(new Vector3(0, 1, 0).applyQuaternion(mode.camera.quaternion).distanceTo(up)).toBeLessThan(1e-9);
      expect(mode.camera.quaternion.angleTo(quaternion)).toBeLessThan(1e-7);
      expect(mode.camera.fov).toBe(camera.fov);
    } finally {
      mode.exit();
      mode.dispose();
    }
  });
});

describe('Design Mode camera review', () => {
  it('cycles B through the top and angled overviews, then restores the design view', () => {
    const camera = new PerspectiveCamera(60, 1.7777777777777777, 0.15, 2000);
    camera.position.set(10, 6, 20);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld(true);
    const mode = enterWith(camera);
    const start = mode.camera.position.clone();
    try {
      mode.handleKey({ code: 'KeyB', target: mode.overlay.viewport });
      expect(mode.review).toBe('top');
      expect(mode.camera.position.distanceTo(new Vector3(BASE_OFFSET.x, 344, BASE_OFFSET.z))).toBeLessThan(0.01);

      mode.handleKey({ code: 'KeyB', target: mode.overlay.viewport });
      expect(mode.review).toBe('iso');
      expect(mode.camera.position.distanceTo(new Vector3(BASE_OFFSET.x + 168, 148, BASE_OFFSET.z - 196))).toBeLessThan(0.01);

      mode.handleKey({ code: 'KeyB', target: mode.overlay.viewport });
      expect(mode.review).toBe('follow');
      expect(mode.camera.position.distanceTo(start)).toBeLessThan(0.01);
    } finally {
      mode.exit();
      mode.dispose();
    }
  });

  it('resets the truck with the Reset Vehicle key', () => {
    const camera = new PerspectiveCamera(60, 1.7777777777777777, 0.15, 2000);
    camera.position.set(10, 6, 20);
    camera.lookAt(0, 2, 0);
    const mode = enterWith(camera);
    const reset = vi.fn();
    const sync = vi.fn();
    mode.game.truck = { physics: { reset }, sync };
    mode.game.state = { districtId: 'somewhere' };
    try {
      expect(mode.handleKey({ code: 'KeyR', target: mode.overlay.viewport })).toBe(true);
      expect(reset).toHaveBeenCalledOnce();
      expect(sync).toHaveBeenCalledWith(1);
      expect(mode.game.state.districtId).toBe('fort-sable');
    } finally {
      mode.exit();
      mode.dispose();
    }
  });
});
