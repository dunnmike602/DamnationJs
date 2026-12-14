import { describe, it, expect, beforeEach } from 'vitest';
import { audioMixer } from '../AudioMixer.js';
import {
  abandonSettings,
  beginSettingsSession,
  commitSettings,
  endSettingsSession,
  isSettingsDirty,
  setDraftBus,
} from '../SettingsSession.js';

describe('SettingsSession', () => {
  beforeEach(() => {
    endSettingsSession();
    audioMixer.setSettings({
      master: 1,
      music: 1,
      effects: 1,
      voice: 1,
    });
  });

  it('does not mark dirty until a draft value changes', () => {
    beginSettingsSession();
    expect(isSettingsDirty()).toBe(false);
    setDraftBus('effects', 0.4);
    expect(isSettingsDirty()).toBe(true);
  });

  it('keeps the mixer unchanged until commit', () => {
    beginSettingsSession();
    setDraftBus('master', 0.25);
    expect(audioMixer.settings.master).toBe(1);
    commitSettings();
    expect(audioMixer.settings.master).toBe(0.25);
  });

  it('restores the draft on abandon without changing the mixer', () => {
    beginSettingsSession();
    setDraftBus('voice', 0.1);
    abandonSettings();
    expect(isSettingsDirty()).toBe(false);
    expect(audioMixer.settings.voice).toBe(1);
  });
});
