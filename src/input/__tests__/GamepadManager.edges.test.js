import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GamepadManager } from '../GamepadManager.js';
import { BUTTON } from '../bindings.js';
import { DEFAULT_PAD_BINDINGS } from '../PadBindings.js';
import { setActivePadBindings } from '../PadBindingsRuntime.js';
import { installFakeDom } from '../../core/__tests__/helpers/fakeDom.js';
import { tickMenu } from '../../core/gameTick.js';

let dom;
let pad;

function makePad(held = []) {
  return {
    index: 0,
    id: 'Test Pad (STANDARD GAMEPAD)',
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, (_, i) => ({
      pressed: held.includes(i),
      value: held.includes(i) ? 1 : 0,
    })),
  };
}

beforeEach(() => {
  dom = installFakeDom();
  pad = makePad();
  setActivePadBindings({ ...DEFAULT_PAD_BINDINGS }, { persist: false });
  vi.stubGlobal('navigator', { getGamepads: () => [pad] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  dom.restore();
});

describe('GamepadManager button edges', () => {
  it('reports a jump edge for a new Square press', () => {
    const manager = new GamepadManager({ enabled: true });
    manager.poll('onFoot', 1 / 60);
    pad = makePad([BUTTON.square]);
    expect(manager.poll('onFoot', 1 / 60).jumpEdge).toBe(true);
  });

  it('does not report a jump edge for a Square press that was held while polling stopped and syncEdges ran', () => {
    const manager = new GamepadManager({ enabled: true });
    manager.poll('onFoot', 1 / 60);
    pad = makePad([BUTTON.square]);
    manager.syncEdges();
    expect(manager.poll('onFoot', 1 / 60).jumpEdge).toBe(false);
  });

  it('reports a jump edge for a Square press after a release that syncEdges saw', () => {
    const manager = new GamepadManager({ enabled: true });
    pad = makePad([BUTTON.square]);
    manager.syncEdges();
    pad = makePad();
    manager.syncEdges();
    pad = makePad([BUTTON.square]);
    expect(manager.poll('onFoot', 1 / 60).jumpEdge).toBe(true);
  });

  it('is awake only after getPad has returned the device', () => {
    pad = null;
    const manager = new GamepadManager({ enabled: true });
    expect(manager.awake).toBe(false);
    expect(manager.getPad()).toBe(null);
    expect(manager.awake).toBe(false);
    pad = makePad();
    expect(manager.getPad()).toBe(pad);
    expect(manager.awake).toBe(true);
    pad = null;
    expect(manager.getPad()).toBe(null);
    expect(manager.awake).toBe(false);
  });

  it('does nothing in syncEdges when no pad is connected', () => {
    const manager = new GamepadManager({ enabled: true });
    vi.stubGlobal('navigator', { getGamepads: () => [] });
    expect(() => manager.syncEdges()).not.toThrow();
  });
});

describe('landing menu tick', () => {
  it('keeps the gameplay pad edges current so a held Square is not a jump when play starts', () => {
    const manager = new GamepadManager({ enabled: true });
    manager.poll('onFoot', 1 / 60);
    const game = {
      menu: { pollGamepad: vi.fn() },
      input: { gamepad: manager, clearPadCombatActions: vi.fn() },
      syncWorldCursor: vi.fn(),
      cameraRig: { addLookStick: vi.fn(), camera: {} },
      renderer: { render: vi.fn() },
      scene: {},
    };
    // The player presses Jump / Confirm (Square) on the menu; play starts while the button is held.
    pad = makePad([BUTTON.square]);
    tickMenu(game, 1 / 60);
    expect(manager.poll('onFoot', 1 / 60).jumpEdge).toBe(false);
  });
});
