import { describe, expect, it } from 'vitest';
import { AutoQuality, autoQualityScales } from '../AutoQuality.js';

/**
 * Run frames of a fixed duration for a number of seconds.
 * `frameTime` may be a function of the controller scale.
 */
function run(controller, seconds, frameTime) {
  let t = 0;
  while (t < seconds) {
    const dt = typeof frameTime === 'function' ? frameTime(controller.scale) : frameTime;
    controller.sample(dt);
    t += dt;
  }
}

function make(config = {}) {
  const changes = [];
  const controller = new AutoQuality((scale) => changes.push(scale));
  controller.configure({ enabled: true, ceiling: 1, frameLimit: 0, ...config });
  return { controller, changes };
}

describe('autoQualityScales', () => {
  it('lists distinct scales from the ceiling down to 50%', () => {
    expect(autoQualityScales(1)).toEqual([1, 0.85, 0.7, 0.6]);
    expect(autoQualityScales(0.75)).toEqual([0.75, 0.64, 0.52, 0.5]);
  });

  it('has one scale when the ceiling is at the floor', () => {
    expect(autoQualityScales(0.5)).toEqual([0.5]);
  });
});

describe('AutoQuality', () => {
  it('does nothing when disabled', () => {
    const { controller, changes } = make({ enabled: false });
    run(controller, 30, 1 / 15);
    expect(changes).toEqual([]);
    expect(controller.scale).toBe(1);
  });

  it('keeps the scale when the target frame rate is met', () => {
    const { controller, changes } = make();
    run(controller, 60, 1 / 60);
    expect(changes).toEqual([]);
  });

  it('lowers the scale while the frame rate stays low and the scale helps', () => {
    const { controller, changes } = make();
    // Frame time follows the pixel count: 30 fps at 100%, faster at lower scales.
    run(controller, 60, (scale) => (1 / 30) * scale * scale);
    expect(changes.length).toBeGreaterThan(0);
    expect(controller.scale).toBeLessThan(1);
    expect(controller.scale).toBeGreaterThanOrEqual(0.6);
  });

  it('reverts and stops lowering when the scale does not help', () => {
    const { controller, changes } = make();
    // Slow regardless of scale (CPU limit or a slow display).
    run(controller, 120, 1 / 30);
    expect(controller.scale).toBe(1);
    expect(changes.at(-1)).toBe(1);
    const count = changes.length;
    run(controller, 60, 1 / 30);
    expect(changes.length).toBe(count);
  });

  it('raises the scale again after a long period at the target frame rate', () => {
    const { controller } = make();
    run(controller, 40, (scale) => (1 / 30) * scale * scale);
    const lowered = controller.scale;
    expect(lowered).toBeLessThan(1);
    run(controller, 400, 1 / 60);
    expect(controller.scale).toBe(1);
  });

  it('ignores very long frames such as a hidden tab', () => {
    const { controller, changes } = make();
    for (let i = 0; i < 20; i += 1) controller.sample(5);
    expect(changes).toEqual([]);
  });

  it('uses the frame limit as the target', () => {
    const { controller, changes } = make({ frameLimit: 30 });
    run(controller, 60, 1 / 30);
    expect(changes).toEqual([]);
  });

  it('never goes above the ceiling', () => {
    const { controller } = make({ ceiling: 0.75 });
    run(controller, 300, 1 / 60);
    expect(controller.scale).toBe(0.75);
  });
});
