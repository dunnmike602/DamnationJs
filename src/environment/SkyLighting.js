import * as THREE from 'three';

const SKY_VERTEX = `
  varying vec3 vDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vDir = worldPos.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT = `
  varying vec3 vDir;
  uniform vec3 zenithColor;
  uniform vec3 horizonColor;
  uniform vec3 groundColor;
  uniform vec3 sunColor;
  uniform vec3 sunDirection;
  uniform float sunGlow;
  void main() {
    vec3 dir = normalize(vDir);
    float height = dir.y;
    vec3 color = mix(groundColor, horizonColor, smoothstep(-0.28, 0.04, height));
    color = mix(color, zenithColor, smoothstep(0.0, 0.55, height));
    float facing = max(dot(dir, normalize(sunDirection)), 0.0);
    color += sunColor * pow(facing, 10.0) * sunGlow;
    color += sunColor * pow(facing, 420.0) * sunGlow;
    gl_FragColor = vec4(color, 1.0);
  }
`;

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function bodyDirection(hour) {
  const dayT = (hour - 6) / 12;
  const azimuth = dayT * Math.PI;
  const elevation = Math.sin(dayT * Math.PI);
  const horizontal = Math.cos(Math.asin(Math.min(1, Math.max(-1, elevation))));
  return new THREE.Vector3(
    Math.cos(azimuth) * horizontal,
    elevation,
    -Math.sin(azimuth) * horizontal,
  );
}

const SHADOW_MAP_SIZE = Object.freeze({ low: 1024, high: 2048 });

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

  constructor() {
    this.ambient = new THREE.HemisphereLight(0xc5d4e8, 0x8a6244, 0.55);
    this.sun = new THREE.DirectionalLight(0xfff2d8, 3.2);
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

    this.zenith = new THREE.Color();
    this.horizon = new THREE.Color();
    this.ground = new THREE.Color();
    this.sunTint = new THREE.Color();
    this.fogColor = new THREE.Color();
    this.dayZenith = new THREE.Color('#8eb4dc');
    this.nightZenith = new THREE.Color('#10182a');
    this.dayHorizon = new THREE.Color('#f0d7b4');
    this.sunsetHorizon = new THREE.Color('#ff8d55');
    this.nightHorizon = new THREE.Color('#1a2233');
    this.dayGround = new THREE.Color('#c49a72');
    this.nightGround = new THREE.Color('#14110e');
    this.noonColor = new THREE.Color('#fff2d8');
    this.warmColor = new THREE.Color('#ff8a3d');
    this.moonColor = new THREE.Color('#b7c4de');
    this.dayHemiGround = new THREE.Color('#8a6244');
    this.nightHemiGround = new THREE.Color('#14100c');
    this.direction = new THREE.Vector3();
    this.moonDirection = new THREE.Vector3();
    this.daylight = 1;

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(900, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: {
          zenithColor: { value: new THREE.Color('#8eb4dc') },
          horizonColor: { value: new THREE.Color('#e4d2b6') },
          groundColor: { value: new THREE.Color('#c49a72') },
          sunColor: { value: new THREE.Color('#fff2d8') },
          sunDirection: { value: new THREE.Vector3(0, 1, 0) },
          sunGlow: { value: 1 },
        },
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -2;

    const starPositions = new Float32Array(700 * 3);
    for (let i = 0; i < 700; i += 1) {
      const y = Math.random() * 0.82 + 0.08;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = Math.random() * Math.PI * 2;
      starPositions[i * 3] = Math.cos(theta) * ring * 520;
      starPositions[i * 3 + 1] = y * 520;
      starPositions[i * 3 + 2] = Math.sin(theta) * ring * 520;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.stars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        color: 0xf7f8ff,
        size: 1.5,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
      }),
    );
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1;

    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(11, 18, 14),
      new THREE.MeshBasicMaterial({ color: 0xf3f6fb, fog: false }),
    );
    this.moon.frustumCulled = false;
    this.moon.renderOrder = -1;
  }

  apply(scene) {
    this.scene = scene;
    scene.background = this.fogColor;
    scene.fog = new THREE.FogExp2(0xe4d2b6, 0.0017);
    scene.add(this.ambient, this.sun, this.sun.target, this.sky, this.stars, this.moon);
  }

  update(time, focus, camera) {
    const sun = bodyDirection(time.hour);
    const moon = bodyDirection((time.hour + 12) % 24);
    const day = smoothstep(-0.08, 0.22, sun.y);
    this.daylight = day;

    this.direction.copy(moon).lerp(sun, day);
    if (this.direction.lengthSq() < 1e-4) this.direction.set(0, 1, 0);
    this.direction.normalize();
    const lifted = this.direction.clone();
    lifted.y = Math.max(lifted.y, 0.18);
    lifted.normalize();

    this.sun.position.copy(focus).addScaledVector(lifted, 90);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();

    const warm = day * (1 - smoothstep(0.15, 0.72, sun.y));
    this.sunTint.copy(this.noonColor).lerp(this.warmColor, warm);
    this.sunTint.lerp(this.moonColor, 1 - day);
    const sunStrength = smoothstep(-0.02, 0.45, sun.y) * (2.1 + 1.5 * smoothstep(0.15, 0.75, sun.y));
    const moonStrength = 0.26 * smoothstep(0.0, 0.35, moon.y) * (1 - day);
    this.sun.color.copy(this.sunTint);
    this.sun.intensity = sunStrength + moonStrength;

    this.zenith.copy(this.dayZenith).lerp(this.nightZenith, 1 - day);
    this.horizon.copy(this.dayHorizon).lerp(this.sunsetHorizon, warm * 0.85);
    this.horizon.lerp(this.nightHorizon, 1 - day);
    this.ground.copy(this.dayGround).lerp(this.nightGround, 1 - day);
    this.ambient.color.copy(this.zenith);
    this.ambient.groundColor.copy(this.dayHemiGround).lerp(this.nightHemiGround, 1 - day);
    this.ambient.intensity = 0.08 + day * 0.5;

    this.fogColor.copy(this.horizon);
    if (this.scene) {
      this.scene.background = this.fogColor;
      this.scene.fog.color.copy(this.fogColor);
      this.scene.fog.density = 0.00155 + (1 - day) * 0.0007;
    }

    const uniforms = this.sky.material.uniforms;
    uniforms.zenithColor.value.copy(this.zenith);
    uniforms.horizonColor.value.copy(this.horizon);
    uniforms.groundColor.value.copy(this.ground);
    uniforms.sunColor.value.copy(this.sunTint);
    uniforms.sunDirection.value.copy(day > 0.35 ? sun : this.direction).normalize();
    uniforms.sunGlow.value = 0.15 + day * 0.85;
    this.sky.position.copy(camera.position);

    this.stars.position.copy(camera.position);
    this.stars.rotation.y = (time.hour / 24) * Math.PI * 2;
    this.stars.material.opacity = smoothstep(0.28, -0.02, sun.y);

    this.moonDirection.copy(moon).normalize();
    this.moon.position.copy(camera.position).addScaledVector(this.moonDirection, 640);
    this.moon.visible = moon.y > 0.04 && day < 0.75;
  }
}
