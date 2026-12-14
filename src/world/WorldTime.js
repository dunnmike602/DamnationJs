export const DAY_LENGTH_SECONDS = 60 * 60;
export const START_HOUR = 9;
export const START_SECONDS = (START_HOUR / 24) * DAY_LENGTH_SECONDS;

/** Campaign calendar epoch: 1 January 2030 UTC. */
export const CALENDAR_EPOCH_YEAR = 2030;
export const CALENDAR_EPOCH_MONTH = 0;
export const CALENDAR_EPOCH_DAY = 1;

const MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

function wrap(value, span) {
  return ((value % span) + span) % span;
}

/**
 * @param {number} calendarDay Days since 2030-01-01
 */
export function formatCalendarDate(calendarDay) {
  const day = Math.max(0, Math.floor(Number(calendarDay) || 0));
  const base = Date.UTC(CALENDAR_EPOCH_YEAR, CALENDAR_EPOCH_MONTH, CALENDAR_EPOCH_DAY);
  const date = new Date(base + day * 86_400_000);
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[date.getUTCMonth()] ?? 'JAN';
  const yyyy = date.getUTCFullYear();
  return `${dd} ${mon} ${yyyy}`;
}

export class WorldTime {
  constructor({ dayLength = DAY_LENGTH_SECONDS, startHour = START_HOUR, calendarDay = 0 } = {}) {
    this.dayLength = dayLength;
    this._seconds = wrap((startHour / 24) * dayLength, dayLength);
    this.calendarDay = Math.max(0, Math.floor(calendarDay) || 0);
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
    if (!Number.isFinite(hours) || hours === 0) return;
    const next = this._seconds + (hours / 24) * this.dayLength;
    const days = Math.floor(next / this.dayLength);
    this.calendarDay = Math.max(0, this.calendarDay + days);
    this._seconds = wrap(next, this.dayLength);
    this.notify();
  }

  advance(dt) {
    if (this.paused || !Number.isFinite(dt) || dt <= 0) return;
    const next = this._seconds + dt;
    const days = Math.floor(next / this.dayLength);
    if (days !== 0) this.calendarDay = Math.max(0, this.calendarDay + days);
    this._seconds = wrap(next, this.dayLength);
    this.notify();
  }

  /** Reset clock and calendar to campaign start (09:00, 1 Jan 2030). */
  resetCampaign() {
    this._seconds = START_SECONDS;
    this.calendarDay = 0;
    this.notify();
  }

  format() {
    const whole = Math.floor(this.hour);
    const minutes = Math.min(59, Math.floor((this.hour - whole) * 60));
    return `${String(whole).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  formatDate() {
    return formatCalendarDate(this.calendarDay);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) listener(this);
  }
}
