import { afterEach, describe, expect, it } from 'vitest';
import { createGame } from './helpers/gameHarness.js';

let current = null;

afterEach(() => {
  current?.dispose();
  current = null;
});

/**
 * The order in which the constructor creates its fields.
 * Each system takes earlier systems as inputs, so a change to this order is a change to the dependencies.
 */
const FIELD_ORDER = [
  'container', 'playing', 'snapCamera', 'frame', 'stepper', 'lastTime',
  '_disposers', '_disposed',
  'renderer', 'frameInterval', 'nextFrameAt', 'perfStats', 'autoQuality',
  '_videoHudWorldMap', '_unsubVideo', '_unsubDebug',
  'scene', 'physics', 'state', 'world', 'renderScaleNow', 'truck', 'player',
  'cameraRig', 'centreCursor', 'interactHint', 'padAim',
  'enterPrompt', 'enterYes', 'enterNo', 'resetPrompt', 'resetYes', 'resetNo',
  'startPrompt', 'startYes', 'startNo',
  'workshopPrompt', 'workshopYes', 'workshopNo',
  'fastTravelPrompt', 'fastTravelYes', 'fastTravelNo', 'fastTravelLabel',
  'lastFootPose', 'input', 'hud', 'controls', 'menu', 'gameMenu', 'gamePaused',
  'inventory', 'missions', 'mapSystem', 'mapRendering', 'refreshMapHideList',
  'gameSave', 'worldProbe', 'prompts', 'leaveSequence', 'placeLabels', 'fastTravel',
  'gameUi', 'resizeObserver',
];

describe('construction order', () => {
  it('creates the fields in a fixed order', async () => {
    current = await createGame();
    expect(Object.keys(current.game)).toEqual(FIELD_ORDER);
  });

  it('creates every system before the systems that need it', async () => {
    current = await createGame();
    const order = Object.keys(current.game);
    const before = (first, second) => expect(order.indexOf(first)).toBeLessThan(order.indexOf(second));
    before('renderer', 'world');
    before('world', 'truck');
    before('truck', 'cameraRig');
    before('cameraRig', 'padAim');
    before('input', 'hud');
    before('hud', 'controls');
    before('controls', 'menu');
    before('inventory', 'mapRendering');
    before('refreshMapHideList', 'gameSave');
    before('gameSave', 'worldProbe');
    before('worldProbe', 'prompts');
    before('fastTravel', 'gameUi');
  });

  it('starts every field in a usable state', async () => {
    current = await createGame();
    const { game } = current;
    expect(game.playing).toBe(false);
    expect(game.snapCamera).toBe(true);
    expect(game.gamePaused).toBe(false);
    expect(game.lastFootPose).toBeNull();
    expect(game.inventory).toBeTruthy();
    expect(game.truck.inventory).toBe(game.inventory);
    expect(typeof game.refreshMapHideList).toBe('function');
    expect(typeof game.inventory.onChange).toBe('function');
  });

  it('binds the window keys and the resize event', async () => {
    current = await createGame();
    expect(current.dom.window.listeners.keydown.length).toBeGreaterThan(0);
    expect(current.dom.window.listeners.resize.length).toBeGreaterThan(0);
  });
});
