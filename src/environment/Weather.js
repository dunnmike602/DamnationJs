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

export class Weather {
  constructor() {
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
    this.dust = new THREE.Points(
      dustGeometry,
      new THREE.PointsMaterial({
        color: 0xefe0c8,
        map: dustTexture(),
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
    scene.add(this.dust);
  }

  setDaylight(amount) {
    const day = Math.min(1, Math.max(0, amount));
    this.dust.material.opacity = 0.08 + day * 0.27;
  }

  update(dt, focus) {
    this.time += dt;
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
