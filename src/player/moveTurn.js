/**
 * On foot, the camera turns toward the direction of movement.
 *
 * The movement input has an angle relative to the facing (0 = forward, positive = left,
 * PI = backward). When the input starts or changes, `offset` is set to that angle.
 * Each step turns the facing toward the movement direction at `TURN_RATE` and reduces
 * `offset` by the same amount. The movement direction stays the same in the world.
 * When `offset` reaches 0, the player walks straight forward in the new facing.
 */

/** Turn rate toward the movement direction (rad/s). */
export const MOVE_TURN_RATE = 1.8;
/** Input magnitude below this value does not turn the camera. */
export const MOVE_TURN_MIN_INPUT = 0.1;
/** A change of the input angle above this value (rad) starts a new turn. */
export const MOVE_TURN_INPUT_CHANGE = 0.3;

const TWO_PI = Math.PI * 2;

/**
 * @param {number} angle
 */
export function wrapAngle(angle) {
  const wrapped = ((angle + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
  return wrapped === -Math.PI ? Math.PI : wrapped;
}

export function createMoveTurnState() {
  return { active: false, inputAngle: 0, offset: 0 };
}

/**
 * @param {{ active: boolean, inputAngle: number, offset: number }} state
 * @param {number} forward  Wanted forward input (-1 to 1).
 * @param {number} strafe  Wanted left input (-1 to 1, positive = left).
 * @param {number} dt
 * @returns {{ yawDelta: number, forward: number, strafe: number }}
 *   Yaw change to apply and the wanted input relative to the new facing.
 */
export function stepMoveTurn(state, forward, strafe, dt) {
  const magnitude = Math.min(1, Math.hypot(forward, strafe));
  if (!(magnitude > MOVE_TURN_MIN_INPUT)) {
    state.active = false;
    state.offset = 0;
    return { yawDelta: 0, forward, strafe };
  }

  const angle = Math.atan2(strafe, forward);
  if (!state.active || Math.abs(wrapAngle(angle - state.inputAngle)) > MOVE_TURN_INPUT_CHANGE) {
    state.active = true;
    state.inputAngle = angle;
    state.offset = angle;
  }

  const step = Math.min(Math.abs(state.offset), MOVE_TURN_RATE * Math.max(0, dt));
  const yawDelta = Math.sign(state.offset) * step;
  state.offset -= yawDelta;

  return {
    yawDelta,
    forward: magnitude * Math.cos(state.offset),
    strafe: magnitude * Math.sin(state.offset),
  };
}
