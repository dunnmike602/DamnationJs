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

  it('defaults fullscreen to off', () => {
    expect(normalizeVideoSettings(null)).toEqual(DEFAULT_VIDEO_SETTINGS);
    expect(DEFAULT_VIDEO_SETTINGS.fullscreen).toBe(false);
    expect(loadVideoSettings().fullscreen).toBe(false);
  });

  it('persists fullscreen preference', () => {
    saveVideoSettings({ fullscreen: true });
    expect(loadVideoSettings().fullscreen).toBe(true);
    saveVideoSettings({ fullscreen: false });
    expect(loadVideoSettings().fullscreen).toBe(false);
  });
});
