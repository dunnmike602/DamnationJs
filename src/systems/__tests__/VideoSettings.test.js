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

  it('defaults quality to full resolution, high shadows, no limit, antialiasing on', () => {
    const settings = normalizeVideoSettings(null);
    expect(settings.renderScale).toBe(100);
    expect(settings.shadows).toBe('high');
    expect(settings.frameLimit).toBe(0);
    expect(settings.antialiasing).toBe(true);
  });

  it('rejects unsupported quality values', () => {
    const settings = normalizeVideoSettings({
      renderScale: 10,
      shadows: 'ultra',
      frameLimit: 144,
      antialiasing: false,
    });
    expect(settings.renderScale).toBe(100);
    expect(settings.shadows).toBe('high');
    expect(settings.frameLimit).toBe(0);
    expect(settings.antialiasing).toBe(false);
  });

  it('persists quality preferences', () => {
    saveVideoSettings({ renderScale: 50, shadows: 'off', frameLimit: 60, antialiasing: false });
    const loaded = loadVideoSettings();
    expect(loaded.renderScale).toBe(50);
    expect(loaded.shadows).toBe('off');
    expect(loaded.frameLimit).toBe(60);
    expect(loaded.antialiasing).toBe(false);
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
