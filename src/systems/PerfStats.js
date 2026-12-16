/**
 * On-screen performance readout (FPS, map capture, gun casts).
 * Toggle via Video → Performance stats.
 */

/** @type {PerfStatsOverlay | null} */
let active = null;

const FPS_WINDOW_1_MS = 1000;
const FPS_WINDOW_5_MS = 5000;

/**
 * @returns {PerfStatsOverlay | null}
 */
export function getPerfStats() {
  return active;
}

/**
 * @param {number} ms
 */
export function perfRecordMapCapture(ms) {
  active?.recordMapCapture(ms);
}

/**
 * @param {{
 *   rounds: number,
 *   resolveHits: number,
 *   hullCasts: number,
 *   worldCasts: number,
 * }} stats
 */
export function perfSetGunFrame(stats) {
  active?.setGunFrame(stats);
}

export class PerfStatsOverlay {
  constructor() {
    this.enabled = true;
    this.el = document.createElement('div');
    this.el.id = 'perf-stats';
    this.el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.el);

    /** @type {{ t: number, ms: number }[]} */
    this._frames = [];
    this.fps1 = 0;
    this.fps5 = 0;
    this.frameMs1 = 0;
    this.frameMs5 = 0;
    this.maxMs1 = 0;
    this.maxMs5 = 0;

    this.mapLastMs = 0;
    this.mapCapturesWindow = 0;
    this.mapWindowStart = performance.now();
    this.mapPerSec = 0;
    this.gun = {
      rounds: 0,
      resolveHits: 0,
      hullCasts: 0,
      worldCasts: 0,
    };
    this.drawCalls = 0;
    this.triangles = 0;
    this.renderScale = 1;
    this.renderScaleAuto = false;
    this._uiAcc = 0;

    active = this;
  }

  /**
   * @param {boolean} on
   */
  setEnabled(on) {
    this.enabled = !!on;
    this.el.hidden = !this.enabled;
  }

  /**
   * @param {number} scale Fraction of native resolution.
   * @param {boolean} auto True when Auto Quality controls the scale.
   */
  setRenderScale(scale, auto) {
    this.renderScale = scale;
    this.renderScaleAuto = !!auto;
  }

  /**
   * @param {number} ms
   */
  recordMapCapture(ms) {
    if (!Number.isFinite(ms)) return;
    this.mapLastMs = ms;
    this.mapCapturesWindow += 1;
  }

  /**
   * @param {{
   *   rounds: number,
   *   resolveHits: number,
   *   hullCasts: number,
   *   worldCasts: number,
   * }} stats
   */
  setGunFrame(stats) {
    if (!stats) return;
    this.gun.rounds = stats.rounds | 0;
    this.gun.resolveHits = stats.resolveHits | 0;
    this.gun.hullCasts = stats.hullCasts | 0;
    this.gun.worldCasts = stats.worldCasts | 0;
  }

  /**
   * @param {number} now
   * @param {number} windowMs
   */
  averageWindow(now, windowMs) {
    const cutoff = now - windowMs;
    let n = 0;
    let sumMs = 0;
    let maxMs = 0;
    let oldest = now;
    for (let i = 0; i < this._frames.length; i += 1) {
      const frame = this._frames[i];
      if (frame.t < cutoff) continue;
      n += 1;
      sumMs += frame.ms;
      if (frame.ms > maxMs) maxMs = frame.ms;
      if (frame.t < oldest) oldest = frame.t;
    }
    if (n < 1) {
      return { fps: 0, meanMs: 0, maxMs: 0 };
    }
    const spanSec = Math.max((now - oldest) / 1000, 1 / 240);
    return {
      fps: n / spanSec,
      meanMs: sumMs / n,
      maxMs,
    };
  }

  /**
   * @param {number} frameDt seconds
   * @param {import('three').WebGLRenderer | null | undefined} gl
   */
  endFrame(frameDt, gl = null) {
    if (!this.enabled) return;
    const now = performance.now();
    const ms = Math.max(0, frameDt * 1000);
    this._frames.push({ t: now, ms });
    const pruneBefore = now - FPS_WINDOW_5_MS;
    while (this._frames.length > 0 && this._frames[0].t < pruneBefore) {
      this._frames.shift();
    }

    const one = this.averageWindow(now, FPS_WINDOW_1_MS);
    const five = this.averageWindow(now, FPS_WINDOW_5_MS);
    this.fps1 = one.fps;
    this.frameMs1 = one.meanMs;
    this.maxMs1 = one.maxMs;
    this.fps5 = five.fps;
    this.frameMs5 = five.meanMs;
    this.maxMs5 = five.maxMs;

    if (gl?.info?.render) {
      this.drawCalls = gl.info.render.calls | 0;
      this.triangles = gl.info.render.triangles | 0;
    }

    if (now - this.mapWindowStart >= 1000) {
      this.mapPerSec = this.mapCapturesWindow;
      this.mapCapturesWindow = 0;
      this.mapWindowStart = now;
    }

    this._uiAcc += frameDt;
    if (this._uiAcc < 0.1) return;
    this._uiAcc = 0;
    this.paint();
  }

  paint() {
    const g = this.gun;
    this.el.textContent = [
      `FPS  ${this.fps1.toFixed(0).padStart(3, ' ')}  (1s)  ·  ${this.fps5.toFixed(0).padStart(3, ' ')}  (5s)`,
      `frame  ${this.frameMs1.toFixed(1)} ms  (1s)  max ${this.maxMs1.toFixed(1)}`,
      `frame  ${this.frameMs5.toFixed(1)} ms  (5s)  max ${this.maxMs5.toFixed(1)}`,
      `map  ${this.mapLastMs.toFixed(1)} ms  ·  ${this.mapPerSec}/s`,
      `gun  rounds ${g.rounds}  hits ${g.resolveHits}  hull ${g.hullCasts}  world ${g.worldCasts}`,
      `draw  ${this.drawCalls}  tris ${this.triangles}`,
      `scale  ${Math.round(this.renderScale * 100)}%  ${this.renderScaleAuto ? 'auto' : 'fixed'}`,
    ].join('\n');
  }

  dispose() {
    if (active === this) active = null;
    this.el.remove();
  }
}
