import { describe, it, expect, beforeEach, vi } from 'vitest';
import { applyDeadzone1D, applyDeadzone2D, GamepadManager } from '../GamepadManager.js';
import { normalizeControllerSettings } from '../ControllerSettings.js';
import { Combatant, Weapon, createBrowning50, BMG_50 } from '../../combat/index.js';

describe('deadzone helpers', () => {
  it('zeros stick inside radial deadzone', () => {
    const out = applyDeadzone2D(0.05, 0.05, 0.15);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });

  it('remaps stick outside deadzone', () => {
    const out = applyDeadzone2D(1, 0, 0.15);
    expect(out.x).toBeCloseTo(1, 5);
    expect(out.y).toBeCloseTo(0, 5);
  });

  it('zeros 1D axis inside deadzone', () => {
    expect(applyDeadzone1D(0.1, 0.15)).toBe(0);
    expect(applyDeadzone1D(-0.5, 0.15)).toBeLessThan(0);
  });
});

describe('trigger arming', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', {
      getGamepads: () => [],
    });
  });

  it('disarms L2/R2 until released below threshold', () => {
    const manager = new GamepadManager(normalizeControllerSettings({ enabled: true }));
    const pad = {
      index: 0,
      id: 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c)',
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    pad.buttons[6] = { pressed: true, value: 0.9 };
    pad.buttons[7] = { pressed: true, value: 0.9 };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    manager.adoptPad(pad);
    manager.disarmTriggers();

    let snap = manager.poll('vehicle', 1 / 60);
    expect(snap.fireEdge).toBe(false);
    expect(snap.brakeAxis).toBe(0);

    pad.buttons[6] = { pressed: false, value: 0 };
    pad.buttons[7] = { pressed: false, value: 0 };
    snap = manager.poll('vehicle', 1 / 60);
    expect(manager.l2Armed).toBe(true);
    expect(manager.r2Armed).toBe(true);

    pad.buttons[7] = { pressed: true, value: 0.8 };
    snap = manager.poll('vehicle', 1 / 60);
    expect(snap.fireEdge).toBe(true);
    expect(snap.throttle).toBe(0);
  });
});

describe('combat hooks for controller', () => {
  it('cycleWeapon wraps and preserves ammo', () => {
    const c = new Combatant('Dual');
    const a = createBrowning50({ startingAmmo: 10 });
    const b = new Weapon({ name: 'Spare', bulletType: BMG_50, startingAmmo: 3 });
    c.addWeapon(a);
    c.addWeapon(b);
    a.tryConsume(2);
    expect(c.selectedWeapon).toBe(a);
    c.cycleWeapon(1);
    expect(c.selectedWeapon).toBe(b);
    expect(a.currentAmmo).toBe(8);
    c.cycleWeapon(1);
    expect(c.selectedWeapon).toBe(a);
    expect(a.currentAmmo).toBe(8);
  });

  it('cycleWeapon no-ops with a single weapon', () => {
    const c = new Combatant('Solo');
    const gun = createBrowning50();
    c.addWeapon(gun);
    expect(c.cycleWeapon(1)).toBe(gun);
    expect(c.selectedWeapon).toBe(gun);
  });

  it('reload fills to maxAmmo', () => {
    const gun = createBrowning50({ startingAmmo: 100 });
    gun.tryConsume(40);
    expect(gun.reload()).toBe(40);
    expect(gun.currentAmmo).toBe(100);
  });
});
