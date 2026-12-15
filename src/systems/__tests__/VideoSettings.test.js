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

  it('defaults fullscreen off and performance stats on', () => {
    expect(normalizeVideoSettings(null)).toEqual(DEFAULT_VIDEO_SETTINGS);
    expect(DEFAULT_VIDEO_SETTINGS.fullscreen).toBe(false);
    expect(DEFAULT_VIDEO_SETTINGS.showPerfStats).toBe(true);
    expect(loadVideoSettings().fullscreen).toBe(false);
    expect(loadVideoSettings().showPerfStats).toBe(true);
  });

  it('keeps performance stats on when the key is missing from storage', () => {
    expect(normalizeVideoSettings({ fullscreen: true }).showPerfStats).toBe(true);
  });

  it('persists fullscreen and performance-stats preferences', () => {
    saveVideoSettings({ fullscreen: true, showPerfStats: false });
    expect(loadVideoSettings().fullscreen).toBe(true);
    expect(loadVideoSettings().showPerfStats).toBe(false);
    saveVideoSettings({ fullscreen: false, showPerfStats: true });
    expect(loadVideoSettings().fullscreen).toBe(false);
    expect(loadVideoSettings().showPerfStats).toBe(true);
  });
});
