import { Group, InstancedMesh, Matrix4, Object3D } from 'three';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { loadGlb } from '../core/glbCache.js';
import rockData from '../environment/assets/sable_rock_placement.json';
import scrub from '../environment/assets/sable_vegetation_placement.json';
import rock01 from '../environment/assets/sable_rock_01.glb?url';
import rock02 from '../environment/assets/sable_rock_02.glb?url';
import rock03 from '../environment/assets/sable_rock_03.glb?url';
import rock04 from '../environment/assets/sable_rock_04.glb?url';
import rock05 from '../environment/assets/sable_rock_05.glb?url';
import { BUILDING_GROUPS, WorldTag } from './CollisionProtocol.js';

export const fortSableRockUrls = [rock01, rock02, rock03, rock04, rock05];
export const fortSableScrub = scrub;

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
          if (hull) world.createCollider(
            hull.setTranslation(e[12], e[13], e[14])
              .setFriction(0.9)
              .setCollisionGroups(BUILDING_GROUPS)
              .setSolverGroups(BUILDING_GROUPS),
            body,
          );
        }
      });
      instances.computeBoundingSphere();
      group.add(instances);
    });
  }
  return group;
}
