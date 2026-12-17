import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GamepadManager } from '../GamepadManager.js';
import { AXIS } from '../bindings.js';
import { installFakeDom } from '../../core/__tests__/helpers/fakeDom.js';

let dom;
let pad;

function makePad(axes = {}) {
  return {
    index: 0,
    id: 'Test Pad (STANDARD GAMEPAD)',
    mapping: 'standard',
    axes: Array.from({ length: 4 }, (_, i) => axes[i] ?? 0),
    buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
  };
}

function makeManager() {
  const manager = new GamepadManager({ enabled: true });
  return manager;
}

beforeEach(() => {
  dom = installFakeDom();
  pad = makePad();
  vi.stubGlobal('navigator', { getGamepads: () => [pad] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  dom.restore();
});

describe('GamepadManager device claim', () => {
  it('does not claim the device for a stick that rests just above its dead zone', () => {
    const manager = makeManager();
    const dead = manager.settings.leftDeadzone;
    // Remapped magnitude 0.05 is below the claim threshold of 0.1.
    pad = makePad({ [AXIS.leftX]: dead + (1 - dead) * 0.05 });
    const snapshot = manager.poll('onFoot', 1 / 60);
    expect(snapshot.moveX).toBeGreaterThan(0);
    expect(snapshot.meaningful).toBe(false);
  });

  it('does not claim the device for the right stick near its dead zone', () => {
    const manager = makeManager();
    const dead = manager.settings.rightDeadzone;
    pad = makePad({ [AXIS.rightX]: dead + (1 - dead) * 0.05 });
    expect(manager.poll('onFoot', 1 / 60).meaningful).toBe(false);
  });

  it('claims the device for a clear stick push', () => {
    const manager = makeManager();
    pad = makePad({ [AXIS.leftY]: -1 });
    expect(manager.poll('onFoot', 1 / 60).meaningful).toBe(true);
    pad = makePad({ [AXIS.rightX]: 1 });
    expect(manager.poll('onFoot', 1 / 60).meaningful).toBe(true);
  });

  it('claims the device at the threshold', () => {
    const manager = makeManager();
    const dead = manager.settings.leftDeadzone;
    pad = makePad({ [AXIS.leftX]: dead + (1 - dead) * 0.2 });
    expect(manager.poll('onFoot', 1 / 60).meaningful).toBe(true);
  });

  it('does not claim the device when the sticks are centred', () => {
    const manager = makeManager();
    expect(manager.poll('onFoot', 1 / 60).meaningful).toBe(false);
  });

  it('claims the device for a button press', () => {
    const manager = makeManager();
    pad = makePad();
    pad.buttons[0] = { pressed: true, value: 1 };
    expect(manager.poll('onFoot', 1 / 60).meaningful).toBe(true);
  });

  it('returns an empty snapshot without a pad', () => {
    const manager = makeManager();
    pad = null;
    vi.stubGlobal('navigator', { getGamepads: () => [] });
    expect(manager.poll('onFoot', 1 / 60).meaningful).toBe(false);
  });
});
