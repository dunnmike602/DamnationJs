/**
 * Ring buffer of collision / material events for tests and debug.
 */
export class SimulationEventLogger {
  constructor(capacity = 256) {
    this.capacity = Math.max(1, capacity);
    /** @type {object[]} */
    this.events = [];
  }

  /**
   * @param {object} event
   */
  log(event) {
    const entry = {
      time: event.time ?? performance.now?.() ?? Date.now(),
      ...event,
    };
    this.events.push(entry);
    if (this.events.length > this.capacity) {
      this.events.splice(0, this.events.length - this.capacity);
    }
    return entry;
  }

  clear() {
    this.events.length = 0;
  }

  /** @param {(e: object) => boolean} [predicate] */
  list(predicate) {
    if (!predicate) return this.events.slice();
    return this.events.filter(predicate);
  }

  get size() {
    return this.events.length;
  }
}

export const simulationEventLogger = new SimulationEventLogger();
