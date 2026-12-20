import { describe, expect, it } from 'vitest';
import { Scene, Vector3 } from 'three';
import { WorldTime } from '../../world/WorldTime.js';
import { SkyLighting } from '../SkyLighting.js';
import { SKY_SETTINGS } from '../skySettings.js';

const focus = new Vector3(84, 5, 92);

function frame(sky, time, hour) {
  time.setHour(hour);
  sky.update(time, focus);
  const u = sky.sky.material.uniforms;
  return {
    daylight: sky.daylight,
    key: sky.sun.intensity,
    ambient: sky.ambient.intensity,
    sun: u.sunGlow.value,
    moon: u.moonGlow.value,
    stars: u.starGlow.value,
    aurora: u.auroraGlow.value,
    fog: sky.fog.density,
  };
}

describe('Fort Sable atmosphere', () => {
  it('gradually darkens the scene and reveals the moon, stars and aurora', () => {
    const sky = new SkyLighting();
    const time = new WorldTime();
    const evening = frame(sky, time, 16);
    const dusk = frame(sky, time, 18);
    const night = frame(sky, time, 20);
    expect(evening.daylight).toBeGreaterThan(dusk.daylight);
    expect(dusk.daylight).toBeGreaterThan(night.daylight);
    expect(evening.key).toBeGreaterThan(dusk.key);
    expect(dusk.key).toBeGreaterThan(night.key);
    expect(evening.ambient).toBeGreaterThan(night.ambient);
    expect(night.ambient).toBeGreaterThan(0.5);
    expect(dusk.sun).toBeGreaterThan(night.sun);
    expect(evening.moon).toBeLessThan(dusk.moon);
    expect(dusk.moon).toBeLessThan(night.moon);
    expect(evening.stars).toBeLessThan(dusk.stars);
    expect(dusk.stars).toBeLessThan(night.stars);
    expect(evening.aurora).toBeLessThan(dusk.aurora);
    expect(dusk.aurora).toBeLessThan(night.aurora);
    expect(night.fog).toBeGreaterThan(evening.fog);
  });

  it('keeps normalized celestial directions and continuous lighting through the full clock cycle', () => {
    const sky = new SkyLighting();
    const time = new WorldTime();
    const u = sky.sky.material.uniforms;
    let previous = frame(sky, time, 24 - 1 / 60);
    const prevKeyPosition = sky.sun.position.clone();
    for (let minute = 0; minute < 1440; minute += 1) {
      const current = frame(sky, time, minute / 60);
      expect(u.sunDirection.value.length()).toBeCloseTo(1);
      expect(u.moonDirection.value.length()).toBeCloseTo(1);
      expect(sky.sun.position.distanceTo(focus)).toBeCloseTo(90);
      expect(sky.sun.position.distanceTo(prevKeyPosition)).toBeLessThan(3);
      expect(sky.sun.target.position).toEqual(focus);
      for (const field of Object.keys(current)) {
        expect(Math.abs(current[field] - previous[field])).toBeLessThan(0.06);
      }
      previous = current;
      prevKeyPosition.copy(sky.sun.position);
    }
  });

  it('animates the dust and aurora independently, and accepts independent effect controls', () => {
    const sky = new SkyLighting({
      ...SKY_SETTINGS,
      dust: { density: 0.6, speed: 0.25 },
      aurora: { intensity: 0, speed: 2, filamentIntensity: 0 },
      stars: { intensity: 0, density: 0.1 },
    });
    const time = new WorldTime({ startHour: 21 });
    sky.update(time, focus, 4);
    const u = sky.sky.material.uniforms;
    expect(u.dustTime.value).toBe(1);
    expect(u.dustDensity.value).toBe(0.6);
    expect(u.auroraTime.value).toBe(8);
    expect(u.auroraGlow.value).toBe(0);
    expect(u.starGlow.value).toBe(0);
    expect(sky.ambient.intensity).toBe(SKY_SETTINGS.lighting.nightAmbientIntensity);
    expect(time.hour).toBe(21);
  });

  it('keeps a single map-hidden dome and preserves the existing shadow controls', () => {
    const sky = new SkyLighting();
    const scene = new Scene();
    const time = new WorldTime();
    sky.apply(scene);
    frame(sky, time, 19);
    expect(scene.fog).toBe(sky.fog);
    expect(scene.background).toBe(sky.fog.color);
    expect(scene.children.filter((child) => child.isMesh)).toEqual([sky.sky]);
    expect(sky.sky.userData.mapHide).toBe(true);
    expect(sky.sky.material.depthWrite).toBe(false);
    expect(sky.sky.material.depthTest).toBe(true);
    sky.setShadowQuality('off');
    expect(sky.sun.castShadow).toBe(false);
    sky.setShadowQuality('low');
    expect(sky.sun.castShadow).toBe(true);
    expect(sky.sun.shadow.mapSize.x).toBe(1024);
    sky.setShadowQuality('high');
    expect(sky.sun.shadow.mapSize.x).toBe(2048);
  });
});
