import { afterEach, describe, expect, it, vi } from 'vitest';
import { calls, createGame, resetCalls, startPlaying } from './helpers/gameHarness.js';
import { setFatalErrorContext, setFatalErrorSaver } from '../FatalError.js';

let current = null;

async function setup() {
  current = await createGame();
  return current;
}

afterEach(() => {
  current?.game?.dispose?.();
  current?.dispose();
  current = null;
  setFatalErrorContext(null);
  setFatalErrorSaver(null);
});

describe('Game.dispose', () => {
  it('stops the loop and marks the game disposed', async () => {
    const { game } = await setup();
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);
    game.frame = 11;
    startPlaying(game);
    resetCalls();
    game.dispose();
    vi.unstubAllGlobals();
    expect(cancel).toHaveBeenCalledWith(11);
    expect(game.frame).toBe(0);
    expect(game.playing).toBe(false);
    expect(game._disposed).toBe(true);
  });

  it('removes the window resize and pause key listeners', async () => {
    const { game, dom } = await setup();
    expect(dom.window.listeners.resize.length).toBeGreaterThan(0);
    expect(dom.window.listeners.keydown.length).toBeGreaterThan(0);
    game.dispose();
    expect(dom.window.listeners.resize || []).toHaveLength(0);
    // Input.destroy also removes its own keydown listener; none must remain.
    expect(dom.window.listeners.keydown || []).toHaveLength(0);
  });

  it('frees the renderer, physics, maps, camera and input', async () => {
    const { game } = await setup();
    const destroy = vi.spyOn(game.input, 'destroy');
    const unbind = vi.spyOn(game.worldProbe, 'unbind');
    resetCalls();
    game.dispose();
    expect(calls).toContain('renderer.dispose');
    expect(calls).toContain('physics.dispose');
    expect(calls).toContain('mapRendering.dispose');
    expect(calls).toContain('perfStats.dispose');
    expect(calls).toContain('cameraRig.dispose');
    expect(destroy).toHaveBeenCalledOnce();
    expect(unbind).toHaveBeenCalledOnce();
    expect(game.renderer.renderer).toBeNull();
    expect(game.physics.world).toBeNull();
    expect(game.scene).toBeNull();
  });

  it('hides the menus and clears the pad aim state', async () => {
    const { game } = await setup();
    game.menu.show();
    game.padAim.sync(true);
    expect(game.menu.visible).toBe(true);
    expect(game.padAim.active).toBe(true);
    game.dispose();
    expect(game.menu.visible).toBe(false);
    expect(game.padAim.active).toBe(false);
  });

  it('unsubscribes the video and debug settings listeners', async () => {
    const { game } = await setup();
    expect(typeof game._unsubVideo).toBe('function');
    expect(typeof game._unsubDebug).toBe('function');
    game.dispose();
    expect(game._unsubVideo).toBeNull();
    expect(game._unsubDebug).toBeNull();
  });

  it('is safe to call more than once', async () => {
    const { game } = await setup();
    resetCalls();
    game.dispose();
    const first = calls.filter((entry) => entry.endsWith('.dispose')).length;
    resetCalls();
    expect(() => game.dispose()).not.toThrow();
    expect(calls.filter((entry) => entry.endsWith('.dispose'))).toHaveLength(0);
    expect(first).toBeGreaterThan(0);
  });
});
