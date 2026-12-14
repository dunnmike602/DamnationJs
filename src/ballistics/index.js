export {
  createMaterialProperties,
  DEFAULT_MATERIALS,
} from './MaterialProperties.js';
export { MaterialRegistry, materialRegistry } from './MaterialRegistry.js';
export { buildCollision } from './CollisionDetection.js';
export { resolveCollision, BULLET_AMMO_TAG } from './CollisionResolver.js';
export {
  isMovableCollision,
  handleMovableHit,
  movableStopResult,
} from './MovableObjectHandler.js';
export { SimulationEventLogger, simulationEventLogger } from './SimulationEventLogger.js';
export { ImpactEffectManager, impactEffectManager } from './ImpactEffectManager.js';
