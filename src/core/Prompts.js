import { consumeAction } from '../input/KeyBindingsRuntime.js';
import { resetDummyTargets } from '../world/dummyTargets.js';
import { resetRangeScore, startRangeBout } from '../world/fortSableRange.js';

/** @param {{ hidden: boolean } | null | undefined} element */
function isShown(element) {
  return !!(element && !element.hidden);
}

/**
 * The yes / no prompts of the world: enter the truck, reset the range, start the exercise,
 * and fast travel. It shows and hides them, and it reads the confirm and cancel input.
 *
 * @typedef {object} PromptsDeps
 * @property {{
 *   enter: HTMLElement | null,
 *   reset: HTMLElement | null,
 *   start: HTMLElement | null,
 *   fastTravel: HTMLElement | null,
 *   workshop?: HTMLElement | null,
 * }} elements
 * @property {() => void} [enterWorkshop]  Confirm of the workshop prompt.
 * @property {any} input
 * @property {any} hud
 * @property {() => void} beginDrive  Confirm of the enter prompt.
 * @property {() => void} confirmFastTravel
 * @property {() => void} cancelFastTravel
 */
export class Prompts {
  /**
   * @param {PromptsDeps} deps
   */
  constructor(deps) {
    this.deps = deps;
  }

  isEnterVisible() {
    return isShown(this.deps.elements.enter);
  }

  isResetVisible() {
    return isShown(this.deps.elements.reset);
  }

  isStartVisible() {
    return isShown(this.deps.elements.start);
  }

  isFastTravelVisible() {
    return isShown(this.deps.elements.fastTravel);
  }

  isWorkshopVisible() {
    return isShown(this.deps.elements.workshop);
  }

  /** True when one of the prompts is open. */
  anyVisible() {
    return this.isEnterVisible()
      || this.isResetVisible()
      || this.isStartVisible()
      || this.isFastTravelVisible()
      || this.isWorkshopVisible();
  }

  showWorkshop() {
    if (this.deps.elements.workshop) this.deps.elements.workshop.hidden = false;
  }

  hideWorkshop() {
    if (this.deps.elements.workshop) this.deps.elements.workshop.hidden = true;
  }

  confirmWorkshop() {
    this.hideWorkshop();
    this.deps.enterWorkshop?.();
  }

  showEnter() {
    if (this.deps.elements.enter) this.deps.elements.enter.hidden = false;
  }

  showReset() {
    if (this.deps.elements.reset) this.deps.elements.reset.hidden = false;
  }

  showStart() {
    if (this.deps.elements.start) this.deps.elements.start.hidden = false;
  }

  hideEnter() {
    if (this.deps.elements.enter) this.deps.elements.enter.hidden = true;
  }

  hideReset() {
    if (this.deps.elements.reset) this.deps.elements.reset.hidden = true;
  }

  hideStart() {
    if (this.deps.elements.start) this.deps.elements.start.hidden = true;
  }

  /** Hide the enter, the reset, the start and the fast travel prompt, in this order. */
  hideAll() {
    this.hideEnter();
    this.hideReset();
    this.hideStart();
    this.hideWorkshop();
    this.deps.cancelFastTravel();
  }

  confirmReset() {
    this.hideReset();
    resetDummyTargets();
    resetRangeScore();
    this.deps.hud.flash('RANGE RESET');
  }

  confirmStart() {
    this.hideStart();
    startRangeBout();
    this.deps.hud.flash('Exercise Started');
  }

  /**
   * Read the confirm and cancel input for the open prompt. Only one prompt answers:
   * the start prompt first, then the reset prompt, then the enter prompt.
   * @param {boolean} onFoot  The enter prompt answers only for a player on foot.
   * @returns {{ offering: boolean, resetting: boolean, starting: boolean }}
   *   Which prompts were open before the answer.
   */
  handleInput(onFoot) {
    const { input } = this.deps;
    const offering = !!(onFoot && this.isEnterVisible());
    const resetting = this.isResetVisible();
    const starting = this.isStartVisible();
    const workshop = this.isWorkshopVisible();
    const confirmed = () => consumeAction(input, 'confirmPrompt') || input.consumePadAction('confirm');
    const cancelled = () => consumeAction(input, 'cancelPrompt') || input.consumePadAction('cancel');
    if (workshop) {
      if (confirmed()) this.confirmWorkshop();
      else if (cancelled()) this.hideWorkshop();
    } else if (starting) {
      if (confirmed()) this.confirmStart();
      if (cancelled()) this.hideStart();
    } else if (resetting) {
      if (confirmed()) this.confirmReset();
      if (cancelled()) this.hideReset();
    } else if (offering) {
      if (confirmed()) this.deps.beginDrive();
      if (cancelled()) this.hideEnter();
    }
    return { offering, resetting, starting, workshop };
  }

  /** Read the confirm and cancel input for the fast travel prompt (Field Kit open). */
  handleFastTravelInput() {
    if (!this.isFastTravelVisible()) return;
    const { input } = this.deps;
    if (consumeAction(input, 'confirmPrompt') || input.consumePadAction('confirm')) {
      this.deps.confirmFastTravel();
    }
    if (consumeAction(input, 'cancelPrompt') || input.consumePadAction('cancel')) {
      this.deps.cancelFastTravel();
    }
  }
}
