import { describe, expect, it } from 'vitest';
import { MapRenderer } from './MapRenderer.js';
import { MAP_QUALITY, mapQualityFor } from './MapConfiguration.js';

const gate = (captured, view, resolution = 256, fraction = 0.02, maxAge = 1, elapsed = 0.2) =>
  MapRenderer.prototype.needsGatedCapture.call(
    { capturedView: captured },
    view,
    resolution,
    fraction,
    maxAge,
    elapsed,
  );

const captured = {
  centerX: 0,
  centerZ: 0,
  halfExtent: 100,
  heading: 0,
  orientation: 'northUp',
  resolution: 256,
};
const view = (x, z, halfExtent = 100) => ({
  centerX: x,
  centerZ: z,
  halfExtent,
  heading: 0,
  orientation: 'northUp',
});

describe('MapRenderer distance gate', () => {
  it('captures when there is no earlier capture', () => {
    expect(gate(null, view(0, 0))).toBe(true);
  });

  it('skips a small move', () => {
    expect(gate(captured, view(1, 1))).toBe(false);
  });

  it('captures after the view centre moves the set fraction of the half-extent', () => {
    expect(gate(captured, view(2, 0))).toBe(true);
    expect(gate(captured, view(0, -3))).toBe(true);
  });

  it('captures when the zoom or the resolution changes', () => {
    expect(gate(captured, view(0, 0, 50))).toBe(true);
    expect(gate(captured, view(0, 0), 128)).toBe(true);
  });

  it('captures when the last capture is old', () => {
    expect(gate(captured, view(0, 0), 256, 0.02, 1, 1.2)).toBe(true);
    expect(gate(captured, view(0, 0), 256, 0.02, 0, 100)).toBe(false);
  });
});

describe('map quality tiers', () => {
  it('uses the low tier at a render scale of 60% or less', () => {
    expect(mapQualityFor(1)).toBe('normal');
    expect(mapQualityFor(0.75)).toBe('normal');
    expect(mapQualityFor(0.6)).toBe('low');
    expect(mapQualityFor(0.5)).toBe('low');
  });

  it('uses a smaller HUD capture and a lower rate on the low tier', () => {
    expect(MAP_QUALITY.low.hudResolution).toBeLessThan(MAP_QUALITY.normal.hudResolution);
    expect(MAP_QUALITY.low.hudUpdateInterval).toBeGreaterThan(MAP_QUALITY.normal.hudUpdateInterval);
    expect(MAP_QUALITY.normal.hudUpdateInterval).toBeCloseTo(0.1);
    expect(MAP_QUALITY.normal.hudCapturePad).toBeGreaterThan(MAP_QUALITY.normal.hudMoveFraction);
    expect(MAP_QUALITY.low.hudCapturePad).toBeGreaterThan(MAP_QUALITY.low.hudMoveFraction);
  });
});
