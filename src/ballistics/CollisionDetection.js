import { materialRegistry } from './MaterialRegistry.js';

/**
 * Normalize a Gun/Rapier hit into a collision record (no new physics).
 *
 * @param {object} hit
 * @param {import('three').Vector3} origin
 * @param {import('three').Vector3} direction
 * @param {{ registry?: import('./MaterialRegistry.js').MaterialRegistry, movableHint?: boolean }} [opts]
 */
export function buildCollision(hit, origin, direction, opts = {}) {
  const registry = opts.registry || materialRegistry;
  const point = origin.clone().addScaledVector(direction, hit.toi);
  const normal = hit.normal?.clone?.() || direction.clone().multiplyScalar(-1);
  if (normal.lengthSq() > 1e-8) normal.normalize();
  else normal.set(0, 1, 0);

  const classified = registry.classify(hit.body, {
    self: !!hit.self,
    movable: !!opts.movableHint,
    materialId: hit.self ? 'metal' : undefined,
  });

  return {
    point,
    normal,
    body: hit.body || null,
    toi: hit.toi,
    self: !!hit.self,
    materialId: classified.materialId,
    material: classified.material,
    tags: classified.tags,
    movable: classified.movable,
  };
}
