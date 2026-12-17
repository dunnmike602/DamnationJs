import { setFatalErrorContext, setFatalErrorSaver } from './FatalError.js';
import { setGameplaySettingsApplyHandler } from '../systems/GameplaySettingsSession.js';
import { silenceWorldAudio } from './gameSession.js';

/**
 * Tear down a Game. Stops the loop, removes listeners, and frees owned systems.
 * Safe to call more than once.
 * @param {import('./Game.js').Game} game
 */
export function disposeGame(game) {
  if (game._disposed) return;
  game._disposed = true;

  if (game.frame) {
    cancelAnimationFrame(game.frame);
    game.frame = 0;
  }
  game.playing = false;

  try {
    silenceWorldAudio(game);
  } catch {
    /* Audio may already be gone. */
  }

  game.menu?.hide?.();
  game.gameMenu?.hide?.();
  game.gameUi?.close?.();
  game.hud?.hide?.();
  game.controls?.hide?.();
  game.padAim?.sync?.(false);

  setFatalErrorContext(null);
  setFatalErrorSaver(null);
  setGameplaySettingsApplyHandler(null);

  game._unsubVideo?.();
  game._unsubVideo = null;
  game._unsubDebug?.();
  game._unsubDebug = null;

  for (const release of game._disposers || []) {
    try {
      release();
    } catch {
      /* Keep tearing down the rest. */
    }
  }
  game._disposers = [];

  game.resizeObserver?.disconnect?.();
  game.resizeObserver = null;

  game.worldProbe?.unbind?.();
  game.cameraRig?.dispose?.();
  game.input?.destroy?.();
  game.mapRendering?.dispose?.();
  game.perfStats?.dispose?.();
  game.physics?.dispose?.();
  game.renderer?.dispose?.();
  game.scene = null;
}
