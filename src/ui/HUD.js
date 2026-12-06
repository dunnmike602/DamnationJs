export class HUD {
  constructor() {
    this.root = document.querySelector('#hud');
    this.speed = document.querySelector('#speed');
    this.brake = document.querySelector('#lamp-brake');
    this.lights = document.querySelector('#lamp-lights');
    this.warning = document.querySelector('#hud-warning');
    if (!this.root || !this.speed || !this.brake || !this.lights || !this.warning) {
      throw new Error('Vehicle HUD is missing from the page.');
    }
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
    this.warning.hidden = !truck.physics.flipped;
  }
}
