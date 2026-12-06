export class Missions {
  constructor() {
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
    if (!this.active) return;
    const distance = Math.hypot(truck.physics.position.x, truck.physics.position.z);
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
