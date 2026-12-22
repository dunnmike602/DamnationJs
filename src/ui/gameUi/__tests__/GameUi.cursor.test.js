import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const screenSpies = vi.hoisted(() => ({
  cycleCategory: vi.fn(),
  cycleMapMode: vi.fn(),
}));

vi.mock('../InventoryScreen.js', () => ({
  bindInventoryScreen: () => ({ cycleCategory: screenSpies.cycleCategory }),
}));
vi.mock('../MissionsScreen.js', () => ({ bindMissionsScreen: () => ({}) }));
vi.mock('../MapScreen.js', () => ({
  bindMapScreen: () => ({ cycleMapMode: screenSpies.cycleMapMode }),
}));
vi.mock('../CharacterScreen.js', () => ({ bindCharacterScreen: () => ({}) }));

const { createGameUi } = await import('../GameUi.js');
const { BUTTON } = await import('../../../input/bindings.js');
const { fakeElement, installFakeDom } = await import('../../../core/__tests__/helpers/fakeDom.js');

let dom;
let root;
let cursor;

function makeRoot() {
  return fakeElement({
    querySelectorAll: () => [],
    querySelector: () => null,
    contains: () => false,
    dispatchEvent: vi.fn(),
  });
}

function makePad(pressed = []) {
  const buttons = Array.from({ length: 18 }, () => ({ pressed: false, value: 0 }));
  for (const index of pressed) buttons[index] = { pressed: true, value: 1 };
  return { axes: [0, 0, 0, 0], buttons };
}

function makeInput(pad) {
  const input = {
    pad,
    gamepad: { getPad: () => input.pad, settings: {} },
    setActiveDevice: vi.fn(),
  };
  return input;
}

beforeEach(() => {
  screenSpies.cycleCategory.mockClear();
  screenSpies.cycleMapMode.mockClear();
  dom = installFakeDom();
  root = makeRoot();
  dom.elements['#game-ui'] = root;
  cursor = dom.elements['#centre-cursor'];
  globalThis.document.elementFromPoint = () => null;
  vi.stubGlobal('PointerEvent', class PointerEvent {});
  vi.stubGlobal('HTMLCanvasElement', class HTMLCanvasElement {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  dom.restore();
});

describe('Field Kit shared cursor', () => {
  it('hides the shared cursor when the Field Kit opens', () => {
    const ui = createGameUi({});
    // The on-foot aim pip left the shared node visible.
    cursor.hidden = false;
    cursor.setAttribute('aria-hidden', 'false');
    ui.open('inventory');
    expect(cursor.hidden).toBe(true);
    expect(cursor.getAttribute('aria-hidden')).toBe('true');
  });

  it('hides the shared cursor when the Field Kit closes', () => {
    const ui = createGameUi({});
    ui.open('inventory');
    cursor.hidden = false;
    ui.close();
    expect(cursor.hidden).toBe(true);
  });

  it('leaves a hidden shared cursor alone', () => {
    const ui = createGameUi({});
    cursor.hidden = true;
    cursor.setAttribute('aria-hidden', 'true');
    ui.open('inventory');
    expect(cursor.hidden).toBe(true);
  });

  it('shows the pad cursor after a clear pad claim and hides it for the mouse', () => {
    const ui = createGameUi({});
    ui.open('inventory');
    const input = makeInput(makePad());
    // The first poll records the released buttons; the second poll has a fresh press.
    ui.pollGamepad(input, 1 / 60);
    input.pad = makePad([BUTTON.cross]);
    ui.pollGamepad(input, 1 / 60);
    expect(cursor.hidden).toBe(false);
    expect(root.classList.contains('is-pad-ui-cursor')).toBe(false);
    expect(globalThis.document.documentElement.classList.contains('is-pad-ui-cursor')).toBe(true);
    expect(input.setActiveDevice).toHaveBeenCalledWith('gamepad');

    root.emit('pointermove', { pointerType: 'mouse', movementX: 3, movementY: 0 });
    expect(cursor.hidden).toBe(true);
    expect(globalThis.document.documentElement.classList.contains('is-pad-ui-cursor')).toBe(false);
  });

  it('ignores pointer events that do not move', () => {
    const ui = createGameUi({});
    ui.open('inventory');
    const input = makeInput(makePad());
    ui.pollGamepad(input, 1 / 60);
    input.pad = makePad([BUTTON.cross]);
    ui.pollGamepad(input, 1 / 60);
    root.emit('pointermove', { pointerType: 'mouse', movementX: 0, movementY: 0 });
    expect(cursor.hidden).toBe(false);
  });

  it('uses L2 and R2 for Field Kit sections and L1 and R1 for the submenu', () => {
    const ui = createGameUi({});
    ui.open('inventory');
    const input = makeInput(makePad());
    ui.pollGamepad(input, 1 / 60);

    input.pad = makePad([BUTTON.r2]);
    ui.pollGamepad(input, 1 / 60);
    expect(ui.getActiveScreen()).toBe('missions');

    input.pad = makePad();
    ui.pollGamepad(input, 1 / 60);
    input.pad = makePad([BUTTON.l2]);
    ui.pollGamepad(input, 1 / 60);
    expect(ui.getActiveScreen()).toBe('inventory');

    input.pad = makePad();
    ui.pollGamepad(input, 1 / 60);
    input.pad = makePad([BUTTON.r1]);
    ui.pollGamepad(input, 1 / 60);
    expect(ui.getActiveScreen()).toBe('inventory');
    expect(screenSpies.cycleCategory).toHaveBeenCalledWith(1);

    ui.setScreen('map');
    input.pad = makePad();
    ui.pollGamepad(input, 1 / 60);
    input.pad = makePad([BUTTON.l1]);
    ui.pollGamepad(input, 1 / 60);
    expect(ui.getActiveScreen()).toBe('map');
    expect(screenSpies.cycleMapMode).toHaveBeenCalledWith(-1);
  });

  it('hides the pad cursor when the pad is not there any more', () => {
    const ui = createGameUi({});
    ui.open('inventory');
    const input = makeInput(makePad());
    ui.pollGamepad(input, 1 / 60);
    input.pad = makePad([BUTTON.cross]);
    ui.pollGamepad(input, 1 / 60);
    expect(cursor.hidden).toBe(false);
    input.pad = null;
    ui.pollGamepad(input, 1 / 60);
    expect(cursor.hidden).toBe(true);
  });
});
