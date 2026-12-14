import { METRES_PER_MILE } from './UnitSystem.js';

/** US gallon in litres. */
export const LITRES_PER_GALLON = 3.785411784;

/** Hellhound tank. */
export const HELLHOUND_FUEL_CAPACITY_L = 300;

/** Warn and flash the fuel lamp below this level (litres). */
export const LOW_FUEL_LITRES = 45;

/** Starting tank fill (full Hellhound capacity). */
export const HELLHOUND_START_FUEL_L = HELLHOUND_FUEL_CAPACITY_L;

/** Hellhound dash odometer start reading (miles). */
export const ODOMETER_START_MILES = 10000;

/** Hellhound economy: miles per US gallon. */
export const HELLHOUND_MPG = 4;

/**
 * Litres burned per metre at the given MPG.
 * @param {number} mpg
 */
export function litresPerMetre(mpg = HELLHOUND_MPG) {
  const safeMpg = Math.max(0.01, mpg);
  return LITRES_PER_GALLON / (safeMpg * METRES_PER_MILE);
}

/**
 * Vehicle fuel tank with distance-based burn and optional idle drain.
 */
export class Fuel {
  /**
   * @param {{
   *   capacity?: number,
   *   amount?: number,
   *   mpg?: number,
   *   idleLitresPerSecond?: number,
   * }} [opts]
   */
  constructor(opts = {}) {
    this.capacity = Math.max(1, opts.capacity ?? HELLHOUND_FUEL_CAPACITY_L);
    this.amount = Math.min(
      this.capacity,
      Math.max(0, opts.amount ?? this.capacity),
    );
    this.mpg = opts.mpg ?? HELLHOUND_MPG;
    this.idleLitresPerSecond = opts.idleLitresPerSecond ?? 0.0008;
    this.odometerMetres = 0;
    this._wasEmpty = this.amount <= 0;
  }

  get isEmpty() {
    return this.amount <= 0;
  }

  get isLow() {
    return this.amount < LOW_FUEL_LITRES;
  }

  get fraction() {
    return this.amount / this.capacity;
  }

  /**
   * @param {number} litres
   */
  setAmount(litres) {
    this.amount = Math.min(this.capacity, Math.max(0, Number(litres) || 0));
    this._wasEmpty = this.amount <= 0;
  }

  fill(litres = this.capacity) {
    this.setAmount(litres);
  }

  /**
   * @param {number} dt
   * @param {number} speedMps
   * @param {boolean} engineOn
   * @returns {{ burned: number, emptied: boolean, distance: number }}
   */
  update(dt, speedMps, engineOn) {
    if (!Number.isFinite(dt) || dt <= 0) {
      return { burned: 0, emptied: false, distance: 0 };
    }
    const speed = Math.abs(Number(speedMps) || 0);
    const distance = speed * dt;
    this.odometerMetres += distance;

    if (!engineOn || this.amount <= 0) {
      const emptied = this.amount <= 0 && !this._wasEmpty;
      this._wasEmpty = this.amount <= 0;
      return { burned: 0, emptied, distance };
    }

    const travelBurn = distance * litresPerMetre(this.mpg);
    const idleBurn = this.idleLitresPerSecond * dt;
    const burned = travelBurn + idleBurn;
    const before = this.amount;
    this.amount = Math.max(0, this.amount - burned);
    const emptied = before > 0 && this.amount <= 0;
    this._wasEmpty = this.amount <= 0;
    return { burned: before - this.amount, emptied, distance };
  }

  toJSON() {
    return {
      amount: this.amount,
      capacity: this.capacity,
      odometerMetres: this.odometerMetres,
    };
  }

  /**
   * @param {{ amount?: number, odometerMetres?: number } | null | undefined} data
   */
  applyJSON(data) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.amount === 'number' && Number.isFinite(data.amount)) {
      this.setAmount(data.amount);
    }
    if (typeof data.odometerMetres === 'number' && Number.isFinite(data.odometerMetres)) {
      this.odometerMetres = Math.max(0, data.odometerMetres);
    }
  }
}
