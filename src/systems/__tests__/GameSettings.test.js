import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_GAME_SETTINGS,
  applyGameSettings,
  normalizeGameSettings,
} from '../GameSettings.js';
import { getUnitSystem, setUnitSystem } from '../UnitSystem.js';

describe('GameSettings', () => {
  beforeEach(() => {
    setUnitSystem('imperial');
  });

  it('defaults to imperial units', () => {
    expect(normalizeGameSettings(null)).toEqual(DEFAULT_GAME_SETTINGS);
    expect(DEFAULT_GAME_SETTINGS.unitSystem).toBe('imperial');
  });

  it('has no starting fuel option and drops it from old saves', () => {
    expect('startFuelLitres' in DEFAULT_GAME_SETTINGS).toBe(false);
    expect('startFuelLitres' in normalizeGameSettings({ startFuelLitres: 10 })).toBe(false);
  });

  it('keeps the dashboard size and falls back to full size', () => {
    expect(DEFAULT_GAME_SETTINGS.dashSize).toBe('full');
    expect(normalizeGameSettings({ dashSize: 'small' }).dashSize).toBe('small');
    expect(normalizeGameSettings({ dashSize: 'huge' }).dashSize).toBe('full');
    expect(normalizeGameSettings({}).dashSize).toBe('full');
  });

  it('applies unitSystem without installation persist', () => {
    applyGameSettings({ unitSystem: 'metric' });
    expect(getUnitSystem()).toBe('metric');
  });
});
