export class Fuel {
  constructor() {
    this.capacity = 100;
    this.amount = 100;
    this.burnRate = 0.35;
  }

  update(dt, truck) {
    if (this.amount <= 0 || truck.input.throttle <= 0) return;
    this.amount = Math.max(0, this.amount - this.burnRate * dt);
  }
}
