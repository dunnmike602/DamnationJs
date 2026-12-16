import { Game } from './core/Game.js';
import { prefetchStartupModels } from './core/startupAssets.js';
import { LoadingScreen } from './ui/LoadingScreen.js';
import {
  installFullscreenListener,
  loadVideoSettings,
  syncFullscreen,
} from './systems/VideoSettings.js';

const loading = new LoadingScreen();

function showFault(error) {
  const fault = document.querySelector('#fault');
  const message = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  if (!fault || !message) return;
  fault.hidden = false;
  fault.textContent = message;
}

window.addEventListener('error', (event) => {
  showFault(event.error || event.message);
});

window.addEventListener('unhandledrejection', (event) => {
  showFault(event.reason);
});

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
  const rapierModule = await import('@dimforge/rapier3d-compat');
  const RAPIER = rapierModule.default;
  await RAPIER.init();

  await report('Building Fort Sable…');
  const game = new Game({ container, RAPIER });
  await game.ready(report);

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
  console.error(error);
  loading.showError(error instanceof Error ? error.message : String(error));
});
