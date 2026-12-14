import { describe, it, expect } from 'vitest';
import {
  DEFAULT_AUDIO_SETTINGS,
  normalizeAudioSettings,
} from '../AudioSettings.js';

describe('AudioSettings', () => {
  it('defaults all buses to full level', () => {
    expect(normalizeAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('clamps bus levels to 0–1', () => {
    expect(normalizeAudioSettings({
      master: 2,
      music: -1,
      effects: 0.5,
      voice: Number.NaN,
    })).toEqual({
      master: 1,
      music: 0,
      effects: 0.5,
      voice: 1,
      muted: false,
    });
  });

  it('keeps muted separate from bus levels', () => {
    expect(normalizeAudioSettings({ muted: true }).muted).toBe(true);
    expect(normalizeAudioSettings({ muted: true, master: 0.8 }).master).toBe(0.8);
  });
});
