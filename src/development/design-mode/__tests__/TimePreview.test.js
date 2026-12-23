import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { World } from '../../../core/World.js';
import { SkyLighting } from '../../../environment/SkyLighting.js';
import { WorldTime } from '../../../world/WorldTime.js';
import { DesignModeManager } from '../DesignModeManager.js';
import { DeveloperOverlay } from '../DeveloperOverlay.js';

function setup() {
  const time = new WorldTime({ calendarDay: 4, startHour: 10.321 });
  const sky = new SkyLighting();
  const weather = { setDaylight: vi.fn(), update: vi.fn() };
  const world = { time, sky, weather, updateLighting: World.prototype.updateLighting };
  world.updateLighting(time, new Vector3(3, 5, -12), 2);
  const overlay = { setTimeOfDay: vi.fn() };
  const mode = Object.assign(Object.create(DesignModeManager.prototype), { active: true, game: { world }, overlay });
  return { mode, time, sky, weather, overlay };
}

describe('Design Mode time preview', () => {
  it('updates sky, lighting, fog and dust brightness without advancing the campaign clock', () => {
    const { mode, time, sky, weather, overlay } = setup();
    const uniforms = sky.sky.material.uniforms;
    const seconds = time.seconds;
    const ambient = sky.ambient.intensity;
    const fog = sky.fog.density;
    const sun = uniforms.sunDirection.value.clone();
    const duskEffects = uniforms.auroraGlow.value;
    const notify = vi.fn();
    time.subscribe(notify);

    mode.previewTime(0);
    expect(sky.daylight).toBe(0);
    expect(sky.ambient.intensity).toBeLessThan(ambient);
    expect(sky.fog.density).not.toBe(fog);
    expect(uniforms.auroraGlow.value).toBeGreaterThan(duskEffects);
    expect(uniforms.starGlow.value).toBeGreaterThan(0);
    expect(weather.setDaylight).toHaveBeenLastCalledWith(0);
    expect(overlay.setTimeOfDay).toHaveBeenLastCalledWith(0);

    mode.previewTime(1439);
    expect(uniforms.starRotation.value).toBeCloseTo(0.9993055555555556);
    expect(overlay.setTimeOfDay).toHaveBeenLastCalledWith(1439);

    mode.restoreTimePreview();
    expect(uniforms.sunDirection.value).toEqual(sun);
    expect(sky.ambient.intensity).toBe(ambient);
    expect(sky.fog.density).toBe(fog);
    expect(sky.elapsed).toBe(2);
    expect(weather.update).not.toHaveBeenCalled();
    expect(time.seconds).toBe(seconds);
    expect(time.calendarDay).toBe(4);
    expect(notify).not.toHaveBeenCalled();
  });

  it('ignores inactive and out-of-range updates', () => {
    const { mode, weather, overlay } = setup();
    weather.setDaylight.mockClear();
    for (const invalid of [-1, 1440, 0.5, NaN]) mode.previewTime(invalid);
    mode.active = false;
    mode.previewTime(720);
    mode.restoreTimePreview();
    expect(weather.setDaylight).not.toHaveBeenCalled();
    expect(overlay.setTimeOfDay).not.toHaveBeenCalled();
  });

  it('uses the same 24-hour label for the visible clock and accessible slider value', () => {
    const timeSlider = { setAttribute: vi.fn() };
    const timeOutput = {};
    for (const [minute, label] of [[0, '00:00'], [540, '09:00'], [1439, '23:59']]) {
      DeveloperOverlay.prototype.setTimeOfDay.call({ timeSlider, timeOutput }, minute);
      expect(timeSlider.value).toBe(String(minute));
      expect(timeSlider.setAttribute).toHaveBeenLastCalledWith('aria-valuetext', label);
      expect(timeOutput.value).toBe(label);
    }
  });
});
