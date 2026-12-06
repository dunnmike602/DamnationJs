import * as THREE from 'three';

function dustTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const gradient = context.createRadialGradient(32, 32, 2, 32, 32, 30);
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function skyGeometry() {
  const geometry = new THREE.SphereGeometry(720, 28, 16);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const top = new THREE.Color('#8d97a4');
  const horizon = new THREE.Color('#e4d2b6');
  const below = new THREE.Color('#c49a72');
  const color = new THREE.Color();

  for (let i = 0; i < position.count; i += 1) {
    const height = position.getY(i) / 720;
    if (height >= 0) color.copy(horizon).lerp(top, Math.min(height / 0.62, 1));
    else color.copy(horizon).lerp(below, Math.min(-height / 0.28, 1));
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export class Weather {
  constructor() {
    this.ambient = new THREE.HemisphereLight(0xffe4c4, 0x8a6244, 0.72);
    this.sun = new THREE.DirectionalLight(0xffc48a, 3.5);
    this.sun.castShadow = true;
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

    this.sky = new THREE.Mesh(
      skyGeometry(),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;

    this.span = 80;
    this.count = 360;
    this.seeds = new Float32Array(this.count * 3);
    for (let i = 0; i < this.count; i += 1) {
      this.seeds[i * 3] = Math.random() * this.span;
      this.seeds[i * 3 + 1] = Math.random() * 8 + 0.4;
      this.seeds[i * 3 + 2] = Math.random() * this.span;
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    const dustMap = dustTexture();
    this.dust = new THREE.Points(
      dustGeometry,
      new THREE.PointsMaterial({
        color: 0xefe0c8,
        map: dustMap,
        size: 0.7,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.dust.frustumCulled = false;
    this.time = 0;
  }

  apply(scene) {
    scene.background = new THREE.Color(0xe4d2b6);
    scene.fog = new THREE.FogExp2(0xe4d2b6, 0.0068);
    scene.add(this.ambient, this.sun, this.sun.target, this.sky, this.dust);
    this.follow(new THREE.Vector3());
  }

  follow(target) {
    this.sun.position.set(target.x + 58, target.y + 36, target.z + 22);
    this.sun.target.position.set(target.x, target.y, target.z);
    this.sun.target.updateMatrixWorld();
  }

  update(dt, focus, camera) {
    this.time += dt;
    this.sky.position.copy(camera.position);
    this.follow(focus);

    const positions = this.dust.geometry.attributes.position;
    const wind = this.time * 2.4;
    for (let i = 0; i < this.count; i += 1) {
      const baseX = this.seeds[i * 3] + wind;
      const x = ((baseX % this.span) + this.span) % this.span - this.span / 2;
      let z = this.seeds[i * 3 + 2] - this.span / 2;
      if (z < 8) z += this.span;
      positions.setXYZ(i, focus.x + x, focus.y + this.seeds[i * 3 + 1], focus.z + z);
    }
    positions.needsUpdate = true;
  }
}
