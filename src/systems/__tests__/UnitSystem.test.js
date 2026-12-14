import { describe, it, expect, beforeEach } from 'vitest';
import {
  formatDistance,
  formatFuel,
  formatOdometer,
  formatRange,
  mpsToDisplaySpeed,
  mpsToKmh,
  mpsToMph,
  normalizeUnitSystem,
  setUnitSystem,
  speedUnitLabel,
} from '../UnitSystem.js';

describe('UnitSystem', () => {
  beforeEach(() => {
    setUnitSystem('imperial');
  });

  it('normalizes unknown values to imperial', () => {
    expect(normalizeUnitSystem('metric')).toBe('metric');
    expect(normalizeUnitSystem('nope')).toBe('imperial');
  });

  it('converts metres per second to mph and km/h', () => {
    expect(mpsToMph(0.44704)).toBeCloseTo(1, 4);
    expect(mpsToKmh(10)).toBeCloseTo(36, 4);
  });

  it('formats display speed from the active system', () => {
    setUnitSystem('imperial');
    expect(mpsToDisplaySpeed(0.44704)).toBeCloseTo(1, 4);
    expect(speedUnitLabel()).toBe('mph');
    setUnitSystem('metric');
    expect(mpsToDisplaySpeed(10)).toBeCloseTo(36, 4);
    expect(speedUnitLabel()).toBe('km/h');
  });

  it('formats distance in imperial and metric', () => {
    setUnitSystem('imperial');
    expect(formatDistance(3.048).unit).toBe('ft');
    expect(formatDistance(1609.344).unit).toBe('mi');
    setUnitSystem('metric');
    expect(formatDistance(50).text).toBe('50 m');
    expect(formatDistance(2500).unit).toBe('km');
  });

  it('formats short ranges', () => {
    setUnitSystem('metric');
    expect(formatRange(120)).toBe('120 m');
    setUnitSystem('imperial');
    expect(formatRange(30.48)).toBe('100 ft');
  });

  it('formats fuel in litres or gallons', () => {
    setUnitSystem('metric');
    expect(formatFuel(300).text).toBe('300 L');
    setUnitSystem('imperial');
    expect(formatFuel(3.785411784).unit).toBe('gal');
  });

  it('formats odometer in miles or kilometres', () => {
    setUnitSystem('imperial');
    expect(formatOdometer(10000).digits).toBe('010000');
    expect(formatOdometer(10000).unit).toBe('mi');
    setUnitSystem('metric');
    expect(formatOdometer(10000).unit).toBe('km');
    expect(Number(formatOdometer(10000).digits)).toBe(16093);
  });
});
