import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_SWITCH_MS } from '../../input/InputConfig.js';
import { installFakeDom } from './helpers/fakeDom.js';

let dom;
/** @type {import('../Input.js').Input} */
let input;

beforeEach(async () => {
  dom = installFakeDom();
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  const { Input } = await import('../Input.js');
  input = new Input();
});

afterEach(() => {
  input?.destroy();
  input = null;
  vi.restoreAllMocks();
  dom?.restore();
  dom = null;
});

function fireKey(type, code, extra = {}) {
  const event = { code, repeat: false, target: null, preventDefault: vi.fn(), ...extra };
  for (const handler of dom.window.listeners[type] || []) handler(event);
  return event;
}

describe('Input keyboard edges', () => {
  it('records a press edge and a held key', () => {
    fireKey('keydown', 'KeyW');
    expect(input.down('KeyW')).toBe(true);
    expect(input.wasPressed('moveForward')).toBe(true);
    expect(input.wasPressed('moveForward')).toBe(false);
    fireKey('keyup', 'KeyW');
    expect(input.down('KeyW')).toBe(false);
    expect(input.wasReleased('moveForward')).toBe(true);
    expect(input.wasReleased('moveForward')).toBe(false);
  });

  it('clears release edges at the end of the frame', () => {
    fireKey('keydown', 'KeyW');
    fireKey('keyup', 'KeyW');
    expect(input.released.has('KeyW')).toBe(true);
    input.endFrame();
    expect(input.released.size).toBe(0);
  });

  it('ignores key repeat', () => {
    fireKey('keydown', 'KeyW', { repeat: true });
    expect(input.down('KeyW')).toBe(false);
    expect(input.edges.has('KeyW')).toBe(false);
  });

  it('lets a focused dashboard button take Space without using the Jump binding', () => {
    const target = { tagName: 'BUTTON', hasAttribute: (name) => name === 'data-ui-space' };
    const dashboardPress = fireKey('keydown', 'Space', { target });
    expect(dashboardPress.preventDefault).not.toHaveBeenCalled();
    expect(input.wasPressed('handbrakeJump')).toBe(false);

    fireKey('keydown', 'KeyL', { target });
    expect(input.wasPressed('headlights')).toBe(true);
    fireKey('keydown', 'KeyN');
    expect(input.wasPressed('neutral')).toBe(true);
  });

  it('reads keyboard movement from the bound keys', () => {
    fireKey('keydown', 'KeyW');
    fireKey('keydown', 'KeyD');
    expect(input.getMovement()).toEqual({ x: 1, y: 1 });
  });
});

describe('Input active device', () => {
  it('switches to keyboard on a non-modifier key', () => {
    input.setActiveDevice('gamepad', { force: true });
    performance.now.mockReturnValue(1000 + DEVICE_SWITCH_MS + 1);
    fireKey('keydown', 'KeyW');
    expect(input.activeDevice).toBe('keyboard');
  });

  it('does not switch on a modifier key alone', () => {
    input.setActiveDevice('gamepad', { force: true });
    performance.now.mockReturnValue(1000 + DEVICE_SWITCH_MS + 1);
    fireKey('keydown', 'ShiftLeft');
    expect(input.activeDevice).toBe('gamepad');
  });

  it('debounces a rapid device switch unless force is set', () => {
    input.setActiveDevice('keyboard', { force: true });
    performance.now.mockReturnValue(1100);
    input.setActiveDevice('mouse');
    expect(input.activeDevice).toBe('mouse');
    performance.now.mockReturnValue(1100 + DEVICE_SWITCH_MS - 1);
    input.setActiveDevice('keyboard');
    expect(input.activeDevice).toBe('mouse');
    input.setActiveDevice('keyboard', { force: true });
    expect(input.activeDevice).toBe('keyboard');
  });

  it('notifies listeners and lets them unsubscribe', () => {
    const seen = [];
    const off = input.onDeviceChanged((device, previous) => seen.push([device, previous]));
    input.setActiveDevice('mouse', { force: true });
    expect(seen).toEqual([['mouse', 'keyboard']]);
    off();
    input.setActiveDevice('gamepad', { force: true });
    expect(seen).toHaveLength(1);
  });

  it('keeps the pad in charge while a stick is held', () => {
    input.setActiveDevice('gamepad', { force: true });
    input.lookMag = 0.4;
    performance.now.mockReturnValue(1000 + DEVICE_SWITCH_MS + 1);
    dom.fireWindow('mousemove', { clientX: 10, clientY: 10 });
    dom.fireWindow('mousemove', { clientX: 20, clientY: 20 });
    expect(input.activeDevice).toBe('gamepad');
    input.lookMag = 0;
    dom.fireWindow('mousemove', { clientX: 40, clientY: 40 });
    expect(input.activeDevice).toBe('mouse');
  });

  it('returns to keyboard when the gamepad disconnects', () => {
    input.setActiveDevice('gamepad', { force: true });
    input.moveX = 0.5;
    input.onGamepadDisconnect();
    expect(input.activeDevice).toBe('keyboard');
    expect(input.moveX).toBe(0);
  });
});

describe('Input destroy', () => {
  it('removes window listeners and disposes the gamepad', () => {
    const dispose = vi.spyOn(input.gamepad, 'dispose');
    expect(dom.window.listeners.keydown.length).toBeGreaterThan(0);
    input.destroy();
    expect(dispose).toHaveBeenCalledOnce();
    expect(dom.window.listeners.keydown || []).toHaveLength(0);
    expect(dom.window.listeners.keyup || []).toHaveLength(0);
  });
});
