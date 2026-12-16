/**
 * Automatic render-scale adjustment.
 *
 * The controller measures the average frame time in fixed windows.
 * When the game stays below the target frame rate, it lowers the render scale one step.
 * When the game runs at the target frame rate for a long time, it raises the scale one step.
 *
 * Rules that prevent bad behaviour:
 * - The scale never goes above the ceiling (the Render Scale the player chose).
 * - After a step down, the next window must show a clear improvement.
 *   If it does not, the limit is not the resolution (for example the CPU or a slow display).
 *   The controller then reverts the step and stops lowering until the next configuration change.
 * - Each step up that is followed quickly by a step down doubles the wait for the next step up.
 */

/** Scale factors applied to the ceiling, from best to worst quality. */
const FACTORS = Object.freeze([1, 0.85, 0.7, 0.6]);
/** The scale never goes below this value (unless the ceiling is lower). */
const MIN_SCALE = 0.5;
const WINDOW_SECONDS = 2;
const SETTLE_SECONDS = 1;
/** Step down when the average frame time is this many times the target. */
const DOWN_RATIO = 1.3;
/** A window counts as good when the average frame time is within this ratio of the target. */
const UP_RATIO = 1.12;
const BAD_WINDOWS_TO_STEP_DOWN = 2;
const MIN_IMPROVEMENT = 0.08;
const FIRST_UP_WAIT_SECONDS = 20;
const MAX_UP_WAIT_SECONDS = 160;
/** Frame deltas longer than this (tab hidden, debugger) are ignored. */
const IGNORE_DT_SECONDS = 1;
/** One long frame must not dominate a window. */
const CLAMP_DT_SECONDS = 0.25;

/**
 * @param {number} ceiling Fraction of native resolution (0.25–1).
 * @returns {number[]} Distinct scales from best to worst.
 */
export function autoQualityScales(ceiling) {
  const top = Math.min(1, Math.max(0.25, Number(ceiling) || 1));
  const floor = Math.min(MIN_SCALE, top);
  const scales = [];
  for (const factor of FACTORS) {
    const scale = Math.max(floor, Math.round(top * factor * 100) / 100);
    if (scales.length === 0 || scale < scales[scales.length - 1] - 1e-6) scales.push(scale);
  }
  return scales;
}

export class AutoQuality {
  /**
   * @param {(scale: number) => void} onChange Called when the scale changes.
   */
  constructor(onChange) {
    this.onChange = typeof onChange === 'function' ? onChange : () => {};
    this.enabled = false;
    this.targetSeconds = 1 / 60;
    this.scales = autoQualityScales(1);
    this.level = 0;
    this.resetState();
  }

  /** Current scale as a fraction of native resolution. */
  get scale() {
    return this.scales[this.level];
  }

  /**
   * @param {{ enabled: boolean, ceiling: number, frameLimit: number }} config
   * @returns {number} The scale to use now.
   */
  configure({ enabled, ceiling, frameLimit }) {
    this.enabled = !!enabled;
    this.targetSeconds = frameLimit > 0 ? 1 / frameLimit : 1 / 60;
    this.scales = autoQualityScales(ceiling);
    this.level = 0;
    this.resetState();
    return this.scale;
  }

  resetState() {
    this.elapsed = 0;
    this.settleLeft = 0;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.badWindows = 0;
    this.goodSeconds = 0;
    this.upWait = FIRST_UP_WAIT_SECONDS;
    this.lastUpAt = -Infinity;
    /** @type {{ level: number, average: number } | null} */
    this.verify = null;
    this.blocked = false;
  }

  /**
   * @param {number} level
   */
  setLevel(level) {
    const next = Math.min(this.scales.length - 1, Math.max(0, level));
    if (next === this.level) return;
    this.level = next;
    this.settleLeft = SETTLE_SECONDS;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.badWindows = 0;
    this.goodSeconds = 0;
    this.onChange(this.scale);
  }

  /**
   * Feed one frame. Call once per rendered frame.
   * @param {number} dt Frame time in seconds (not capped).
   */
  sample(dt) {
    if (!this.enabled || !Number.isFinite(dt) || dt <= 0 || dt > IGNORE_DT_SECONDS) return;
    this.elapsed += dt;
    if (this.settleLeft > 0) {
      this.settleLeft -= dt;
      return;
    }
    this.windowTime += Math.min(dt, CLAMP_DT_SECONDS);
    this.windowFrames += 1;
    if (this.windowTime < WINDOW_SECONDS) return;
    const average = this.windowTime / this.windowFrames;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.evaluate(average);
  }

  /**
   * @param {number} average Average frame time of the last window, in seconds.
   */
  evaluate(average) {
    if (this.verify) {
      const { level, average: before } = this.verify;
      this.verify = null;
      if ((before - average) / before < MIN_IMPROVEMENT) {
        // The resolution is not the limit. Undo the step and stop lowering.
        this.blocked = true;
        this.setLevel(level);
        return;
      }
    }

    if (average > this.targetSeconds * DOWN_RATIO) {
      this.goodSeconds = 0;
      this.badWindows += 1;
      if (
        !this.blocked
        && this.badWindows >= BAD_WINDOWS_TO_STEP_DOWN
        && this.level < this.scales.length - 1
      ) {
        if (this.elapsed - this.lastUpAt < this.upWait) {
          this.upWait = Math.min(this.upWait * 2, MAX_UP_WAIT_SECONDS);
        }
        const previous = this.level;
        this.setLevel(this.level + 1);
        this.verify = { level: previous, average };
      }
      return;
    }

    this.badWindows = 0;
    if (average > this.targetSeconds * UP_RATIO) {
      this.goodSeconds = 0;
      return;
    }
    this.goodSeconds += WINDOW_SECONDS;
    if (this.level > 0 && this.goodSeconds >= this.upWait) {
      this.lastUpAt = this.elapsed;
      this.setLevel(this.level - 1);
    }
  }
}
