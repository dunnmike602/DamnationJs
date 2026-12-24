import { LandingBackdrop } from './LandingBackdrop.js';

export class LoadingScreen {
  constructor() {
    this.root = document.querySelector('#loading');
    this.status = document.querySelector('#loading-status');
    this.error = document.querySelector('#loading-error');
    this.bar = document.querySelector('#loading-bar');
    this.timer = document.querySelector('#loading-timer');
    if (!this.root || !this.status || !this.error || !this.bar || !this.timer) {
      throw new Error('Loading screen is missing from the page.');
    }
    this.backdrop = new LandingBackdrop(this.root);
    this.backdrop.start();
    this.startedAt = performance.now();
    this.timerFrame = 0;
    this.tickTimer();
  }

  tickTimer() {
    const seconds = (performance.now() - this.startedAt) / 1000;
    this.timer.textContent = `${seconds.toFixed(2)} s`;
    this.timerFrame = requestAnimationFrame(() => this.tickTimer());
  }

  stopTimer() {
    if (this.timerFrame) cancelAnimationFrame(this.timerFrame);
    this.timerFrame = 0;
    const seconds = (performance.now() - this.startedAt) / 1000;
    this.timer.textContent = `${seconds.toFixed(2)} s`;
  }

  setStatus(message) {
    this.status.textContent = message;
  }

  /** Update the label and wait a frame so the browser can paint it. */
  async report(message) {
    this.setStatus(message);
    await new Promise((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }

  showError(message) {
    this.stopTimer();
    this.root.hidden = false;
    this.status.textContent = 'The wasteland failed to start.';
    this.bar.hidden = true;
    this.error.hidden = false;
    this.error.textContent = message || 'Unknown error';
  }

  hide() {
    this.stopTimer();
    this.backdrop.stop();
    this.root.hidden = true;
  }
}
