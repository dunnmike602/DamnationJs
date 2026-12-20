import { Matrix4, Vector3 } from 'three';
import { removeColliderOutline } from '../../world/colliderOutline.js';
import { bodyColliders, designColliderOutline, markDesignInstancesDeleted } from './SceneBindings.js';

const COLLAPSED = new Vector3(0, 0, 0);

export function deleteSelection(selection, physics, importer) {
  const { target, binding } = selection;
  if (binding?.deleted || (target && !target.parent)) return false;
  const body = binding?.rigidBody;
  const colliders = new Set([...(binding?.colliders ?? []), ...bodyColliders(body)]);
  for (const collider of colliders) {
    if (collider.isValid?.() === false) continue;
    physics.world.removeCollider(collider, false);
    removeColliderOutline(designColliderOutline(collider));
  }
  // Keep the body handle valid for systems that still own a reference to it.
  body?.setEnabled(false);

  if (target) {
    if (!importer?.remove(target)) target.removeFromParent();
    if (binding) binding.deleted = true;
  } else {
    // Keep slot indices stable. Sibling instances and their physics links must not change.
    const matrix = new Matrix4();
    for (const { mesh, index } of binding.parts) {
      mesh.getMatrixAt(index, matrix);
      mesh.setMatrixAt(index, matrix.scale(COLLAPSED));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingBox = null;
      mesh.boundingSphere = null;
    }
    markDesignInstancesDeleted(binding);
  }
  binding?.afterDelete?.();
  return true;
}
