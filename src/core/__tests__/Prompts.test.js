import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prompts } from '../Prompts.js';
import { codeFor } from '../../input/KeyBindingsRuntime.js';
import { resetRangeScore, rangeScore } from '../../world/fortSableRange.js';

function makeInput() {
  const keys = new Set();
  const pad = new Set();
  return {
    keys,
    pad,
    consume: vi.fn((code) => keys.delete(code)),
    consumePadAction: vi.fn((name) => pad.delete(name)),
  };
}

function makePrompts() {
  const elements = {
    enter: { hidden: true },
    reset: { hidden: true },
    start: { hidden: true },
    fastTravel: { hidden: true },
  };
  const input = makeInput();
  const hud = { flash: vi.fn() };
  const handlers = {
    beginDrive: vi.fn(),
    confirmFastTravel: vi.fn(),
    cancelFastTravel: vi.fn(() => {
      elements.fastTravel.hidden = true;
    }),
  };
  const prompts = new Prompts({ elements, input, hud, ...handlers });
  return { prompts, elements, input, hud, ...handlers };
}

describe('Workshop prompt', () => {
  it('opens the Field Kit when Y or the controller cross confirms it', () => {
    for (const answer of ['key', 'pad']) {
      const { prompts, elements, input } = makePrompts();
      const enterWorkshop = vi.fn();
      prompts.deps.enterWorkshop = enterWorkshop;
      elements.workshop = { hidden: true };
      prompts.showWorkshop();
      expect(prompts.anyVisible()).toBe(true);
      expect(prompts.isWorkshopVisible()).toBe(true);
      if (answer === 'key') input.keys.add(confirmKey());
      else input.pad.add('confirm');
      const state = prompts.handleInput(false);
      expect(state.workshop).toBe(true);
      expect(elements.workshop.hidden).toBe(true);
      expect(enterWorkshop).toHaveBeenCalledOnce();
    }
  });

  it('closes without opening the Field Kit when N or the controller circle cancels it', () => {
    for (const answer of ['key', 'pad']) {
      const { prompts, elements, input } = makePrompts();
      const enterWorkshop = vi.fn();
      prompts.deps.enterWorkshop = enterWorkshop;
      elements.workshop = { hidden: false };
      if (answer === 'key') input.keys.add(cancelKey());
      else input.pad.add('cancel');
      prompts.handleInput(true);
      expect(elements.workshop.hidden).toBe(true);
      expect(enterWorkshop).not.toHaveBeenCalled();
    }
  });
});

const confirmKey = () => codeFor('confirmPrompt');
const cancelKey = () => codeFor('cancelPrompt');

describe('Prompts visibility', () => {
  it('shows and hides each prompt', () => {
    const { prompts, elements } = makePrompts();
    expect(prompts.anyVisible()).toBe(false);
    prompts.showEnter();
    expect(elements.enter.hidden).toBe(false);
    expect(prompts.isEnterVisible()).toBe(true);
    prompts.showReset();
    prompts.showStart();
    expect(prompts.isResetVisible()).toBe(true);
    expect(prompts.isStartVisible()).toBe(true);
    prompts.hideEnter();
    prompts.hideReset();
    prompts.hideStart();
    expect(prompts.anyVisible()).toBe(false);
  });

  it('counts the fast travel prompt for anyVisible', () => {
    const { prompts, elements } = makePrompts();
    elements.fastTravel.hidden = false;
    expect(prompts.isFastTravelVisible()).toBe(true);
    expect(prompts.anyVisible()).toBe(true);
  });

  it('works when the page has no prompt elements', () => {
    const prompts = new Prompts({
      elements: { enter: null, reset: null, start: null, fastTravel: null },
      input: makeInput(),
      hud: { flash: vi.fn() },
      beginDrive: vi.fn(),
      confirmFastTravel: vi.fn(),
      cancelFastTravel: vi.fn(),
    });
    expect(() => {
      prompts.showEnter();
      prompts.showReset();
      prompts.showStart();
      prompts.hideEnter();
      prompts.hideReset();
      prompts.hideStart();
    }).not.toThrow();
    expect(prompts.anyVisible()).toBe(false);
    expect(prompts.handleInput(true)).toEqual({ offering: false, resetting: false, starting: false, workshop: false });
  });

  it('hides all prompts in a fixed order and cancels the fast travel prompt last', () => {
    const { prompts, elements, cancelFastTravel } = makePrompts();
    elements.enter.hidden = false;
    elements.reset.hidden = false;
    elements.start.hidden = false;
    elements.fastTravel.hidden = false;
    prompts.hideAll();
    expect(prompts.anyVisible()).toBe(false);
    expect(cancelFastTravel).toHaveBeenCalledOnce();
  });
});

