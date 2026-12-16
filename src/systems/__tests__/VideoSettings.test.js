import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_VIDEO_SETTINGS,
  normalizeVideoSettings,
  loadVideoSettings,
  saveVideoSettings,
} from '../VideoSettings.js';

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

describe('VideoSettings', () => {
  beforeEach(() => {
    globalThis.localStorage = memoryStorage();
  });

  it('defaults fullscreen off and HUD mini map on', () => {
    expect(normalizeVideoSettings(null)).toEqual(DEFAULT_VIDEO_SETTINGS);
    expect(DEFAULT_VIDEO_SETTINGS.fullscreen).toBe(false);
    expect(DEFAULT_VIDEO_SETTINGS.hudWorldMap).toBe(true);
    expect(loadVideoSettings().fullscreen).toBe(false);
    expect(loadVideoSettings().hudWorldMap).toBe(true);
  });

  it('keeps HUD mini map on when the key is missing', () => {
    expect(normalizeVideoSettings({ fullscreen: true }).hudWorldMap).toBe(true);
  });

  it('persists video preferences', () => {
    saveVideoSettings({ fullscreen: true, hudWorldMap: false });
    expect(loadVideoSettings().fullscreen).toBe(true);
    expect(loadVideoSettings().hudWorldMap).toBe(false);
    saveVideoSettings({ fullscreen: false, hudWorldMap: true });
    expect(loadVideoSettings().fullscreen).toBe(false);
    expect(loadVideoSettings().hudWorldMap).toBe(true);
  });
});
