import { describe, expect, it, vi } from 'vitest';
import {
  HOTSPOT_SLOW,
  PadAimCursor,
  clampPadAim,
  padAimNdc,
} from '../PadAimCursor.js';
import { fakeElement } from './helpers/fakeDom.js';

const RECT = { left: 100, top: 50, right: 1100, bottom: 650, width: 1000, height: 600 };

describe('padAimNdc', () => {
  it('maps the corners and the centre of the rectangle', () => {
    expect(padAimNdc({ x: 600, y: 350 }, RECT)).toEqual({ x: 0, y: 0 });
    expect(padAimNdc({ x: 100, y: 50 }, RECT)).toEqual({ x: -1, y: 1 });
    expect(padAimNdc({ x: 1100, y: 650 }, RECT)).toEqual({ x: 1, y: -1 });
  });

  it('returns the centre without a rectangle or with a bad point', () => {
    expect(padAimNdc({ x: 1, y: 1 }, null)).toEqual({ x: 0, y: 0 });
    expect(padAimNdc(null, RECT)).toEqual({ x: 0, y: 0 });
    expect(padAimNdc({ x: Number.NaN, y: 1 }, RECT)).toEqual({ x: 0, y: 0 });
    expect(padAimNdc({ x: 1, y: Number.POSITIVE_INFINITY }, RECT)).toEqual({ x: 0, y: 0 });
  });

  it('does not clamp a point outside the rectangle', () => {
    expect(padAimNdc({ x: 1600, y: 350 }, RECT).x).toBeCloseTo(2);
  });
});

describe('clampPadAim', () => {
  it('keeps a point that is inside', () => {
    expect(clampPadAim({ x: 500, y: 300 }, RECT)).toEqual({ x: 500, y: 300 });
  });

  it('moves a point inside, one pixel from the far edge', () => {
    expect(clampPadAim({ x: -10, y: 9999 }, RECT)).toEqual({ x: 100, y: 649 });
    expect(clampPadAim({ x: 9999, y: -10 }, RECT)).toEqual({ x: 1099, y: 50 });
  });
});

function makeCursor({ canvas = fakeElement(), fieldKitOpen = false, hand = false } = {}) {
  const centreCursor = fakeElement({ hidden: true });
  const root = fakeElement();
  const state = { canvas, fieldKitOpen, hand };
  const deps = {
    getCanvas: () => state.canvas,
    centreCursor,
    root,
    getViewport: () => ({ width: 800, height: 400 }),
    isFieldKitOpen: () => state.fieldKitOpen,
    isWorldCursorHand: () => state.hand,
    hideInteractHint: vi.fn(),
    setMoveScale: vi.fn(),
    resetLookSmoothing: vi.fn(),
  };
  if (canvas) canvas.getBoundingClientRect = () => ({ ...RECT });
  return { pad: new PadAimCursor(deps), deps, state, centreCursor, root };
}

describe('PadAimCursor geometry', () => {
  it('has no bounds without a canvas or with an empty canvas', () => {
    const none = makeCursor({ canvas: null });
    expect(none.pad.bounds()).toBeNull();
    const empty = makeCursor();
    empty.state.canvas.getBoundingClientRect = () => ({ ...RECT, width: 0 });
    expect(empty.pad.bounds()).toBeNull();
  });

  it('centres on the canvas, or on the window without bounds', () => {
    const { pad, state } = makeCursor();
    pad.resetToCentre();
    expect([pad.x, pad.y]).toEqual([600, 350]);
    state.canvas = null;
    pad.resetToCentre();
    expect([pad.x, pad.y]).toEqual([400, 200]);
  });

  it('moves like a mouse and stays inside the window', () => {
    const { pad } = makeCursor();
    pad.resetToCentre();
    pad.moveBy(40, -20);
    expect([pad.x, pad.y]).toEqual([640, 330]);
    pad.moveBy(-5000, 5000);
    expect([pad.x, pad.y]).toEqual([0, 399]);
  });

  it('clamps inside the canvas and ignores a missing canvas', () => {
    const { pad, state } = makeCursor();
    pad.x = -5;
    pad.y = 5000;
    pad.clamp();
    expect([pad.x, pad.y]).toEqual([100, 649]);
    state.canvas = null;
    pad.x = -5;
    pad.clamp();
    expect(pad.x).toBe(-5);
  });

  it('returns the NDC under the cursor, and the centre when there is no position', () => {
    const { pad } = makeCursor();
    expect(pad.ndc()).toEqual({ x: 0, y: 0 });
    pad.x = 100;
    pad.y = 50;
    expect(pad.ndc()).toEqual({ x: -1, y: 1 });
  });

  it('writes the position to the element and to the page variables', () => {
    const { pad, centreCursor, root } = makeCursor();
    pad.applyDom();
    expect(root.style.setProperty).not.toHaveBeenCalled();
    pad.x = 12;
    pad.y = 34;
    pad.applyDom();
    expect(root.style.setProperty).toHaveBeenCalledWith('--pad-aim-left', '12px');
    expect(root.style.setProperty).toHaveBeenCalledWith('--pad-aim-top', '34px');
    expect(centreCursor.style.left).toBe('12px');
    expect(centreCursor.style.top).toBe('34px');
  });
});

