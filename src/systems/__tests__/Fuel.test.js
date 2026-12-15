import { describe, it, expect } from 'vitest';
import {
  Fuel,
  FUEL_TYPES,
  HELLHOUND_FUEL_CAPACITY_L,
  HELLHOUND_FUEL_TYPE,
  HELLHOUND_MPG,
  LITRES_PER_GALLON,
  LOW_FUEL_LITRES,
  litresPerMetre,
} from '../Fuel.js';
import { METRES_PER_MILE } from '../UnitSystem.js';

describe('Fuel', () => {
  it('defaults to Hellhound capacity, Diesel, and full tank', () => {
    const fuel = new Fuel();
    expect(fuel.capacity).toBe(HELLHOUND_FUEL_CAPACITY_L);
    expect(fuel.amount).toBe(HELLHOUND_FUEL_CAPACITY_L);
    expect(fuel.fuelType).toBe(HELLHOUND_FUEL_TYPE);
    expect(fuel.fuelType).toBe('Diesel');
    expect(fuel.isEmpty).toBe(false);
  });

  it('accepts only a matching fuel type for refuel checks', () => {
    const fuel = new Fuel({ fuelType: 'Diesel' });
    expect(fuel.acceptsFuelType('Diesel')).toBe(true);
    expect(fuel.acceptsFuelType('Petrol')).toBe(false);
    expect(FUEL_TYPES).toEqual([
      'Petrol',
      'Diesel',
      'Electric',
      'Fuel Cell',
      'Atomic Slug',
    ]);
  });

  it('burns roughly 4 MPG over distance', () => {
    const fuel = new Fuel({ idleLitresPerSecond: 0 });
    const miles = 4;
    const metres = miles * METRES_PER_MILE;
    // Drive at 20 m/s for the required duration.
    const speed = 20;
    const dt = metres / speed;
    fuel.update(dt, speed, true);
    expect(fuel.amount).toBeCloseTo(HELLHOUND_FUEL_CAPACITY_L - LITRES_PER_GALLON, 2);
  });

  it('reports emptied once when the tank hits zero', () => {
    const fuel = new Fuel({ amount: 0.01, idleLitresPerSecond: 0 });
    const first = fuel.update(1, 40, true);
    expect(first.emptied).toBe(true);
    expect(fuel.isEmpty).toBe(true);
    const second = fuel.update(1, 40, true);
    expect(second.emptied).toBe(false);
  });

  it('does not burn when the engine is off', () => {
    const fuel = new Fuel();
    const before = fuel.amount;
    fuel.update(10, 30, false);
    expect(fuel.amount).toBe(before);
  });

  it('computes litres per metre from MPG', () => {
    expect(litresPerMetre(HELLHOUND_MPG)).toBeCloseTo(
      LITRES_PER_GALLON / (HELLHOUND_MPG * METRES_PER_MILE),
      10,
    );
  });

  it('marks low fuel below the warning threshold', () => {
    const fuel = new Fuel({ amount: LOW_FUEL_LITRES });
    expect(fuel.isLow).toBe(false);
    fuel.setAmount(LOW_FUEL_LITRES - 0.01);
    expect(fuel.isLow).toBe(true);
  });

  it('scales burn once by loadFuelMultiplier', () => {
    const base = new Fuel({ amount: 100, idleLitresPerSecond: 0 });
    const loaded = new Fuel({ amount: 100, idleLitresPerSecond: 0 });
    base.update(10, 20, true);
    loaded.update(10, 20, true, { loadFuelMultiplier: 1.4 });
    const baseBurn = 100 - base.amount;
    const loadedBurn = 100 - loaded.amount;
    expect(loadedBurn / baseBurn).toBeCloseTo(1.4, 5);
  });
});
