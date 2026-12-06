export class VehicleDamage {
  constructor() {
    this.health = 100;
  }

  apply(amount) {
    this.health = Math.max(0, this.health - amount);
  }

  get destroyed() {
    return this.health <= 0;
  }
}
