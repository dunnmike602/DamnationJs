import { vi } from 'vitest';
import { installFakeDom } from './fakeDom.js';
import { calls, resetCalls } from './fakes.js';

/**
 * Test harness that builds a real Game with fake collaborators.
 * Rendering, physics, the world, the vehicle, the player, the HUD and the menus are fakes.
 * Input, the world state, the save system, the inventory and the map system are real.
 *
 * Import this file first in a test file. It registers the mocks before Game is loaded.
 */

vi.mock('../../Renderer.js', async () => {
  const fakes = await import('./fakes.js');
  return { Renderer: fakes.FakeRenderer };
});

vi.mock('../../PhysicsWorld.js', async (importOriginal) => {
  const actual = await importOriginal();
  const fakes = await import('./fakes.js');
  return {
    ...actual,
    PhysicsWorld: class {
      constructor(RAPIER) {
        this.RAPIER = RAPIER;
        this.world = { free: fakes.track('physics.world.free') };
        this.dispose = fakes.track('physics.dispose', () => {
          this.world?.free?.();
          this.world = null;
        });
      }
    },
  };
});

vi.mock('../../World.js', async () => {
  const fakes = await import('./fakes.js');
  return { World: fakes.FakeWorld };
});

vi.mock('../../Camera.js', async () => {
  const fakes = await import('./fakes.js');
  return { Camera: fakes.FakeCamera };
});

vi.mock('../../../vehicle/Truck.js', async () => {
  const fakes = await import('./fakes.js');
  return { Truck: fakes.FakeTruck };
});

vi.mock('../../../player/Player.js', async (importOriginal) => {
  const actual = await importOriginal();
  const fakes = await import('./fakes.js');
  return { ...actual, Player: fakes.FakePlayer };
});

vi.mock('../../../ui/HUD.js', async () => {
  const fakes = await import('./fakes.js');
  return { HUD: fakes.fakeClass(() => fakes.makeHud()) };
});

vi.mock('../../../ui/Controls.js', async () => {
  const fakes = await import('./fakes.js');
  return { Controls: fakes.fakeClass(() => fakes.makeControls()) };
});

vi.mock('../../../ui/MainMenu.js', async () => {
  const fakes = await import('./fakes.js');
  return { MainMenu: fakes.fakeClass((options) => fakes.makeMenu('menu', options)) };
});

vi.mock('../../../ui/GameMenu.js', async () => {
  const fakes = await import('./fakes.js');
  return { GameMenu: fakes.fakeClass((options) => fakes.makeMenu('gameMenu', options)) };
});

vi.mock('../../../ui/gameUi/GameUi.js', async () => {
  const fakes = await import('./fakes.js');
  return { createGameUi: (hooks) => fakes.makeGameUi(hooks) };
});

vi.mock('../../../systems/map/render/MapRenderingSystem.js', async () => {
  const fakes = await import('./fakes.js');
  return { MapRenderingSystem: fakes.fakeClass(() => fakes.makeMapRendering()) };
});

vi.mock('../../../systems/PerfStats.js', async (importOriginal) => {
  const actual = await importOriginal();
  const fakes = await import('./fakes.js');
  return { ...actual, PerfStatsOverlay: fakes.fakeClass(() => fakes.makePerfStats()) };
});

vi.mock('../../../audio/AudioMixer.js', async (importOriginal) => {
  const actual = await importOriginal();
  const fakes = await import('./fakes.js');
  return { ...actual, audioMixer: fakes.makeAudioMixer() };
});

vi.mock('../../../world/clearSpawn.js', async () => ({
  findClearSpawnXZ: (_physics, options) => ({ x: options.x, z: options.z }),
}));

/**
 * Build a Game with fakes. The call log is empty when the function returns.
 * @returns {Promise<{
 *   game: any,
 *   dom: ReturnType<typeof installFakeDom>,
 *   calls: string[],
 *   constructionCalls: string[],
 *   dispose: () => void,
 * }>}
 */
export async function createGame() {
  const dom = installFakeDom();
  resetCalls();
  const { Game } = await import('../../Game.js');
  const game = new Game({ container: dom.container, RAPIER: {} });
  const constructionCalls = [...calls];
  resetCalls();
  return {
    game,
    dom,
    calls,
    constructionCalls,
    dispose: () => {
      game.dispose?.();
      dom.restore();
    },
  };
}

/**
 * Record the calls to some methods of an object in the shared call log.
 * The original method still runs.
 * @param {any} object
 * @param {string} label
 * @param {string[]} names
 */
export function trace(object, label, names) {
  for (const name of names) {
    const original = object[name].bind(object);
    object[name] = (...args) => {
      calls.push(`${label}.${name}`);
      return original(...args);
    };
  }
}

/**
 * Put the game in the playing state, on foot or in the truck.
 * @param {any} game
 * @param {{ onFoot?: boolean }} [options]
 */
export function startPlaying(game, { onFoot = true } = {}) {
  game.menu.hide();
  game.playing = true;
  if (onFoot) {
    game.player.spawnAt({ x: 0, z: 0, yaw: 0 });
    game.cameraRig.onFoot = true;
    game.input.setProfile('onFoot');
  } else {
    game.player.active = false;
    game.cameraRig.onFoot = false;
    game.input.setProfile('vehicle');
  }
}

export { calls, resetCalls };
