import { METRES_PER_MILE } from './UnitSystem.js';

/** US gallon in litres. */
export const LITRES_PER_GALLON = 3.785411784;

/**
 * Vehicle fuel kinds. Refuelling later must match the tank type.
 * @typedef {'Petrol' | 'Diesel' | 'Electric' | 'Fuel Cell' | 'Atomic Slug'} FuelType
 */

/** @type {readonly FuelType[]} */
export const FUEL_TYPES = Object.freeze([
  'Petrol',
  'Diesel',
  'Electric',
  'Fuel Cell',
  'Atomic Slug',
]);

/**
 * @param {unknown} value
 * @returns {value is FuelType}
 */
export function isFuelType(value) {
  return typeof value === 'string' && FUEL_TYPES.includes(/** @type {FuelType} */ (value));
}

/** Hellhound tank. */
export const HELLHOUND_FUEL_CAPACITY_L = 300;

/** Hellhound fuel kind (for matching pumps later). */
export const HELLHOUND_FUEL_TYPE = /** @type {FuelType} */ ('Diesel');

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
   *   fuelType?: FuelType,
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
    /** @type {FuelType} */
    this.fuelType = isFuelType(opts.fuelType) ? opts.fuelType : HELLHOUND_FUEL_TYPE;
    this.odometerMetres = 0;
    this._wasEmpty = this.amount <= 0;
  }

  /**
   * True when a pump / can may fill this tank.
   * @param {unknown} supplyType
   */
  acceptsFuelType(supplyType) {
    return isFuelType(supplyType) && supplyType === this.fuelType;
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
   * @param {{ loadFuelMultiplier?: number, idling?: boolean }} [opts] Cargo burn scale and idle-only fuel use.
   * @returns {{ burned: number, emptied: boolean, distance: number }}
   */
  update(dt, speedMps, engineOn, opts = {}) {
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

    const loadMult = Math.max(1, Number(opts.loadFuelMultiplier) || 1);
    const travelBurn = opts.idling ? 0 : distance * litresPerMetre(this.mpg) * loadMult;
    const idleBurn = this.idleLitresPerSecond * dt * loadMult;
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
      fuelType: this.fuelType,
      odometerMetres: this.odometerMetres,
    };
  }

  /**
   * @param {{ amount?: number, odometerMetres?: number, fuelType?: string } | null | undefined} data
   */
  applyJSON(data) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.amount === 'number' && Number.isFinite(data.amount)) {
      this.setAmount(data.amount);
    }
    if (typeof data.odometerMetres === 'number' && Number.isFinite(data.odometerMetres)) {
      this.odometerMetres = Math.max(0, data.odometerMetres);
    }
    if (isFuelType(data.fuelType)) {
      this.fuelType = data.fuelType;
    }
  }
}
