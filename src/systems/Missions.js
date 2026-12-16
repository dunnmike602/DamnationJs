/**
 * Mission tracker.
 * No missions are defined at this time. The tracker, the Field Kit tab and the
 * Game hooks stay in place so that missions can be added later.
 *
 * A mission is an object: { id, title, description, objectives?, location?, mapX?, mapZ? }.
 */
export class Missions {
  constructor() {
    this.reset();
  }

  /** Clear the active mission and the completed list (New Game). */
  reset() {
    /** @type {object | null} */
    this.active = null;
    /** @type {object[]} */
    this.completed = [];
  }

  get label() {
    return this.active ? this.active.title : 'No active job';
  }

  /**
   * Make a mission the active mission.
   * @param {object} mission
   */
  start(mission) {
    if (!mission) return;
    this.active = mission;
  }

  /**
   * Called every frame while the game plays. Add the rules that complete missions here.
   * @param {object} _truck
   */
  update(_truck) {
    if (!this.active) return;
  }

  completeActive() {
    if (!this.active) return;
    this.completed.push(this.active);
    this.active = null;
  }
}
