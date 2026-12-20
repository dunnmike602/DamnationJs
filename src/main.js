import { audioMixer } from './audio/AudioMixer.js';
import { Game } from './core/Game.js';
import { installFatalErrorHandlers, reportFatalError } from './core/FatalError.js';
import { prefetchStartupModels } from './core/startupAssets.js';
import sable from './environment/assets/sable_grid.json';
import { initializeSableTerrain } from './environment/sableTerrainData.js';
import { LoadingScreen } from './ui/LoadingScreen.js';
import {
  installFullscreenListener,
  loadVideoSettings,
  syncFullscreen,
} from './systems/VideoSettings.js';

const loading = new LoadingScreen();

installFatalErrorHandlers();
audioMixer.bindUserActivation(window);

async function boot() {
  const container = document.querySelector('#game');
  if (!container) {
    throw new Error('Missing #game');
  }

  installFullscreenListener();
  // Fullscreen needs a gesture; if the preference is on, retry on first click.
  const video = loadVideoSettings();
  if (video.fullscreen) {
    const enterOnce = async () => {
      window.removeEventListener('pointerdown', enterOnce);
      await syncFullscreen(true);
    };
    window.addEventListener('pointerdown', enterOnce, { once: true });
  }

  const report = (message) => loading.report(message);

  // Model files load in parallel with the physics engine and the scene set-up.
  prefetchStartupModels();

  await report('Loading physics engine…');
  const [rapierModule] = await Promise.all([
    import('@dimforge/rapier3d-compat'),
    initializeSableTerrain(),
  ]);
  const RAPIER = rapierModule.default;
  await RAPIER.init();

  await report(`Building Fort Sable (${sable.environmentId})…`);
  const design = import.meta.env.DEV ? await import('./development/design-mode/index.js') : null;
  const designInput = design?.installDesignInput();
  const game = new Game({ container, RAPIER });
  await game.ready(report);
  if (design) design.installDesignMode(game, designInput);

  await report('Compiling shaders…');
  await game.compileShaders();

  await report('Settling the compound…');
  loading.hide();
  game.showMenu();
  game.start();
  // Compile the shaders for the truck lights and the map in the background, while the menu is open.
  game.warmLighting();
}

boot().catch((error) => {
  loading.showError(error instanceof Error ? error.message : String(error));
  reportFatalError(error, 'startup');
});
