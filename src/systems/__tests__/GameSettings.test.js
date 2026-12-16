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

  it('defaults to imperial units and full starting fuel', () => {
    expect(normalizeGameSettings(null)).toEqual(DEFAULT_GAME_SETTINGS);
    expect(DEFAULT_GAME_SETTINGS.startFuelLitres).toBe(300);
  });

  it('clamps starting fuel to 0–300 litres', () => {
    expect(normalizeGameSettings({ startFuelLitres: -10 }).startFuelLitres).toBe(0);
    expect(normalizeGameSettings({ startFuelLitres: 999 }).startFuelLitres).toBe(300);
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
