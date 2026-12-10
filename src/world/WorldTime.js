export const DAY_LENGTH_SECONDS = 60 * 60;
export const START_HOUR = 9;
export const START_SECONDS = (START_HOUR / 24) * DAY_LENGTH_SECONDS;

function wrap(value, span) {
  return ((value % span) + span) % span;
}

export class WorldTime {
  constructor({ dayLength = DAY_LENGTH_SECONDS, startHour = START_HOUR } = {}) {
    this.dayLength = dayLength;
    this._seconds = wrap((startHour / 24) * dayLength, dayLength);
    this.paused = false;
    this.listeners = new Set();
  }

  get seconds() {
    return this._seconds;
  }

  set seconds(value) {
    if (!Number.isFinite(value)) return;
    this._seconds = wrap(value, this.dayLength);
    this.notify();
  }

  get hour() {
    return (this._seconds / this.dayLength) * 24;
  }

  get timeOfDay() {
    return this._seconds / this.dayLength;
  }

  setHour(hour) {
    if (!Number.isFinite(hour)) return;
    this._seconds = wrap((hour / 24) * this.dayLength, this.dayLength);
    this.notify();
  }

  addHours(hours) {
    this.setHour(this.hour + hours);
  }

  advance(dt) {
    if (this.paused || !Number.isFinite(dt) || dt <= 0) return;
    this._seconds = wrap(this._seconds + dt, this.dayLength);
    this.notify();
  }

  format() {
    const whole = Math.floor(this.hour);
    const minutes = Math.min(59, Math.floor((this.hour - whole) * 60));
    return `${String(whole).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) listener(this);
  }
}
