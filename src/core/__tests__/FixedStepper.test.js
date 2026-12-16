import { describe, expect, it } from 'vitest';
import { FIXED_DT, FixedStepper, MAX_CATCH_UP_STEPS } from '../PhysicsWorld.js';

describe('FixedStepper', () => {
  it('runs one step for one step of time', () => {
    const stepper = new FixedStepper();
    expect(stepper.advance(FIXED_DT)).toBe(1);
    expect(stepper.accumulator).toBeCloseTo(0, 9);
  });

  it('runs no step for less than one step of time and keeps the time', () => {
    const stepper = new FixedStepper();
    expect(stepper.advance(FIXED_DT * 0.4)).toBe(0);
    expect(stepper.alpha).toBeCloseTo(0.4, 6);
    expect(stepper.advance(FIXED_DT * 0.7)).toBe(1);
    expect(stepper.alpha).toBeCloseTo(0.1, 6);
  });

  it('keeps an average of one step for each step of time over many frames', () => {
    const stepper = new FixedStepper();
    let total = 0;
    // 144 Hz display: about 0.42 steps for each frame.
    for (let i = 0; i < 1440; i += 1) total += stepper.advance(1 / 144);
    expect(total).toBeGreaterThanOrEqual(599);
    expect(total).toBeLessThanOrEqual(600);
  });

  it('limits the steps after a long frame and drops the rest', () => {
    const stepper = new FixedStepper();
    expect(stepper.advance(0.5)).toBe(MAX_CATCH_UP_STEPS);
    expect(stepper.accumulator).toBeLessThan(FIXED_DT);
    expect(stepper.droppedSteps).toBeGreaterThan(0);
    // The next normal frame is not affected by the long frame.
    expect(stepper.advance(FIXED_DT)).toBeLessThanOrEqual(1);
  });

  it('keeps the fraction of a step when it drops steps', () => {
    const stepper = new FixedStepper(1, 2);
    expect(stepper.advance(5.25)).toBe(2);
    expect(stepper.accumulator).toBeCloseTo(0.25, 9);
    expect(stepper.droppedSteps).toBe(3);
  });

  it('ignores a negative or invalid frame time', () => {
    const stepper = new FixedStepper();
    expect(stepper.advance(-1)).toBe(0);
    expect(stepper.advance(Number.NaN)).toBe(0);
    expect(stepper.accumulator).toBe(0);
  });

  it('clears the time on reset', () => {
    const stepper = new FixedStepper();
    stepper.advance(FIXED_DT * 0.5);
    stepper.reset();
    expect(stepper.accumulator).toBe(0);
  });
});
