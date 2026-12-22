import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GamepadManager } from '../GamepadManager.js';
import { BUTTON } from '../bindings.js';
import { DEFAULT_PAD_BINDINGS } from '../PadBindings.js';
import { setActivePadBindings } from '../PadBindingsRuntime.js';
import { installFakeDom } from '../../core/__tests__/helpers/fakeDom.js';
import { tickMenu } from '../../core/gameTick.js';
import { Input } from '../../core/Input.js';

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

  it.each([
    [BUTTON.options, 'pauseEdge'],
    [BUTTON.ps, 'pauseEdge'],
    [BUTTON.touchpad, 'mapEdge'],
    [BUTTON.share, 'mapEdge'],
  ])('keeps housekeeping button %s fixed', (button, action) => {
    setActivePadBindings({ ...DEFAULT_PAD_BINDINGS, padPause: 'PadSquare', padMap: 'PadTriangle' });
    const manager = new GamepadManager({ enabled: true });
    manager.poll('onFoot', 1 / 60);
    pad = makePad([BUTTON.square, BUTTON.triangle]);
    expect(manager.poll('onFoot', 1 / 60)[action]).toBe(false);
    pad = makePad([button]);
    expect(manager.poll('onFoot', 1 / 60)[action]).toBe(true);
    expect(manager.poll('onFoot', 1 / 60)[action]).toBe(false);
  });

  it('toggles walk / run with L1 on foot and leaves previous weapon unbound', () => {
    const manager = new GamepadManager({ enabled: true });
    manager.poll('onFoot', 1 / 60);
    pad = makePad([BUTTON.l1]);
    const onFoot = manager.poll('onFoot', 1 / 60);
    expect(onFoot.paceEdge).toBe(true);
    expect(onFoot.prevWeaponEdge).toBe(false);
    pad = makePad();
    manager.poll('vehicle', 1 / 60);
    pad = makePad([BUTTON.l1]);
    const vehicle = manager.poll('vehicle', 1 / 60);
    expect(vehicle.paceEdge).toBe(false);
    expect(vehicle.prevWeaponEdge).toBe(false);
    expect(vehicle.headlightsEdge).toBe(true);
  });

  it('toggles the headlights with L1 in the truck and leaves walk / run on foot', () => {
    const manager = new GamepadManager({ enabled: true });
    manager.poll('vehicle', 1 / 60);
    pad = makePad([BUTTON.l1]);
    const vehicle = manager.poll('vehicle', 1 / 60);
    expect(vehicle.headlightsEdge).toBe(true);
    expect(vehicle.paceEdge).toBe(false);
    pad = makePad();
    manager.poll('onFoot', 1 / 60);
    pad = makePad([BUTTON.l1]);
    const onFoot = manager.poll('onFoot', 1 / 60);
    expect(onFoot.headlightsEdge).toBe(false);
    expect(onFoot.paceEdge).toBe(true);
  });

  it('only uses Triangle for the engine in the vehicle profile', () => {
    const manager = new GamepadManager({ enabled: true });
    manager.poll('onFoot', 1 / 60);
    pad = makePad([BUTTON.triangle]);
    expect(manager.poll('onFoot', 1 / 60).engineEdge).toBe(false);
    pad = makePad();
    manager.poll('vehicle', 1 / 60);
    pad = makePad([BUTTON.triangle]);
    expect(manager.poll('vehicle', 1 / 60).engineEdge).toBe(true);
  });

  it('uses the physical left stick for movement and the right stick for view control', () => {
    setActivePadBindings({ ...DEFAULT_PAD_BINDINGS, padMove: 'PadRightStick', padLook: 'PadLeftStick' });
    const manager = new GamepadManager({ enabled: true });
    pad.axes = [0.6, -0.5, -0.8, 0.4];
    for (const profile of ['onFoot', 'vehicle']) {
      const snap = manager.poll(profile, 1 / 60);
      expect(snap.moveX).toBeGreaterThan(0);
      expect(snap.moveY).toBeGreaterThan(0);
      expect(snap.lookStickX).toBeLessThan(0);
      expect(snap.lookStickY).toBeGreaterThan(0);
      if (profile === 'vehicle') expect(snap.throttle).toBeGreaterThan(0);
    }
  });

  it.each([
    [BUTTON.dpadUp, 'aimUp'],
    [BUTTON.dpadDown, 'aimDown'],
    [BUTTON.dpadLeft, 'aimLeft'],
    [BUTTON.dpadRight, 'aimRight'],
  ])('keeps D-pad button %s on its original truck aim direction', (button, aim) => {
    setActivePadBindings({
      ...DEFAULT_PAD_BINDINGS, padAimUp: 'PadCross', padAimDown: 'PadCross',
      padAimLeft: 'PadCross', padAimRight: 'PadCross',
    });
    const manager = new GamepadManager({ enabled: true });
    pad = makePad([button]);
    expect(manager.poll('vehicle', 1 / 60)[aim]).toBe(true);
    expect(manager.poll('onFoot', 1 / 60)[aim]).toBe(false);
    pad = makePad([BUTTON.cross]);
    expect(manager.poll('vehicle', 1 / 60)[aim]).toBe(false);
  });
});

