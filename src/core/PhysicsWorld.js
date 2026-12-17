const FIXED_DT = 1 / 60;
/**
 * Most physics steps that one frame may run to catch up after a long frame.
 * Four steps keep the game at real time down to 15 frames per second. Below that rate the
 * game runs slower than real time. This stops a slow frame from causing more steps in the
 * next frame, which would make that frame slower still (a slow spiral).
 */
const MAX_CATCH_UP_STEPS = 4;

export class PhysicsWorld {
  constructor(RAPIER) {
    if (!RAPIER?.World) {
      throw new Error('Rapier failed to load.');
    }

    this.RAPIER = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    this.world.numSolverIterations = 8;
  }

  step() {
    this.world.step();
  }

  /** Free the Rapier world. */
  dispose() {
    try {
      this.world?.free?.();
    } catch {
      /* The world may already be freed. */
    }
    this.world = null;
  }
}

/**
 * Turns frame time into a whole number of fixed physics steps.
 * Time that the step limit cannot cover is dropped, and the fraction of a step is kept.
 */
export class FixedStepper {
  /**
   * @param {number} [dt]  Seconds in one step.
   * @param {number} [maxSteps]  Most steps for one call to `advance`.
   */
  constructor(dt = FIXED_DT, maxSteps = MAX_CATCH_UP_STEPS) {
    this.dt = dt;
    this.maxSteps = Math.max(1, Math.floor(maxSteps));
    /** Seconds that are not yet run as a step. Always less than `dt` after `advance`. */
    this.accumulator = 0;
    /** Steps that were dropped because of the limit. Used by diagnostics and tests. */
    this.droppedSteps = 0;
  }

  /**
   * @param {number} frameDt  Seconds since the last frame.
   * @returns {number} Number of fixed steps to run now.
   */
  advance(frameDt) {
    if (Number.isFinite(frameDt) && frameDt > 0) this.accumulator += frameDt;
    let steps = 0;
    while (this.accumulator >= this.dt && steps < this.maxSteps) {
      this.accumulator -= this.dt;
      steps += 1;
    }
    if (this.accumulator >= this.dt) {
      // The limit stopped the loop. Drop whole steps and keep the fraction.
      const dropped = Math.floor(this.accumulator / this.dt);
      this.droppedSteps += dropped;
      this.accumulator -= dropped * this.dt;
    }
    return steps;
  }

  /** Fraction (0 to 1) of the next step that has passed. Used to blend the display. */
  get alpha() {
    return this.dt > 0 ? Math.min(this.accumulator / this.dt, 1) : 1;
  }

  reset() {
    this.accumulator = 0;
  }
}

export { FIXED_DT, MAX_CATCH_UP_STEPS };
