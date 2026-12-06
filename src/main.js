import { Game } from './core/Game.js';
import { LoadingScreen } from './ui/LoadingScreen.js';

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

  loading.setStatus('Loading physics…');
  await yieldFrame();

  const rapierModule = await import('@dimforge/rapier3d-compat');
  const RAPIER = rapierModule.default;
  await RAPIER.init();

  loading.setStatus('Raising the wasteland…');
  await yieldFrame();

  const game = new Game({ container, RAPIER });
  loading.setStatus('Loading the truck…');
  await yieldFrame();
  await game.ready();
  loading.hide();
  game.showMenu();
  game.start();
}

function yieldFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

boot().catch((error) => {
  console.error(error);
  loading.showError(error instanceof Error ? error.message : String(error));
});