describe('fixed dialog controls', () => {
  it.each(['onFoot', 'vehicle'])('uses Cross and Circle during a prompt in %s even after remapping', (profile) => {
    setActivePadBindings({
      ...DEFAULT_PAD_BINDINGS,
      padInteractExit: 'PadSquare',
      padReloadHandbrake: 'PadTriangle',
      padJump: 'PadCross',
      padEquipment: 'PadCircle',
    });
    const input = new Input();
    try {
      input.promptModal = true;
      input.pollGamepad(profile, 1 / 60);
      pad = makePad([BUTTON.square, BUTTON.triangle]);
      input.pollGamepad(profile, 1 / 60);
      expect(input.consumePadAction('confirm')).toBe(false);
      expect(input.consumePadAction('cancel')).toBe(false);
      expect(input.consumePadAction('interact')).toBe(false);
      expect(input.wasPressed('exitVehicle')).toBe(false);
      expect(input.wasPressed('park')).toBe(false);

      pad = makePad([BUTTON.cross, BUTTON.circle]);
      input.pollGamepad(profile, 1 / 60);
      expect(input.consumePadAction('confirm')).toBe(true);
      expect(input.consumePadAction('cancel')).toBe(true);
      expect(input.wasPressed('handbrakeJump')).toBe(false);
      expect(input.wasPressed('engine')).toBe(false);
      expect(input.consumePadAction('gunTarget')).toBe(false);

      input.promptModal = false;
      pad = makePad([BUTTON.square, BUTTON.triangle]);
      input.pollGamepad(profile, 1 / 60);
      expect(input.consumePadAction('confirm')).toBe(false);
      expect(input.consumePadAction('cancel')).toBe(false);
      if (profile === 'onFoot') {
        expect(input.consumePadAction('interact')).toBe(true);
        expect(input.consumePadAction('reload')).toBe(true);
      } else {
        expect(input.wasPressed('exitVehicle')).toBe(true);
        expect(input.wasPressed('park')).toBe(true);
      }
    } finally {
      input.destroy();
    }
  });
});

describe('truck Neutral on the pad', () => {
  it('selects Neutral with R1 in the truck and leaves L3 as the cockpit reset press', () => {
    const manager = new GamepadManager({ enabled: true });
    manager.poll('vehicle', 1 / 60);
    pad = makePad([BUTTON.r1]);
    const neutral = manager.poll('vehicle', 1 / 60);
    expect(neutral.neutralEdge).toBe(true);
    expect(neutral.cabinResetEdge).toBe(false);
    pad = makePad();
    manager.poll('vehicle', 1 / 60);
    pad = makePad([BUTTON.l3]);
    const stick = manager.poll('vehicle', 1 / 60);
    expect(stick.cabinResetEdge).toBe(true);
    expect(stick.neutralEdge).toBe(false);
    pad = makePad();
    manager.poll('onFoot', 1 / 60);
    pad = makePad([BUTTON.r1]);
    const onFoot = manager.poll('onFoot', 1 / 60);
    expect(onFoot.neutralEdge).toBe(false);
    expect(onFoot.cabinResetEdge).toBe(false);
  });

  it('pulses Neutral from R1 in the cockpit and keeps L3 as the cabin reset', () => {
    const input = new Input();
    try {
      input.cockpit = true;
      input.pollGamepad('vehicle', 1 / 60);
      pad = makePad([BUTTON.r1]);
      input.pollGamepad('vehicle', 1 / 60);
      expect(input.wasPressed('neutral')).toBe(true);
      expect(input.consumePadAction('cabinReset')).toBe(false);
      pad = makePad();
      input.pollGamepad('vehicle', 1 / 60);
      pad = makePad([BUTTON.l3]);
      input.pollGamepad('vehicle', 1 / 60);
      expect(input.wasPressed('neutral')).toBe(false);
      expect(input.consumePadAction('cabinReset')).toBe(true);
    } finally {
      input.destroy();
    }
  });
});

describe('truck headlights on the pad', () => {
  it('pulses Head(Tail)Lights from L1 in the truck and leaves on-foot L1 as walk / run', () => {
    const input = new Input();
    try {
      input.pollGamepad('vehicle', 1 / 60);
      pad = makePad([BUTTON.l1]);
      input.pollGamepad('vehicle', 1 / 60);
      expect(input.wasPressed('headlights')).toBe(true);
      expect(input.wasPressed('togglePace')).toBe(false);
      pad = makePad();
      input.pollGamepad('onFoot', 1 / 60);
      pad = makePad([BUTTON.l1]);
      input.pollGamepad('onFoot', 1 / 60);
      expect(input.wasPressed('headlights')).toBe(false);
      expect(input.wasPressed('togglePace')).toBe(true);
    } finally {
      input.destroy();
    }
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
