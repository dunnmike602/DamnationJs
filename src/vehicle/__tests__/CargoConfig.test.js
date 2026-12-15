import { describe, it, expect } from 'vitest';
import {
  HELLHOUND_CARGO,
  cargoAccelFactor,
  cargoBrakeFactor,
  cargoFuelMultiplier,
  cargoLoadFraction,
  cargoSpeedFactor,
  normalizeCargoProfile,
} from '../CargoConfig.js';

describe('CargoConfig', () => {
  it('configures Hellhound at 1000 kg capacity', () => {
    expect(HELLHOUND_CARGO.maxCapacityKg).toBe(1000);
    const profile = normalizeCargoProfile(HELLHOUND_CARGO);
    expect(cargoLoadFraction(0, profile)).toBe(0);
    expect(cargoLoadFraction(500, profile)).toBe(0.5);
    expect(cargoLoadFraction(1000, profile)).toBe(1);
  });

  it('keeps empty-truck performance at baseline', () => {
    const profile = normalizeCargoProfile(HELLHOUND_CARGO);
    expect(cargoSpeedFactor(0, profile)).toBe(1);
    expect(cargoAccelFactor(0, profile)).toBe(1);
    expect(cargoBrakeFactor(0, profile)).toBe(1);
    expect(cargoFuelMultiplier(0, profile)).toBe(1);
  });

  it('applies progressive penalties with load fraction', () => {
    const profile = normalizeCargoProfile(HELLHOUND_CARGO);
    expect(cargoSpeedFactor(1000, profile)).toBeCloseTo(1 - profile.maxSpeedPenalty, 6);
    expect(cargoAccelFactor(1000, profile)).toBeCloseTo(1 - profile.maxAccelPenalty, 6);
    expect(cargoFuelMultiplier(1000, profile)).toBeCloseTo(profile.maxFuelMultiplier, 6);
    expect(cargoSpeedFactor(500, profile)).toBeCloseTo(
      1 - profile.maxSpeedPenalty * 0.5,
      6,
    );
    expect(cargoFuelMultiplier(500, profile)).toBeCloseTo(
      1 + (profile.maxFuelMultiplier - 1) * 0.5,
      6,
    );
  });
});
