import { Group, InstancedMesh, Matrix4, Object3D } from 'three';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { loadGlb } from '../core/glbCache.js';
import { sableAssetUrl } from '../environment/sableAssetUrls.js';
import rockData from '../environment/assets/sable_rock_placement.json';
import { BUILDING_GROUPS, WorldTag } from './CollisionProtocol.js';
import { bindDesignInstances } from '../development/design-mode/SceneBindings.js';

export const fortSableRockUrls = rockData.models.map(({ id }) => sableAssetUrl(`sable_${id}.glb`));
export { default as fortSableScrub } from '../environment/assets/sable_vegetation_placement.json';

export async function loadFortSableRocks({ RAPIER, world }) {
  const group = new Group();
  group.name = 'fort-sable-rocks';
  const models = await Promise.all(fortSableRockUrls.map(loadGlb));
  const transform = new Object3D();
  const matrix = new Matrix4();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(body.handle, 'concrete', [WorldTag.BUILDING]);

  for (const [index, model] of rockData.models.entries()) {
    const root = models[index].scene;
    root.updateMatrixWorld(true);
    const placements = rockData.placements.filter(({ model: id }) => id === model.id);
    const design = import.meta.env.DEV
      ? placements.map((placement) => ({ placement, parts: [], colliders: [], pivot: null }))
      : null;
    root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const instances = new InstancedMesh(mesh.geometry, mesh.material, placements.length);
      instances.name = model.id;
      instances.castShadow = true;
      instances.receiveShadow = true;
      placements.forEach(({ x, y, z, yaw, scale }, i) => {
        transform.position.set(x, y, z);
        transform.rotation.y = yaw;
        transform.scale.setScalar(scale);
        transform.updateMatrix();
        matrix.multiplyMatrices(transform.matrix, mesh.matrixWorld);
        instances.setMatrixAt(i, matrix);
        if (import.meta.env.DEV) {
          design[i].parts.push({ mesh: instances, index: i });
          design[i].pivot ??= transform.matrix.clone();
        }
        // Stones are visual. The larger formations are solid and use the mesh's convex envelope.
        if (scale >= 0.9) {
          const vertices = mesh.geometry.attributes.position;
          const points = new Float32Array(vertices.count * 3);
          const e = matrix.elements;
          for (let j = 0; j < vertices.count; j += 1) {
            const vx = vertices.getX(j);
            const vy = vertices.getY(j);
            const vz = vertices.getZ(j);
            points[j * 3] = e[0] * vx + e[4] * vy + e[8] * vz;
            points[j * 3 + 1] = e[1] * vx + e[5] * vy + e[9] * vz;
            points[j * 3 + 2] = e[2] * vx + e[6] * vy + e[10] * vz;
          }
          const hull = RAPIER.ColliderDesc.convexHull(points);
          if (hull) {
            const collider = world.createCollider(
              hull.setTranslation(e[12], e[13], e[14])
                .setFriction(0.9)
                .setCollisionGroups(BUILDING_GROUPS)
                .setSolverGroups(BUILDING_GROUPS),
              body,
            );
            if (import.meta.env.DEV) design[i].colliders.push(collider);
          }
        }
      });
      instances.computeBoundingSphere();
      group.add(instances);
    });
    if (import.meta.env.DEV) design.forEach(({ placement, parts, pivot, colliders }, i) => {
      bindDesignInstances(parts, {
        id: `${model.id}-${i}`, name: `${model.id} ${i + 1}`, type: 'Rock placement',
        asset: fortSableRockUrls[index], pivot, colliders, properties: { model: placement.model },
      });
    });
  }
  return group;
}
