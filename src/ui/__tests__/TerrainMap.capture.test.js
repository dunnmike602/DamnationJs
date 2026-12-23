import { describe, expect, it } from 'vitest';
import { hudCapturePlacement } from '../TerrainMap.js';
import { hudCaptureHalfExtent, MAP_RENDER_CONFIG } from '../../systems/map/render/MapConfiguration.js';

describe('HUD minimap capture placement', () => {
  it('captures a wider HUD view than the circle it draws', () => {
    expect(MAP_RENDER_CONFIG.hudCapturePad).toBeGreaterThan(MAP_RENDER_CONFIG.hudMoveFraction);
    expect(hudCaptureHalfExtent(100, 0.3)).toBeCloseTo(130);
  });

  it('keeps the display zoom when the capture is wider than the view', () => {
    const placed = hudCapturePlacement({
      cx: 70,
      cy: 70,
      inner: 61.6,
      displayHalf: 100,
      captureHalf: 130,
      captureX: 0,
      captureZ: 0,
      focusX: 0,
      focusZ: 0,
    });
    expect(placed.size).toBeCloseTo(160.16);
    expect(placed.dx).toBeCloseTo(-10.08);
    expect(placed.dy).toBeCloseTo(-10.08);
  });

  it('slides the older capture so the player stays at the centre', () => {
    const placed = hudCapturePlacement({
      cx: 70,
      cy: 70,
      inner: 50,
      displayHalf: 100,
      captureHalf: 130,
      captureX: 0,
      captureZ: 0,
      focusX: 10,
      focusZ: 0,
    });
    // The player moved +10 m east, so the capture centre shifts west on the map.
    expect(placed.dx).toBeCloseTo(0);
    expect(placed.dy).toBeCloseTo(5);
  });
});
