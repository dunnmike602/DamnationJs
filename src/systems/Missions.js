export class Missions {
  constructor() {
    this.reset();
  }

  /** Return to the opening job (New Game). */
  reset() {
    this.active = {
      id: 'first-haul',
      title: 'First haul',
      description: 'Drive the truck out of the yard.',
    };
    this.completed = [];
  }

  get label() {
    return this.active ? this.active.title : 'No active job';
  }

  update(truck) {
    if (!this.active || !truck) return;
    const at = truck.object?.position
      || truck.physics?.body?.translation?.()
      || null;
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
    const distance = Math.hypot(at.x, at.z);
    if (this.active.id === 'first-haul' && distance > 40) {
      this.completeActive();
    }
  }

  completeActive() {
    if (!this.active) return;
    this.completed.push(this.active);
    this.active = null;
  }
}
