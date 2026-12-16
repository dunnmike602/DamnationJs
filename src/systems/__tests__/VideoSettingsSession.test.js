import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  loadVideoSettings,
  onVideoSettingsChange,
  saveVideoSettings,
} from '../VideoSettings.js';
import {
  abandonVideoSettings,
  beginVideoSettingsSession,
  commitVideoSettings,
  endVideoSettingsSession,
  isVideoSettingsDirty,
  setDraftVideoSettings,
} from '../VideoSettingsSession.js';

function memoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe('VideoSettingsSession', () => {
  beforeEach(() => {
    endVideoSettingsSession();
    globalThis.localStorage = memoryStorage();
    saveVideoSettings({
      fullscreen: false,
      hudWorldMap: true,
    });
  });

  afterEach(() => {
    endVideoSettingsSession();
  });

  it('does not mark dirty until a draft value changes', async () => {
    beginVideoSettingsSession();
    expect(isVideoSettingsDirty()).toBe(false);
    await setDraftVideoSettings({ fullscreen: true });
    expect(isVideoSettingsDirty()).toBe(true);
  });

  it('does not persist draft until commit', async () => {
    beginVideoSettingsSession();
    await setDraftVideoSettings({ hudWorldMap: false });
    expect(loadVideoSettings().hudWorldMap).toBe(true);
    await commitVideoSettings();
    expect(loadVideoSettings().hudWorldMap).toBe(false);
  });

  it('tracks quality settings in the draft and persists them on commit', async () => {
    beginVideoSettingsSession();
    await setDraftVideoSettings({ renderScale: 75, shadows: 'low', frameLimit: 30 });
    expect(isVideoSettingsDirty()).toBe(true);
    expect(loadVideoSettings().renderScale).toBe(100);
    await commitVideoSettings();
    const saved = loadVideoSettings();
    expect(saved.renderScale).toBe(75);
    expect(saved.shadows).toBe('low');
    expect(saved.frameLimit).toBe(30);
  });

  it('restores previous settings on abandon', async () => {
    const seen = [];
    const unsub = onVideoSettingsChange((s) => seen.push(s.hudWorldMap));
    beginVideoSettingsSession();
    await setDraftVideoSettings({ hudWorldMap: false });
    await abandonVideoSettings();
    expect(isVideoSettingsDirty()).toBe(false);
    expect(loadVideoSettings().hudWorldMap).toBe(true);
    expect(seen.at(-1)).toBe(true);
    unsub();
  });
});
