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
  });

  it('applies unitSystem without installation persist', () => {
    applyGameSettings({ unitSystem: 'metric' });
    expect(getUnitSystem()).toBe('metric');
  });
});
