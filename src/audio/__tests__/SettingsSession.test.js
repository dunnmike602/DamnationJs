import { describe, it, expect, beforeEach } from 'vitest';
import { fakeElement } from '../../core/__tests__/helpers/fakeDom.js';
import { audioMixer } from '../AudioMixer.js';
import {
  abandonSettings,
  beginSettingsSession,
  bindAudioSettingsUi,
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
      muted: false,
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

  it('displays saved mute at full volume and allows unmute from either Audio menu', () => {
    const makeMenu = () => {
      const state = fakeElement();
      const button = fakeElement({ querySelector: () => state });
      const unbind = bindAudioSettingsUi(fakeElement({
        querySelectorAll: () => [],
        querySelector: () => button,
      }));
      return { button, state, unbind };
    };
    audioMixer.setMuted(true);
    const main = makeMenu();
    const pause = makeMenu();
    try {
      expect(main.button.getAttribute('aria-pressed')).toBe('true');
      expect(main.state.textContent).toBe('On');
      expect(pause.state.textContent).toBe('On');
      main.button.emit('click');
      expect(main.state.textContent).toBe('Off');
      expect(pause.state.textContent).toBe('Off');
      expect(isSettingsDirty()).toBe(true);
      expect(audioMixer.muted).toBe(true);
      abandonSettings();
      expect(pause.state.textContent).toBe('On');
      pause.button.emit('click');
      commitSettings();
      expect(audioMixer.settings).toMatchObject({ muted: false, master: 1, effects: 1, music: 1, voice: 1 });
    } finally {
      main.unbind();
      pause.unbind();
    }
  });

  it('does not overwrite a mute shortcut when saving only a volume change', () => {
    beginSettingsSession();
    setDraftBus('voice', 0.4);
    audioMixer.setMuted(true);
    commitSettings();
    expect(audioMixer.settings).toMatchObject({ muted: true, voice: 0.4 });
  });
});
