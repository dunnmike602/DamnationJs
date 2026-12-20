import { Vector3 } from 'three';
import { BUILDING_GROUPS } from './CollisionProtocol.js';

/**
 * Add one collider for visible geometry, in world axes relative to the model's
 * origin. Door leaves use separate colliders so they can slide with the model.
 */
export function addModelSurfaceCollider(physics, body, model, excluded = new Set()) {
  const { RAPIER, world } = physics;
  const origin = model.getWorldPosition(new Vector3());
  model.updateWorldMatrix(true, true);
  const vertices = [];
  const indices = [];
  const point = new Vector3();
  function collect(part) {
    if (!part.visible || excluded.has(part)) return;
    const positions = part.isMesh && part.geometry.getAttribute('position');
    if (positions) {
      const base = vertices.length / 3;
      for (let i = 0; i < positions.count; i += 1) {
        point.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld).sub(origin);
        vertices.push(point.x, point.y, point.z);
      }
      const index = part.geometry.getIndex();
      for (let i = 0; i < (index?.count ?? positions.count); i += 1) {
        indices.push(base + (index ? index.getX(i) : i));
      }
    }
    for (const child of part.children) collect(child);
  }
  collect(model);
  if (!indices.length) return null;
  return world.createCollider(
    RAPIER.ColliderDesc.trimesh(
      new Float32Array(vertices), new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
    )
      .setTranslation(origin.x, origin.y, origin.z)
      .setFriction(0.95)
      .setCollisionGroups(BUILDING_GROUPS)
      .setSolverGroups(BUILDING_GROUPS),
    body,
  );
}
