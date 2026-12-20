import * as THREE from 'three';
import { SKY_SETTINGS } from './skySettings.js';
import { SKY_FRAGMENT, SKY_VERTEX } from './skyShader.js';

const { smoothstep, lerp } = THREE.MathUtils;
const TAU = Math.PI * 2;

const SHADOW_MAP_SIZE = Object.freeze({ low: 1024, high: 2048 });

function bodyDirection(out, hour, rise, inclination, azimuth) {
  const angle = ((hour - rise) / 24) * TAU;
  const x = Math.cos(angle);
  const sin = Math.sin(angle);
  const z = -sin * Math.cos(inclination);
  return out.set(
    x * Math.cos(azimuth) - z * Math.sin(azimuth),
    sin * Math.sin(inclination),
    x * Math.sin(azimuth) + z * Math.cos(azimuth),
  );
}

function uniformsFor({ palette, sun, moon, dust, stars, aurora }) {
  return {
    zenithColor: { value: new THREE.Color() },
    upperColor: { value: new THREE.Color() },
    horizonColor: { value: new THREE.Color() },
    groundColor: { value: new THREE.Color() },
    afterglowColor: { value: new THREE.Color(palette.horizonAfterglow) },
    sunColor: { value: new THREE.Color(palette.sun) },
    moonColor: { value: new THREE.Color(palette.moon) },
    dustHighColor: { value: new THREE.Color(palette.dustHigh) },
    dustLowColor: { value: new THREE.Color(palette.dustLow) },
    auroraViolet: { value: new THREE.Color(palette.auroraViolet) },
    auroraMagenta: { value: new THREE.Color(palette.auroraMagenta) },
    auroraBlue: { value: new THREE.Color(palette.auroraBlue) },
    auroraTurquoise: { value: new THREE.Color(palette.auroraTurquoise) },
    sunDirection: { value: new THREE.Vector3() },
    moonDirection: { value: new THREE.Vector3() },
    sunRadius: { value: sun.radius },
    sunHalo: { value: sun.halo },
    sunGlow: { value: 0 },
    moonRadius: { value: moon.radius },
    moonHalo: { value: moon.halo },
    moonPhase: { value: moon.phase },
    moonGlow: { value: 0 },
    starGlow: { value: 0 },
    starDensity: { value: stars.density },
    starRotation: { value: 0 },
    twilight: { value: 0 },
    dustDensity: { value: dust.density },
    dustTime: { value: 0 },
    auroraGlow: { value: 0 },
    auroraTime: { value: 0 },
    filamentIntensity: { value: aurora.filamentIntensity },
  };
}

export class SkyLighting {
  /**
   * @param {'off' | 'low' | 'high'} level
   */
  setShadowQuality(level) {
    const size = SHADOW_MAP_SIZE[level];
    this.sun.castShadow = !!size;
    if (!size || this.sun.shadow.mapSize.x === size) return;
    this.sun.shadow.mapSize.set(size, size);
    // Force a map of the new size on the next render.
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
  }

