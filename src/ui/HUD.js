import * as THREE from 'three';

const NOTICE_TIME = 3000;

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
    this.unit = document.querySelector('#speed-unit');
    this.district = document.querySelector('#district');
    this.clock = document.querySelector('#clock');
    this.warning = document.querySelector('#hud-warning');
    this.notice = document.querySelector('#hud-notice');
    this.noticeUntil = 0;
    this.noticeStarted = 0;
    this.noticePoint = new THREE.Vector3();
    this.noticeWorld = null;
    this.compass = document.querySelector('#compass');
    this.needle = document.querySelector('#compass-needle');
    this.heading = document.querySelector('#compass-heading');
    this.coords = document.querySelector('#compass-coords');
    this.ticks = document.querySelector('#compass-ticks');
    this.target = document.querySelector('#target-hud');
    this.targetReticle = document.querySelector('#target-reticle');
    this.targetRange = document.querySelector('#target-range');
    this.targetStatus = document.querySelector('#target-status');
    this.targetCoords = document.querySelector('#target-coords');
    this.targetPoint = new THREE.Vector3();
    this.targetScreen = { x: 0, y: 0, ready: false };
    this.targetActive = false;
    this.displayMode = 'exterior';
    this.viewToggle = document.querySelector('#view-toggle');
    this.viewExterior = document.querySelector('#view-exterior');
    this.viewCockpit = document.querySelector('#view-cockpit');
    this.onDisplayMode = null;
    if (!this.root || !this.speed || !this.unit || !this.district || !this.clock || !this.warning || !this.notice || !this.compass || !this.needle || !this.heading || !this.coords || !this.ticks || !this.target || !this.targetReticle || !this.targetRange || !this.targetStatus || !this.targetCoords) {
      throw new Error('Vehicle HUD is missing from the page.');
    }
    this.viewExterior?.addEventListener('click', () => this.onDisplayMode?.('exterior'));
    this.viewCockpit?.addEventListener('click', () => this.onDisplayMode?.('cockpit'));
    this.setDisplayMode('exterior');
    this.drawTicks();
  }

  setDisplayMode(mode) {
    this.displayMode = mode === 'cockpit' ? 'cockpit' : 'exterior';
    this.viewExterior?.classList.toggle('active', this.displayMode === 'exterior');
    this.viewCockpit?.classList.toggle('active', this.displayMode === 'cockpit');
    this.viewExterior?.setAttribute('aria-pressed', this.displayMode === 'exterior' ? 'true' : 'false');
    this.viewCockpit?.setAttribute('aria-pressed', this.displayMode === 'cockpit' ? 'true' : 'false');
  }

  /** Cockpit is only available while seated in the truck. */
  setCockpitAvailable(available) {
    if (!this.viewCockpit) return;
    this.viewCockpit.hidden = !available;
    if (!available && this.displayMode === 'cockpit') {
      this.setDisplayMode('exterior');
    }
  }

  toggleTarget() {
    this.targetActive = !this.targetActive;
    this.target.hidden = !this.targetActive;
    if (!this.targetActive) {
      this.targetReticle.style.visibility = 'hidden';
      this.targetScreen.ready = false;
    }
    return this.targetActive;
  }

  setTargetVisible(on) {
    this.targetActive = !!on;
    this.target.hidden = !this.targetActive;
    if (!this.targetActive) {
      this.targetReticle.style.visibility = 'hidden';
      this.targetScreen.ready = false;
    }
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

  flash(message, worldPoint = null) {
    this.notice.textContent = message;
    this.notice.hidden = false;
    this.notice.style.visibility = 'visible';
    this.notice.style.opacity = '1';
    this.noticeStarted = performance.now();
    this.noticeUntil = this.noticeStarted + NOTICE_TIME;
    this.noticeWorld = worldPoint
      ? { x: worldPoint.x, y: worldPoint.y, z: worldPoint.z }
      : null;
  }

  show() {
    this.root.hidden = false;
    this.compass.hidden = false;
    if (this.viewToggle) this.viewToggle.hidden = false;
  }

  hide() {
    this.root.hidden = true;
    this.compass.hidden = true;
    if (this.viewToggle) this.viewToggle.hidden = true;
    this.notice.hidden = true;
    this.noticeUntil = 0;
    this.noticeStarted = 0;
    this.notice.textContent = '';
    this.notice.style.opacity = '';
    this.noticeWorld = null;
    this.setTargetVisible(false);
  }

  update(truck, districtName = '', clockLabel = '', camera = null, position = null, impact = null) {
    const mph = Math.abs(truck.physics.speed) / 0.44704;
    const label = truck.physics.speed < -1 ? `R ${Math.round(mph)}` : String(Math.round(mph));
    this.speed.textContent = label;
    this.unit.textContent = truck.physics.cruise == null ? 'mph' : 'cruise';
    this.district.textContent = districtName;
    this.clock.textContent = clockLabel;
    this.warning.hidden = !truck.physics.flipped;
    if (this.noticeUntil && performance.now() >= this.noticeUntil) {
      this.noticeUntil = 0;
      this.notice.hidden = true;
      this.notice.textContent = '';
      this.notice.style.visibility = '';
      this.notice.style.opacity = '';
      this.noticeStarted = 0;
      this.noticeWorld = null;
    } else if (!this.notice.hidden && camera) {
      this.placeNotice(truck, camera);
    }

    const degrees = Math.round((headingOf(truck.object.quaternion) * 180) / Math.PI);
    const heading = (degrees + 360) % 360;
    this.needle.setAttribute('transform', `rotate(${heading} 100 100)`);
    this.heading.textContent = String(heading).padStart(3, '0');
    const at = position ?? truck.object.position;
    this.coords.textContent = `${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}`;

    if (this.targetActive && camera) this.placeTarget(camera, impact);
    else if (!this.target.hidden) this.targetReticle.style.visibility = 'hidden';
  }

  placeTarget(camera, impact) {
    if (!impact?.point) {
      this.targetReticle.style.visibility = 'hidden';
      this.targetScreen.ready = false;
      this.targetStatus.textContent = 'NO SOLUTION';
      return;
    }

    this.targetPoint.copy(impact.point);
    this.targetPoint.project(camera);
    const behind = this.targetPoint.z > 1;
    const x = (this.targetPoint.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.targetPoint.y * 0.5 + 0.5) * window.innerHeight;
    const onScreen = !behind
      && x > 24 && x < window.innerWidth - 24
      && y > 24 && y < window.innerHeight - 24;

    this.targetRange.textContent = `${Math.round(impact.range)} m`;
    this.targetCoords.textContent = `${impact.point.x.toFixed(1)}  ${impact.point.y.toFixed(1)}  ${impact.point.z.toFixed(1)}`;
    this.targetStatus.textContent = impact.solid ? 'IMPACT LOCK' : 'BALLISTIC ARC';
    this.target.classList.toggle('target-solid', !!impact.solid);
    this.target.classList.toggle('target-soft', !impact.solid);

    if (!onScreen) {
      this.targetReticle.style.visibility = 'hidden';
      this.targetScreen.ready = false;
      return;
    }
    if (!this.targetScreen.ready) {
      this.targetScreen.x = x;
      this.targetScreen.y = y;
      this.targetScreen.ready = true;
    } else {
      this.targetScreen.x += (x - this.targetScreen.x) * 0.14;
      this.targetScreen.y += (y - this.targetScreen.y) * 0.14;
    }
    this.targetReticle.style.visibility = 'visible';
    this.targetReticle.style.left = `${this.targetScreen.x}px`;
    this.targetReticle.style.top = `${this.targetScreen.y}px`;
  }

  placeNotice(truck, camera) {
    if (this.noticeWorld) {
      this.noticePoint.set(this.noticeWorld.x, this.noticeWorld.y, this.noticeWorld.z);
    } else {
      const box = new THREE.Box3().setFromObject(truck.model || truck.object);
      this.noticePoint.set(
        (box.min.x + box.max.x) * 0.5,
        (box.min.y + box.max.y) * 0.5,
        (box.min.z + box.max.z) * 0.5,
      );
    }
    this.noticePoint.project(camera);
    if (this.noticePoint.z > 1) {
      this.notice.style.visibility = 'hidden';
      return;
    }
    const elapsed = Math.min(1, (performance.now() - this.noticeStarted) / NOTICE_TIME);
    const rise = elapsed * elapsed * (3 - 2 * elapsed);
    const fade = elapsed < 0.35 ? 1 : 1 - (elapsed - 0.35) / 0.65;
    const x = (this.noticePoint.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.noticePoint.y * 0.5 + 0.5) * window.innerHeight - rise * window.innerHeight * 0.58;
    this.notice.style.visibility = 'visible';
    this.notice.style.opacity = String(Math.max(0, fade));
    this.notice.style.left = `${x}px`;
    this.notice.style.top = `${y}px`;
    this.notice.style.transform = 'translate(-50%, -50%)';
  }
}
