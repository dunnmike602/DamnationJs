function headingOf(quaternion) {
  const x = quaternion.x;
  const y = quaternion.y;
  const z = quaternion.z;
  const w = quaternion.w;
  const fx = 2 * (w * y + z * x);
  const fz = 1 - 2 * (x * x + y * y);
  return Math.atan2(fx, fz);
}

export class HUD {
  constructor() {
    this.root = document.querySelector('#hud');
    this.speed = document.querySelector('#speed');
    this.warning = document.querySelector('#hud-warning');
    this.compass = document.querySelector('#compass');
    this.needle = document.querySelector('#compass-needle');
    this.heading = document.querySelector('#compass-heading');
    this.ticks = document.querySelector('#compass-ticks');
    if (!this.root || !this.speed || !this.warning || !this.compass || !this.needle || !this.heading || !this.ticks) {
      throw new Error('Vehicle HUD is missing from the page.');
    }
    this.drawTicks();
  }

  drawTicks() {
    for (let step = 0; step < 72; step += 1) {
      const bearing = step * 5 * Math.PI / 180;
      const cardinal = step % 18 === 0;
      const major = step % 6 === 0;
      const inner = cardinal ? 64 : major ? 72 : 78;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(100 + Math.sin(bearing) * inner));
      line.setAttribute('y1', String(100 - Math.cos(bearing) * inner));
      line.setAttribute('x2', String(100 + Math.sin(bearing) * 86));
      line.setAttribute('y2', String(100 - Math.cos(bearing) * 86));
      line.setAttribute('stroke', cardinal ? '#e2b15a' : 'rgba(243, 236, 223, 0.75)');
      line.setAttribute('stroke-width', cardinal ? '2.4' : major ? '1.6' : '1');
      this.ticks.appendChild(line);
    }
  }

  show() {
    this.root.hidden = false;
    this.compass.hidden = false;
  }

  hide() {
    this.root.hidden = true;
    this.compass.hidden = true;
  }

  update(truck) {
    const mph = Math.abs(truck.physics.speed) / 0.44704;
    const label = truck.physics.speed < -1 ? `R ${Math.round(mph)}` : String(Math.round(mph));
    this.speed.textContent = label;
    this.warning.hidden = !truck.physics.flipped;

    const degrees = Math.round((headingOf(truck.object.quaternion) * 180) / Math.PI);
    const heading = (degrees + 360) % 360;
    this.needle.setAttribute('transform', `rotate(${heading} 100 100)`);
    this.heading.textContent = String(heading).padStart(3, '0');
  }
}