describe('Prompts confirm and cancel', () => {
  beforeEach(() => {
    resetRangeScore();
  });

  it('confirms the start prompt with the key or the pad action', () => {
    for (const answer of ['key', 'pad']) {
      const { prompts, elements, input, hud } = makePrompts();
      elements.start.hidden = false;
      if (answer === 'key') input.keys.add(confirmKey());
      else input.pad.add('confirm');
      const state = prompts.handleInput(true);
      expect(state).toEqual({ offering: false, resetting: false, starting: true, workshop: false });
      expect(elements.start.hidden).toBe(true);
      expect(hud.flash).toHaveBeenCalledWith('Exercise Started');
    }
  });

  it('cancels the start prompt', () => {
    const { prompts, elements, input, hud } = makePrompts();
    elements.start.hidden = false;
    input.keys.add(cancelKey());
    prompts.handleInput(true);
    expect(elements.start.hidden).toBe(true);
    expect(hud.flash).not.toHaveBeenCalled();
  });

  it('confirms the reset prompt and resets the range', () => {
    const { prompts, elements, input, hud } = makePrompts();
    elements.reset.hidden = false;
    rangeScore.running = false;
    input.pad.add('confirm');
    const state = prompts.handleInput(true);
    expect(state.resetting).toBe(true);
    expect(elements.reset.hidden).toBe(true);
    expect(hud.flash).toHaveBeenCalledWith('RANGE RESET');
  });

  it('cancels the reset prompt', () => {
    const { prompts, elements, input, hud } = makePrompts();
    elements.reset.hidden = false;
    input.pad.add('cancel');
    prompts.handleInput(true);
    expect(elements.reset.hidden).toBe(true);
    expect(hud.flash).not.toHaveBeenCalled();
  });

  it('begins to drive on confirm of the enter prompt, and only on foot', () => {
    const foot = makePrompts();
    foot.elements.enter.hidden = false;
    foot.input.keys.add(confirmKey());
    expect(foot.prompts.handleInput(true).offering).toBe(true);
    expect(foot.beginDrive).toHaveBeenCalledOnce();

    const truck = makePrompts();
    truck.elements.enter.hidden = false;
    truck.input.keys.add(confirmKey());
    expect(truck.prompts.handleInput(false).offering).toBe(false);
    expect(truck.beginDrive).not.toHaveBeenCalled();
  });

  it('hides the enter prompt on cancel', () => {
    const { prompts, elements, input, beginDrive } = makePrompts();
    elements.enter.hidden = false;
    input.pad.add('cancel');
    prompts.handleInput(true);
    expect(elements.enter.hidden).toBe(true);
    expect(beginDrive).not.toHaveBeenCalled();
  });

  it('answers only the first open prompt: start, then reset, then enter', () => {
    const { prompts, elements, input, beginDrive } = makePrompts();
    elements.enter.hidden = false;
    elements.reset.hidden = false;
    elements.start.hidden = false;
    input.pad.add('confirm');
    const state = prompts.handleInput(true);
    expect(state).toEqual({ offering: true, resetting: true, starting: true, workshop: false });
    expect(elements.start.hidden).toBe(true);
    expect(elements.reset.hidden).toBe(false);
    expect(elements.enter.hidden).toBe(false);
    expect(beginDrive).not.toHaveBeenCalled();
  });

  it('does not read the pad action when the key already answered', () => {
    const { prompts, elements, input } = makePrompts();
    elements.start.hidden = false;
    input.keys.add(confirmKey());
    input.pad.add('confirm');
    prompts.handleInput(true);
    expect(input.pad.has('confirm')).toBe(true);
  });

  it('reads no input when no prompt is open', () => {
    const { prompts, input } = makePrompts();
    prompts.handleInput(true);
    expect(input.consumePadAction).not.toHaveBeenCalled();
  });
});

describe('Prompts fast travel input', () => {
  it('confirms and cancels through the handlers', () => {
    const { prompts, elements, input, confirmFastTravel, cancelFastTravel } = makePrompts();
    elements.fastTravel.hidden = false;
    input.pad.add('confirm');
    prompts.handleFastTravelInput();
    expect(confirmFastTravel).toHaveBeenCalledOnce();
    expect(cancelFastTravel).not.toHaveBeenCalled();
    input.keys.add(cancelKey());
    prompts.handleFastTravelInput();
    expect(cancelFastTravel).toHaveBeenCalledOnce();
  });

  it('reads no input when the prompt is closed', () => {
    const { prompts, input, confirmFastTravel } = makePrompts();
    input.pad.add('confirm');
    prompts.handleFastTravelInput();
    expect(confirmFastTravel).not.toHaveBeenCalled();
    expect(input.pad.has('confirm')).toBe(true);
  });
});
