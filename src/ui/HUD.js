export class HUD {
  constructor(onEngine) {
    this.root = document.querySelector('#hud');
    this.speed = document.querySelector('#speed');
    this.brake = document.querySelector('#lamp-brake');
    this.lights = document.querySelector('#lamp-lights');
    this.engine = document.querySelector('#engine-button');
    this.warning = document.querySelector('#hud-warning');
    if (!this.root || !this.speed || !this.brake || !this.lights || !this.engine || !this.warning) {
      throw new Error('Vehicle HUD is missing from the page.');
    }
    this.engine.addEventListener('click', () => {
      this.engine.blur();
      onEngine();
    });
  }

  show() {
    this.root.hidden = false;
  }

  hide() {
    this.root.hidden = true;
  }

  update(truck) {
    const mph = Math.abs(truck.physics.speed) / 0.44704;
    const label = truck.physics.speed < -1 ? `R ${Math.round(mph)}` : String(Math.round(mph));
    this.speed.textContent = label;
    this.brake.classList.toggle('on', truck.physics.handbrake || truck.physics.braking);
    this.lights.classList.toggle('on', truck.headlightsOn);
    this.engine.classList.toggle('on', truck.engineOn);
    this.engine.textContent = truck.engineOn ? 'Engine on' : 'Engine off';
    this.engine.setAttribute('aria-pressed', truck.engineOn ? 'true' : 'false');
    this.warning.hidden = !truck.physics.flipped;
  }
}
