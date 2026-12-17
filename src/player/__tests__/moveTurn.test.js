import { describe, expect, it } from 'vitest';
import {
  MOVE_TURN_RATE,
  createMoveTurnState,
  stepMoveTurn,
  wrapAngle,
} from '../moveTurn.js';

const DT = 1 / 60;

/** Run the turn for a number of seconds with a constant input. */
function run(state, forward, strafe, seconds) {
  let yaw = 0;
  let last = { forward, strafe };
  const steps = Math.round(seconds / DT);
  for (let index = 0; index < steps; index += 1) {
    const result = stepMoveTurn(state, forward, strafe, DT);
    yaw += result.yawDelta;
    last = result;
  }
  return { yaw, last };
}

describe('wrapAngle', () => {
  it('wraps angles to the range -PI to PI', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(wrapAngle(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2);
  });
});

describe('stepMoveTurn', () => {
  it('does not turn for forward movement', () => {
    const state = createMoveTurnState();
    const { yaw, last } = run(state, 1, 0, 1);
    expect(yaw).toBe(0);
    expect(last.forward).toBeCloseTo(1);
    expect(last.strafe).toBeCloseTo(0);
  });

  it('does not turn without input', () => {
    const state = createMoveTurnState();
    const result = stepMoveTurn(state, 0, 0, DT);
    expect(result.yawDelta).toBe(0);
    expect(state.active).toBe(false);
  });

  it('ignores very small input', () => {
    const state = createMoveTurnState();
    const result = stepMoveTurn(state, 0.02, -0.03, DT);
    expect(result.yawDelta).toBe(0);
  });

  it('turns left by 90 degrees for left movement and then walks forward', () => {
    const state = createMoveTurnState();
    const { yaw, last } = run(state, 0, 1, 2);
    expect(yaw).toBeCloseTo(Math.PI / 2, 5);
    expect(last.forward).toBeCloseTo(1, 5);
    expect(last.strafe).toBeCloseTo(0, 5);
  });

  it('turns right by 90 degrees for right movement', () => {
    const state = createMoveTurnState();
    const { yaw } = run(state, 0, -1, 2);
    expect(yaw).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('turns around by 180 degrees for backward movement', () => {
    const state = createMoveTurnState();
    const { yaw, last } = run(state, -1, 0, 2);
    expect(Math.abs(yaw)).toBeCloseTo(Math.PI, 5);
    expect(last.forward).toBeCloseTo(1, 5);
  });

  it('limits the turn rate', () => {
    const state = createMoveTurnState();
    const result = stepMoveTurn(state, -1, 0, DT);
    expect(Math.abs(result.yawDelta)).toBeCloseTo(MOVE_TURN_RATE * DT, 8);
  });

  it('starts with the original local input so the path curves', () => {
    const state = createMoveTurnState();
    const first = stepMoveTurn(state, 0, 1, DT);
    expect(first.strafe).toBeGreaterThan(0.9);
    expect(first.forward).toBeLessThan(0.2);
  });

  it('keeps the world direction constant while turning', () => {
    const state = createMoveTurnState();
    let yaw = 0;
    const directions = [];
    for (let index = 0; index < 30; index += 1) {
      const result = stepMoveTurn(state, 0, 1, DT);
      yaw += result.yawDelta;
      // World direction of the wanted movement (yaw plus the local angle).
      directions.push(yaw + Math.atan2(result.strafe, result.forward));
    }
    for (const direction of directions) {
      expect(direction).toBeCloseTo(Math.PI / 2, 5);
    }
  });

  it('turns toward a diagonal direction', () => {
    const state = createMoveTurnState();
    const { yaw } = run(state, 1, 1, 2);
    expect(yaw).toBeCloseTo(Math.PI / 4, 5);
  });

  it('starts a new turn when the input direction changes', () => {
    const state = createMoveTurnState();
    run(state, 0, 1, 2);
    const next = stepMoveTurn(state, 0, -1, DT);
    expect(next.yawDelta).toBeLessThan(0);
    expect(next.strafe).toBeLessThan(-0.9);
  });

  it('does not restart for small changes of a stick direction', () => {
    const state = createMoveTurnState();
    run(state, 0, 1, 2);
    const result = stepMoveTurn(state, 0.05, 1, DT);
    expect(result.yawDelta).toBe(0);
    expect(result.forward).toBeCloseTo(1, 1);
  });

  it('keeps the input magnitude for a partial stick push', () => {
    const state = createMoveTurnState();
    const { last } = run(state, 0.5, 0, 0.5);
    expect(Math.hypot(last.forward, last.strafe)).toBeCloseTo(0.5, 5);
  });

  it('resets when the input stops', () => {
    const state = createMoveTurnState();
    stepMoveTurn(state, 0, 1, DT);
    stepMoveTurn(state, 0, 0, DT);
    expect(state.active).toBe(false);
    expect(state.offset).toBe(0);
  });
});