describe('PadAimCursor slow-down over a target', () => {
  it('has the full scale when the aim is not over a target', () => {
    const { pad } = makeCursor();
    expect(pad.moveScale()).toBe(1);
  });

  it('slows the walk and the look over a target', () => {
    const { pad, deps } = makeCursor();
    pad.setOver(true);
    expect(pad.overInteract).toBe(true);
    expect(pad.moveScale()).toBe(HOTSPOT_SLOW);
    expect(deps.setMoveScale).toHaveBeenLastCalledWith(HOTSPOT_SLOW);
  });

  it('uses a scale that is below one and above zero', () => {
    expect(HOTSPOT_SLOW).toBeLessThan(1);
    expect(HOTSPOT_SLOW).toBeGreaterThan(0);
  });

  it('returns to the full scale when the aim leaves the target', () => {
    const { pad, deps } = makeCursor();
    pad.setOver(true);
    pad.setOver(false);
    expect(pad.moveScale()).toBe(1);
    expect(deps.setMoveScale).toHaveBeenLastCalledWith(1);
  });
});

describe('PadAimCursor sync', () => {
  it('does nothing when the state does not change', () => {
    const { pad, centreCursor } = makeCursor();
    expect(pad.sync(false)).toBe(false);
    expect(centreCursor.hidden).toBe(true);
  });

  it('puts the shared cursor back if it was hidden while the aim stayed on', () => {
    const { pad, centreCursor, root } = makeCursor();
    pad.sync(true);
    centreCursor.hidden = true;
    root.classList.remove('is-pad-aim');
    expect(pad.sync(true)).toBe(false);
    expect(centreCursor.hidden).toBe(false);
    expect(centreCursor.getAttribute('aria-hidden')).toBe('false');
    expect(root.classList.contains('is-pad-aim')).toBe(true);
  });

  it('shows the pip at the centre when it turns on', () => {
    const { pad, centreCursor, root, state } = makeCursor();
    expect(pad.sync(true)).toBe(true);
    expect(pad.active).toBe(true);
    expect(root.classList.contains('is-pad-aim')).toBe(true);
    expect(centreCursor.hidden).toBe(false);
    expect(centreCursor.getAttribute('aria-hidden')).toBe('false');
    expect(state.canvas.style.cursor).toBe('none');
    expect([pad.x, pad.y]).toEqual([600, 350]);
    expect(centreCursor.style.left).toBe('600px');
  });

  it('hides the pip and clears the aim state when it turns off', () => {
    const { pad, deps, centreCursor, root, state } = makeCursor();
    pad.sync(true);
    pad.setOver(true);
    expect(pad.sync(false)).toBe(true);
    expect(root.classList.contains('is-pad-aim')).toBe(false);
    expect(centreCursor.hidden).toBe(true);
    expect(centreCursor.getAttribute('aria-hidden')).toBe('true');
    expect(state.canvas.style.cursor).toBe('var(--cursor-rad)');
    expect(deps.hideInteractHint).toHaveBeenCalled();
    expect(deps.setMoveScale).toHaveBeenLastCalledWith(1);
    expect(pad.overInteract).toBe(false);
    expect(pad.moveScale()).toBe(1);
  });

  it('gives the hand cursor back when the aim ends over a target', () => {
    const { pad, state } = makeCursor({ hand: true });
    pad.sync(true);
    pad.sync(false);
    expect(state.canvas.style.cursor).toBe('var(--cursor-hand)');
  });

  it('does not change the shared cursor while the Field Kit is open', () => {
    const { pad, centreCursor } = makeCursor({ fieldKitOpen: true });
    centreCursor.hidden = false;
    pad.sync(true);
    pad.sync(false);
    expect(centreCursor.hidden).toBe(false);
  });

  it('works without a canvas and without a shared cursor element', () => {
    const { pad, deps } = makeCursor({ canvas: null });
    deps.centreCursor = null;
    pad.deps = { ...deps, centreCursor: null };
    expect(() => {
      pad.sync(true);
      pad.sync(false);
    }).not.toThrow();
  });
});
