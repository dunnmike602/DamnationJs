import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameMenu } from '../GameMenu.js';
import { MainMenu } from '../MainMenu.js';
import { BUTTON } from '../../input/bindings.js';
import { installFakeDom } from '../../core/__tests__/helpers/fakeDom.js';

let dom;

beforeEach(() => {
  dom = installFakeDom();
});

afterEach(() => {
  dom.restore();
});

/** @param {number[]} held Button indices that are held down. */
function makePad(held = []) {
  return {
    index: 0,
    id: 'Test Pad (STANDARD GAMEPAD)',
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, (_, i) => ({
      pressed: held.includes(i),
      value: held.includes(i) ? 1 : 0,
    })),
  };
}

/** The fake pad keeps the wake flag like the real manager does. */
function makeInput(getPad, { awake = true } = {}) {
  const gamepad = {
    settings: {},
    connected: true,
    awake,
    getPad() {
      const pad = getPad();
      if (pad) this.awake = true;
      return pad;
    },
  };
  return { gamepad, setActiveDevice: vi.fn() };
}

/** A menu object that has the real pad methods and stubs for everything else. */
function makeMenu(Menu, show) {
  const menu = Object.create(Menu.prototype);
  Object.assign(menu, {
    root: { hidden: true },
    backdrop: { start: vi.fn(), stop: vi.fn() },
    controlsScreen: null,
    view: 'main',
    focusIndex: 0,
    stickNavCooldown: 0,
    stickAudioCooldown: 0,
    prevCross: 0,
    prevCircle: 0,
    prevSquare: 0,
    prevDpadUp: 0,
    prevDpadDown: 0,
    prevDpadLeft: 0,
    prevDpadRight: 0,
    prevL1: 0,
    prevR1: 0,
    refreshContinue: vi.fn(),
    setView: vi.fn(),
    currentButtons: () => [{}],
    moveFocus: vi.fn(),
    activateFocused: vi.fn(),
    goBack: vi.fn(),
    onKeyDown: () => {},
  });
  show(menu);
  return menu;
}

const CASES = [
  ['MainMenu', MainMenu, (menu) => menu.show()],
  ['GameMenu', GameMenu, (menu) => menu.show(() => {})],
];

describe.each(CASES)('%s pad edges', (_name, Menu, show) => {
  it('ignores a Cross press that is already held when the menu opens', () => {
    const menu = makeMenu(Menu, show);
    const input = makeInput(() => makePad([BUTTON.cross]));
    menu.pollGamepad(input, 1 / 60);
    menu.pollGamepad(input, 1 / 60);
    expect(menu.activateFocused).not.toHaveBeenCalled();
  });

  it('ignores a Circle press that is already held when the menu opens', () => {
    const menu = makeMenu(Menu, show);
    const input = makeInput(() => makePad([BUTTON.circle]));
    menu.pollGamepad(input, 1 / 60);
    menu.pollGamepad(input, 1 / 60);
    expect(menu.goBack).not.toHaveBeenCalled();
  });

  it('activates the focused item on a new Cross press after the release', () => {
    const menu = makeMenu(Menu, show);
    let pad = makePad([BUTTON.cross]);
    const input = makeInput(() => pad);
    menu.pollGamepad(input, 1 / 60);
    pad = makePad();
    menu.pollGamepad(input, 1 / 60);
    expect(menu.activateFocused).not.toHaveBeenCalled();
    pad = makePad([BUTTON.cross]);
    menu.pollGamepad(input, 1 / 60);
    expect(menu.activateFocused).toHaveBeenCalledTimes(1);
  });

  it('activates the focused item on a Cross press when the menu opened with no button held', () => {
    const menu = makeMenu(Menu, show);
    let pad = makePad();
    const input = makeInput(() => pad);
    menu.pollGamepad(input, 1 / 60);
    pad = makePad([BUTTON.cross]);
    menu.pollGamepad(input, 1 / 60);
    expect(menu.activateFocused).toHaveBeenCalledTimes(1);
  });

  it('counts the press that makes the browser show the pad after a page load', () => {
    const menu = makeMenu(Menu, show);
    let pad = null;
    const input = makeInput(() => pad, { awake: false });
    menu.pollGamepad(input, 1 / 60);
    expect(menu.activateFocused).not.toHaveBeenCalled();
    pad = makePad([BUTTON.cross]);
    menu.pollGamepad(input, 1 / 60);
    expect(menu.activateFocused).toHaveBeenCalledTimes(1);
  });

  it('does not activate twice for one held press after the pad woke up', () => {
    const menu = makeMenu(Menu, show);
    let pad = null;
    const input = makeInput(() => pad, { awake: false });
    menu.pollGamepad(input, 1 / 60);
    pad = makePad([BUTTON.cross]);
    menu.pollGamepad(input, 1 / 60);
    menu.pollGamepad(input, 1 / 60);
    menu.pollGamepad(input, 1 / 60);
    expect(menu.activateFocused).toHaveBeenCalledTimes(1);
  });
});
