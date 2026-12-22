/**
 * Factor for the walk speed and the camera turn rate of the controller while the aim point is
 * over an interactable. A lower value makes it easier to stop on the target.
 */
export const HOTSPOT_SLOW = 0.3;

/**
 * NDC of a client point inside a canvas rectangle (same ray as a mouse at that point).
 * It returns the screen centre when the rectangle or the point is not valid.
 * @param {{ x: number, y: number } | null | undefined} point
 * @param {{ left: number, top: number, width: number, height: number } | null | undefined} rect
 * @returns {{ x: number, y: number }}
 */
export function padAimNdc(point, rect) {
  if (!rect || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return { x: 0, y: 0 };
  }
  return {
    x: ((point.x - rect.left) / rect.width) * 2 - 1,
    y: -((point.y - rect.top) / rect.height) * 2 + 1,
  };
}

/**
 * Keep a client point inside the bounds of the canvas.
 * @param {{ x: number, y: number }} point
 * @param {{ left: number, top: number, right: number, bottom: number }} bounds
 * @returns {{ x: number, y: number }}
 */
export function clampPadAim(point, bounds) {
  return {
    x: Math.min(bounds.right - 1, Math.max(bounds.left, point.x)),
    y: Math.min(bounds.bottom - 1, Math.max(bounds.top, point.y)),
  };
}

/**
 * The aim point of the controller on foot and in the truck. It owns the position, the slow-down state
 * and the shared `#centre-cursor` element while the aim is active.
 *
 * @typedef {object} PadAimDeps
 * @property {() => (HTMLElement | null)} getCanvas
 * @property {HTMLElement | null} centreCursor  Element shared with the Field Kit pad cursor.
 * @property {HTMLElement} root  Document element: it gets the `is-pad-aim` class and CSS variables.
 * @property {() => { width: number, height: number }} getViewport  Window size.
 * @property {() => boolean} isFieldKitOpen
 * @property {() => boolean} isWorldCursorHand
 * @property {() => void} hideInteractHint
 * @property {(scale: number) => void} setMoveScale  Scale the walk speed of the player.
 * @property {() => void} resetLookSmoothing
 */
export class PadAimCursor {
  /**
   * @param {PadAimDeps} deps
   */
  constructor(deps) {
    this.deps = deps;
    this.active = false;
    /** @type {number | null} */
    this.x = null;
    /** @type {number | null} */
    this.y = null;
    this.overInteract = false;
  }

  /**
   * Canvas client rect used for the bounds of the free cursor.
   * @returns {DOMRect | null}
   */
  bounds() {
    const canvas = this.deps.getCanvas();
    if (!canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
    return bounds;
  }

  /** Keep the free cursor inside the game canvas. */
  clamp() {
    const bounds = this.bounds();
    if (!bounds) return;
    const point = clampPadAim({ x: /** @type {number} */ (this.x), y: /** @type {number} */ (this.y) }, bounds);
    this.x = point.x;
    this.y = point.y;
  }

  /** Keep a truck cursor inside the window, including the dashboard. */
  clampToWindow() {
    const viewport = this.deps.getViewport();
    const maxX = Math.max(0, viewport.width - 1);
    const maxY = Math.max(0, viewport.height - 1);
    this.x = Math.min(maxX, Math.max(0, /** @type {number} */ (this.x)));
    this.y = Math.min(maxY, Math.max(0, /** @type {number} */ (this.y)));
  }

  /**
   * Move the truck cursor by a pixel delta, like a mouse.
   * @param {number} dx
   * @param {number} dy
   */
  moveBy(dx, dy) {
    if (!Number.isFinite(this.x) || !Number.isFinite(this.y)) this.resetToCentre();
    this.x = /** @type {number} */ (this.x) + dx;
    this.y = /** @type {number} */ (this.y) + dy;
    this.clampToWindow();
  }

  /** Place or reset the free cursor at the canvas centre. */
  resetToCentre() {
    const bounds = this.bounds();
    if (!bounds) {
      const viewport = this.deps.getViewport();
      this.x = viewport.width * 0.5;
      this.y = viewport.height * 0.5;
      return;
    }
    this.x = bounds.left + bounds.width * 0.5;
    this.y = bounds.top + bounds.height * 0.5;
  }

  /** Apply the client position to the aim pip and to the CSS variables. */
  applyDom() {
    if (!Number.isFinite(this.x) || !Number.isFinite(this.y)) return;
    const left = `${this.x}px`;
    const top = `${this.y}px`;
    this.deps.root.style.setProperty('--pad-aim-left', left);
    this.deps.root.style.setProperty('--pad-aim-top', top);
    const cursor = this.deps.centreCursor;
    if (cursor) {
      cursor.style.left = left;
      cursor.style.top = top;
    }
  }

  /**
   * NDC under the free cursor.
   * @returns {{ x: number, y: number }}
   */
  ndc() {
    const bounds = this.bounds();
    if (!bounds || this.x === null || this.y === null) return { x: 0, y: 0 };
    return padAimNdc({ x: this.x, y: this.y }, bounds);
  }

  /**
   * Set whether the aim point is over an interactable. Over a target, the walk is slow.
   * @param {boolean} over
   */
  setOver(over) {
    this.overInteract = over;
    this.deps.setMoveScale(this.moveScale());
  }

  /**
   * Factor for the walk speed and for the look stick.
   * @returns {number}
   */
  moveScale() {
    return this.overInteract ? HOTSPOT_SLOW : 1;
  }

  /**
   * Show or hide the aim pip. The Field Kit owns the shared cursor while it is open.
   * @param {boolean} want
   * @returns {boolean} True when the state changed.
   */
  sync(want) {
    if (want === this.active) {
      // Keep the truck cursor on screen if something hid the shared pip while aim stayed active.
      if (want && this.deps.centreCursor && !this.deps.isFieldKitOpen()) {
        this.deps.centreCursor.hidden = false;
        this.deps.centreCursor.setAttribute('aria-hidden', 'false');
        this.deps.root.classList.add('is-pad-aim');
      }
      return false;
    }
    this.active = want;
    const { root, centreCursor } = this.deps;
    root.classList.toggle('is-pad-aim', want);
    // When the Field Kit is open it owns #centre-cursor; do not hide it here.
    if (centreCursor && !this.deps.isFieldKitOpen()) {
      centreCursor.hidden = !want;
      centreCursor.setAttribute('aria-hidden', want ? 'false' : 'true');
    }
    const canvas = this.deps.getCanvas();
    if (canvas) {
      if (want) canvas.style.cursor = 'none';
      else canvas.style.cursor = this.deps.isWorldCursorHand() ? 'var(--cursor-hand)' : 'var(--cursor-rad)';
    }
    if (want) {
      this.resetToCentre();
      this.applyDom();
    } else {
      this.deps.hideInteractHint();
      this.overInteract = false;
      this.deps.setMoveScale(1);
    }
    return true;
  }
}
