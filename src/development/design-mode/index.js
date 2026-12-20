import { DesignModeInput } from './DesignModeInput.js';
import { DesignModeManager } from './DesignModeManager.js';
import { bindDesignObject } from './SceneBindings.js';

export function installDesignInput() {
  return new DesignModeInput();
}

export function installDesignMode(game, input) {
  const mode = new DesignModeManager(game, input);
  input.mode = mode;
  game.designMode = mode;
  bindDesignObject(game.truck.object, {
    id: 'player-truck',
    name: 'Truck',
    type: 'Vehicle',
    asset: game.truck.model?.userData.designAsset,
    rigidBody: game.truck.physics.body,
    notice: 'Vehicle physics dimensions and suspension tuning are not changed by scene scale.',
    afterTransform: () => game.truck.physics.snapInterpolation(),
  });
  game._disposers.push(() => mode.dispose());
}