  constructor(settings = SKY_SETTINGS) {
    this.settings = settings;
    this.ambient = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.intensity = 0.45;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.04;
    const shadow = this.sun.shadow.camera;
    shadow.near = 8;
    shadow.far = 160;
    shadow.left = -55;
    shadow.right = 55;
    shadow.top = 55;
    shadow.bottom = -55;

    const { lighting, palette } = settings;
    this.colors = {
      dayZenith: new THREE.Color(palette.dayZenith),
      nightZenith: new THREE.Color(palette.nightZenith),
      dayUpper: new THREE.Color(palette.dayUpper),
      nightUpper: new THREE.Color(palette.nightUpper),
      dayHorizon: new THREE.Color(palette.dayHorizon),
      nightHorizon: new THREE.Color(palette.nightHorizon),
      dayAmbient: new THREE.Color(lighting.dayAmbient),
      nightAmbient: new THREE.Color(lighting.nightAmbient),
      dayGround: new THREE.Color(lighting.dayGround),
      nightGround: new THREE.Color(lighting.nightGround),
      dayKey: new THREE.Color(lighting.dayKey),
      twilightKey: new THREE.Color(lighting.twilightKey),
      nightKey: new THREE.Color(lighting.nightKey),
    };
    this.fog = new THREE.FogExp2(palette.dayHorizon, lighting.dayFogDensity);
    this.direction = new THREE.Vector3();
    this.elapsed = 0;
    this.daylight = 1;

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.ShaderMaterial({
        uniforms: uniformsFor(settings),
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.sky.name = 'Fort Sable atmosphere';
    this.sky.userData.mapHide = true;
    this.sky.frustumCulled = false;
    // At far depth and after opaque geometry, depth testing rejects covered sky pixels.
    // The dome is opaque, so Three still draws it before transparent objects.
    this.sky.renderOrder = 100;
  }

  apply(scene) {
    scene.background = this.fog.color;
    scene.fog = this.fog;
    scene.add(this.ambient, this.sun, this.sun.target, this.sky);
  }

  update(time, focus, dt = 0) {
    const { lighting, aurora, dust, stars, sun: sunlight, moon: moonlight } = this.settings;
    const colors = this.colors;
    const u = this.sky.material.uniforms;
    const sun = bodyDirection(u.sunDirection.value, time.hour, 6, 0.94, 0);
    const moon = bodyDirection(u.moonDirection.value, time.hour, 16.8, 0.77, -0.72);
    const day = smoothstep(sun.y, -0.36, 0.55);
    const night = 1 - day;
    const twilight = 1 - smoothstep(Math.abs(sun.y + 0.025), 0.025, 0.48);
    const auroraPresence = lerp(0.12, 1, smoothstep(night, 0.13, 0.90));
    this.daylight = day;
    this.elapsed += dt;

    const sunStrength = lighting.dayKeyIntensity * smoothstep(sun.y, -0.12, 0.61);
    const moonStrength = lighting.nightKeyIntensity * night;
    const keyStrength = sunStrength + moonStrength;
    const sunShare = keyStrength > 0 ? sunStrength / keyStrength : day;
    // Swing the shadow light smoothly above the horizon while it changes sides.
    // Following the intensity ratio here would make the shadows swing too fast at dusk.
    const headingMix = smoothstep(sun.y, -0.23, 0.28);
    this.direction.copy(moon).lerp(sun, headingMix);
    this.direction.y = Math.max(this.direction.y, 0.18) + 1.8 * headingMix * (1 - headingMix);
    this.direction.normalize();
    this.sun.position.copy(focus).addScaledVector(this.direction, 90);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.sun.color.copy(colors.dayKey).lerp(colors.twilightKey, twilight)
      .lerp(colors.nightKey, 1 - sunShare);
    this.sun.intensity = keyStrength;
    const auroraFill = night * auroraPresence * aurora.intensity;
    this.ambient.color.copy(colors.dayAmbient).lerp(colors.nightAmbient, night)
      .lerp(u.auroraBlue.value, Math.min(1, 0.14 * auroraFill));
    this.ambient.groundColor.copy(colors.dayGround).lerp(colors.nightGround, night);
    this.ambient.intensity = lerp(lighting.dayAmbientIntensity, lighting.nightAmbientIntensity, night)
      + lighting.auroraFill * auroraFill;

    u.zenithColor.value.copy(colors.dayZenith).lerp(colors.nightZenith, night);
    u.upperColor.value.copy(colors.dayUpper).lerp(colors.nightUpper, night);
    u.horizonColor.value.copy(colors.dayHorizon).lerp(colors.nightHorizon, night);
    u.groundColor.value.copy(u.horizonColor.value).multiplyScalar(0.54);
    this.fog.color.copy(u.horizonColor.value);
    this.fog.density = lerp(lighting.dayFogDensity, lighting.nightFogDensity, night)
      + dust.density * lighting.duskFogBoost * twilight;
    u.sunGlow.value = sunlight.intensity * smoothstep(sun.y, -0.095, 0.095);
    u.moonGlow.value = moonlight.intensity * smoothstep(moon.y, -0.015, 0.26)
      * smoothstep(night, 0.18, 0.86);
    u.starGlow.value = stars.intensity * smoothstep(night, 0.32, 0.92);
    u.starRotation.value = time.hour / 24;
    u.twilight.value = twilight;
    u.dustTime.value = this.elapsed * dust.speed;
    u.auroraGlow.value = aurora.intensity * auroraPresence;
    u.auroraTime.value = this.elapsed * aurora.speed;
  }
}
