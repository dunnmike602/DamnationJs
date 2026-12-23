import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_DEBUG_SETTINGS,
  normalizeDebugSettings,
  loadDebugSettings,
  saveDebugSettings,
} from '../DebugSettings.js';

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

describe('DebugSettings', () => {
  beforeEach(() => {
    globalThis.localStorage = memoryStorage();
  });

  it('defaults performance stats on and show colliders / nav grid off', () => {
    expect(normalizeDebugSettings(null)).toEqual(DEFAULT_DEBUG_SETTINGS);
    expect(DEFAULT_DEBUG_SETTINGS.showPerfStats).toBe(true);
    expect(DEFAULT_DEBUG_SETTINGS.showColliders).toBe(false);
    expect(DEFAULT_DEBUG_SETTINGS.showNavGrid).toBe(false);
    expect(DEFAULT_DEBUG_SETTINGS.showRegionBorders).toBe(false);
    expect(loadDebugSettings().showPerfStats).toBe(true);
    expect(loadDebugSettings().showColliders).toBe(false);
    expect(loadDebugSettings().showNavGrid).toBe(false);
    expect(loadDebugSettings().showRegionBorders).toBe(false);
  });

  it('migrates performance stats from video storage when debug is empty', () => {
    localStorage.setItem('damnation-video', JSON.stringify({
      fullscreen: false,
      showPerfStats: false,
      hudWorldMap: true,
    }));
    expect(loadDebugSettings().showPerfStats).toBe(false);
    expect(loadDebugSettings().showColliders).toBe(false);
    expect(loadDebugSettings().showNavGrid).toBe(false);
    expect(loadDebugSettings().showRegionBorders).toBe(false);
  });

  it('persists debug preferences', () => {
    saveDebugSettings({
      showPerfStats: false,
      showColliders: true,
      showNavGrid: true,
      showRegionBorders: true,
    });
    expect(loadDebugSettings().showPerfStats).toBe(false);
    expect(loadDebugSettings().showColliders).toBe(true);
    expect(loadDebugSettings().showNavGrid).toBe(true);
    expect(loadDebugSettings().showRegionBorders).toBe(true);
  });
});
