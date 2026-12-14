import { LANDING_IMAGE_FILES } from 'virtual:landing-images';

const HOLD_MS = 10_000;

/**
 * @returns {string[]}
 */
function landingImageUrls() {
  const base = import.meta.env.BASE_URL || '/';
  return LANDING_IMAGE_FILES.map(
    (name) => `${base}images/landing/${encodeURIComponent(name)}`,
  );
}

/**
 * Dual-layer full-bleed backdrop that dissolves between images in public/images/landing.
 */
export class LandingBackdrop {
  /**
   * @param {HTMLElement} root Screen root (#menu or #loading)
   */
  constructor(root) {
    this.root = root;
    this.el = root.querySelector('.landing-backdrop');
    /** @type {HTMLElement[]} */
    this.layers = this.el
      ? Array.from(this.el.querySelectorAll('.landing-layer'))
      : [];
    this.urls = landingImageUrls();
    this.index = 0;
    this.active = 0;
    /** @type {ReturnType<typeof setTimeout> | 0} */
    this.timer = 0;
    this.running = false;

    if (this.layers.length >= 1 && this.urls.length >= 1) {
      this.layers[0].style.backgroundImage = `url("${this.urls[0]}")`;
      this.layers[0].classList.add('is-visible');
      if (this.layers[1]) this.layers[1].classList.remove('is-visible');
      for (const url of this.urls) {
        const img = new Image();
        img.src = url;
      }
    }
  }

  start() {
    if (this.running) return;
    if (this.urls.length < 2 || this.layers.length < 2) return;
    this.running = true;
    this.schedule();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = 0;
    }
  }

  schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.advance(), HOLD_MS);
  }

  advance() {
    if (!this.running || this.urls.length < 2) return;
    const next = (this.index + 1) % this.urls.length;
    const incoming = 1 - this.active;
    const nextLayer = this.layers[incoming];
    const prevLayer = this.layers[this.active];
    nextLayer.style.backgroundImage = `url("${this.urls[next]}")`;
    nextLayer.classList.add('is-visible');
    prevLayer.classList.remove('is-visible');
    this.active = incoming;
    this.index = next;
    this.schedule();
  }
}
