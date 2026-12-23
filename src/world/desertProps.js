import * as THREE from 'three';
import { loadGlb } from '../core/glbCache.js';
import { makeRng } from '../environment/rng.js';
import { terrainHeight, terrainSlope } from '../environment/terrainHeight.js';
import { fortSableTerrainBounds, onPad, onRoad, REGION } from './fortSable.js';
import { COMPOUND, PARADE_AT } from './fortSableLayout.js';
import { chunkBounds } from './chunks.js';
import { createMovableBody, markMovable, trackMovableInstances } from './movable.js';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import {
  WorldTag,
  groupsForTag,
  normalizeWorldTag,
} from './CollisionProtocol.js';
import { addColliderOutline } from './colliderOutline.js';

const TRI_LIMIT = 25000;
const SLOPE_LIMIT = 0.42;
/** Keep scatter clear of the skirt wall thickness (see Terrain.js walls). */
const TRAVERSABLE_INSET = 2.5;
/** Keep tippable plants clear of the fence so the truck cannot tip them from inside. */
const FORT_PROP_CLEAR = 20;

/** True when a point sits inside the playable terrain (inside world-edge walls). */
function insideTraversable(x, z) {
  const b = fortSableTerrainBounds();
  return x >= b.minX + TRAVERSABLE_INSET
    && x <= b.maxX - TRAVERSABLE_INSET
    && z >= b.minZ + TRAVERSABLE_INSET
    && z <= b.maxZ - TRAVERSABLE_INSET;
}

const MODELS = [
  { id: 'cactus1', file: 'cactus1.glb', target: 2.8, bury: 0.02, shadow: false, interaction: WorldTag.MOVABLE, material: 'vegetation' },
  { id: 'cactus2', file: 'cactus2.glb', target: 2.5, bury: 0.02, shadow: false, interaction: WorldTag.MOVABLE, material: 'vegetation' },
  { id: 'deadbush1', file: 'deadbush1.glb', target: 0.85, bury: 0.04, shadow: false, material: 'vegetation' },
  { id: 'grass1', file: 'grass1.glb', target: 0.55, bury: 0.02, shadow: false, material: 'vegetation' },
  { id: 'pear1', file: 'pear1.glb', target: 0.75, bury: 0.05, shadow: false, material: 'vegetation' },
  { id: 'pebbles1', file: 'pebbles1.glb', target: 0.2, bury: 0.15, shadow: false, interaction: WorldTag.MOVABLE, material: 'sand' },
  { id: 'rock1', file: 'rock1.glb', target: 1.3, bury: 0.12, shadow: true, interaction: WorldTag.MOVABLE, material: 'default' },
  { id: 'rock2', file: 'rock2.glb', target: 0.9, bury: 0.34, shadow: true, interaction: WorldTag.MOVABLE, material: 'default' },
  { id: 'sandstone1', file: 'sandstone1.glb', target: 4.6, bury: 0.16, shadow: true, interaction: WorldTag.BUILDING, material: 'sand' },
  { id: 'scrub1', file: 'scrub1.glb', target: 0.95, bury: 0.05, shadow: false, material: 'vegetation' },
];

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function triangleCount(geometry) {
  if (geometry.index) return geometry.index.count / 3;
  return geometry.attributes.position.count / 3;
}

function prepareModel(gltf, spec) {
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = child.geometry.clone();
    geometry.applyMatrix4(child.matrixWorld);
    parts.push({ geometry, material: child.material });
  });
  if (!parts.length) throw new Error(`Desert model ${spec.file} has no mesh.`);

  let triangles = 0;
  const box = new THREE.Box3();
  for (const part of parts) {
    triangles += triangleCount(part.geometry);
    part.geometry.computeBoundingBox();
    box.union(part.geometry.boundingBox);
  }
  if (triangles > TRI_LIMIT) {
    for (const part of parts) part.geometry.dispose();
    console.warn(`${spec.file} has ${Math.round(triangles)} triangles and was left out of the desert scatter.`);
    return null;
  }

  const height = box.max.y - box.min.y;
  if (height < 0.01) throw new Error(`Desert model ${spec.file} has no height.`);
  const center = box.getCenter(new THREE.Vector3());
  const sink = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);
  for (const part of parts) {
    part.geometry.applyMatrix4(sink);
    part.geometry.computeBoundingSphere();
  }

  const size = box.getSize(new THREE.Vector3());
  return {
    id: spec.id,
    parts,
    baseScale: spec.target / height,
    target: spec.target,
    bury: spec.bury,
    shadow: spec.shadow,
    interaction: normalizeWorldTag(spec.interaction),
    material: spec.material || 'default',
    size: { x: size.x, y: size.y, z: size.z },
  };
}

/** URLs of every model file that `loadDesertKit` reads. */
export function desertModelUrls() {
  return MODELS
    .filter((spec) => spec.id !== 'pebbles1')
    .map((spec) => `${import.meta.env.BASE_URL}models/desert/${spec.file}`);
}

export async function loadDesertKit(report = async () => {}) {
  const kit = new Map();
  const queueable = MODELS.filter((spec) => spec.id !== 'pebbles1');
  let index = 0;
  for (const spec of MODELS) {
    if (spec.id === 'pebbles1') {
      console.warn('pebbles1.glb has about 1.9 million triangles, so it is left out of the desert scatter.');
      continue;
    }
    index += 1;
    await report(`Loading desert model ${index}/${queueable.length}: ${spec.file}`);
    const url = `${import.meta.env.BASE_URL}models/desert/${spec.file}`;
    let gltf;
    try {
      gltf = await loadGlb(url);
    } catch (error) {
      throw new Error(`Desert model is missing ${spec.file}.`, { cause: error });
    }
    const prepared = prepareModel(gltf, spec);
    if (prepared) kit.set(spec.id, prepared);
  }
  if (!kit.has('scrub1')) throw new Error('Desert model is missing scrub1.glb.');
  return kit;
}

function nearFort(x, z, margin = FORT_PROP_CLEAR) {
  return x >= REGION.minX - margin
    && x <= REGION.maxX + margin
    && z >= REGION.minZ - margin
    && z <= REGION.maxZ + margin;
}

function blocked(x, z, slopeLimit = SLOPE_LIMIT) {
  // Edge chunks can extend past the walls; do not place props outside the driveable area.
  if (!insideTraversable(x, z)) return true;
  if (nearFort(x, z)) return true;
  if (onPad(x, z) || onRoad(x, z)) return true;
  return terrainSlope(x, z) > slopeLimit;
}

export function scatterPoints(key) {
  const bounds = chunkBounds(key);
  const rng = makeRng(hashString(`fort-sable:${key}`));
  const points = [];
  const cell = 120;

  const x0 = Math.floor(bounds.minX / cell);
  const x1 = Math.floor((bounds.maxX - 0.001) / cell);
  const z0 = Math.floor(bounds.minZ / cell);
  const z1 = Math.floor((bounds.maxZ - 0.001) / cell);
  for (let ix = x0; ix <= x1; ix += 1) {
    for (let iz = z0; iz <= z1; iz += 1) {
      const landmark = makeRng(hashString(`sand:${ix}:${iz}`));
      if (landmark() > 0.62) continue;
      const x = (ix + 0.5) * cell + (landmark() - 0.5) * 28;
      const z = (iz + 0.5) * cell + (landmark() - 0.5) * 28;
      if (x < bounds.minX || x >= bounds.maxX || z < bounds.minZ || z >= bounds.maxZ) continue;
      if (blocked(x, z, 0.5)) continue;
      points.push({
        id: 'sandstone1',
        x,
        z,
        yaw: landmark() * Math.PI * 2,
        vary: 0.85 + landmark() * 0.3,
      });
    }
  }

  const seeds = 4 + Math.floor(rng() * 5);
  for (let i = 0; i < seeds; i += 1) {
    const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
    const z = bounds.minZ + rng() * (bounds.maxZ - bounds.minZ);
    if (blocked(x, z)) continue;
    const roll = rng();
    const yaw = rng() * Math.PI * 2;
    const vary = 0.85 + rng() * 0.4;
    if (roll < 0.16) {
      points.push({ id: rng() < 0.5 ? 'cactus1' : 'cactus2', x, z, yaw, vary });
      if (rng() < 0.45) {
        const px = x + (rng() - 0.5) * 4;
        const pz = z + (rng() - 0.5) * 4;
        if (!blocked(px, pz) && px >= bounds.minX && px < bounds.maxX && pz >= bounds.minZ && pz < bounds.maxZ) {
          points.push({ id: 'pear1', x: px, z: pz, yaw: rng() * Math.PI * 2, vary: 0.85 + rng() * 0.4 });
        }
      }
    } else if (roll < 0.38) {
      points.push({ id: rng() < 0.55 ? 'scrub1' : 'deadbush1', x, z, yaw, vary });
      for (let n = 0; n < 2; n += 1) {
        const px = x + (rng() - 0.5) * 7;
        const pz = z + (rng() - 0.5) * 7;
        if (blocked(px, pz) || px < bounds.minX || px >= bounds.maxX || pz < bounds.minZ || pz >= bounds.maxZ) continue;
        points.push({
          id: rng() < 0.5 ? 'scrub1' : 'deadbush1',
          x: px,
          z: pz,
          yaw: rng() * Math.PI * 2,
          vary: 0.85 + rng() * 0.4,
        });
      }
    } else if (roll < 0.62) {
      const count = 2 + Math.floor(rng() * 3);
      for (let n = 0; n < count; n += 1) {
        const px = x + (rng() - 0.5) * 8;
        const pz = z + (rng() - 0.5) * 8;
        if (blocked(px, pz) || px < bounds.minX || px >= bounds.maxX || pz < bounds.minZ || pz >= bounds.maxZ) continue;
        points.push({
          id: rng() < 0.65 ? 'scrub1' : 'deadbush1',
          x: px,
          z: pz,
          yaw: rng() * Math.PI * 2,
          vary: 0.85 + rng() * 0.4,
        });
      }
    } else if (roll < 0.74) {
      if (terrainSlope(x, z) < 0.28) {
        points.push({ id: 'grass1', x, z, yaw, vary });
      }
    } else if (roll < 0.9) {
      const rockId = rng() < 0.55 ? 'rock2' : 'rock1';
      points.push({ id: rockId, x, z, yaw, vary });
      if (rng() < 0.4) {
        const px = x + (rng() - 0.5) * 3;
        const pz = z + (rng() - 0.5) * 3;
        if (!blocked(px, pz) && px >= bounds.minX && px < bounds.maxX && pz >= bounds.minZ && pz < bounds.maxZ) {
          points.push({ id: 'pebbles1', x: px, z: pz, yaw: rng() * Math.PI * 2, vary: 0.85 + rng() * 0.4 });
        }
      }
    }
  }

  for (let extra = 0; extra < 4; extra += 1) {
    const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
    const z = bounds.minZ + rng() * (bounds.maxZ - bounds.minZ);
    if (blocked(x, z)) continue;
    const pick = rng();
    let id = 'scrub1';
    if (pick < 0.22) id = rng() < 0.5 ? 'cactus1' : 'cactus2';
    else if (pick < 0.44) id = 'deadbush1';
    else if (pick < 0.66) id = 'pear1';
    else if (pick < 0.84) id = 'rock1';
    else id = 'rock2';
    points.push({
      id,
      x,
      z,
      yaw: rng() * Math.PI * 2,
      vary: 0.85 + rng() * 0.4,
    });
  }

  return points;
}

export function buildRoadClutter(kit, breaks) {
  const group = new THREE.Group();
  group.name = 'road-clutter';
  if (!kit || !breaks?.length) return group;

  const points = [];
  const push = (id, x, z, yaw, vary) => {
    if (!kit.has(id)) return;
    if (!insideTraversable(x, z)) return;
    if (nearFort(x, z)) return;
    points.push({ id, x, z, yaw, vary });
  };

  for (const spot of breaks) {
    const rng = makeRng(hashString(`road-clutter:${spot.x.toFixed(1)}:${spot.z.toFixed(1)}`));
    const reach = Math.max(0.8, spot.scale);
    if (spot.grow) {
      const plants = ['grass1', 'deadbush1', 'scrub1', 'cactus1', 'pear1'];
      const primary = plants[Math.floor(rng() * plants.length)];
      const tall = primary === 'cactus1' || primary === 'pear1';
      push(primary, spot.x, spot.z, rng() * Math.PI * 2, tall ? 0.32 + rng() * 0.18 : 0.55 + rng() * 0.35);
      push('grass1', spot.x + (rng() - 0.5) * 0.7, spot.z + (rng() - 0.5) * 0.7, rng() * Math.PI * 2, 0.6 + rng() * 0.45);
      if (rng() < 0.55) {
        const extra = plants[Math.floor(rng() * plants.length)];
        push(extra, spot.x + (rng() - 0.5) * 0.55, spot.z + (rng() - 0.5) * 0.55, rng() * Math.PI * 2, 0.4 + rng() * 0.3);
      }
      continue;
    }
    const stones = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < stones; i += 1) {
      push(
        'rock2',
        spot.x + (rng() - 0.5) * reach * 1.5,
        spot.z + (rng() - 0.5) * reach * 1.5,
        rng() * Math.PI * 2,
        0.14 + rng() * 0.24,
      );
    }
    if (rng() < 0.8) {
      push('grass1', spot.x + (rng() - 0.5) * reach, spot.z + (rng() - 0.5) * reach, rng() * Math.PI * 2, 0.7 + rng() * 0.55);
    }
    if (rng() < 0.62) {
      push('deadbush1', spot.x + (rng() - 0.5) * reach, spot.z + (rng() - 0.5) * reach, rng() * Math.PI * 2, 0.65 + rng() * 0.5);
    }
    if (rng() < 0.38) {
      push('scrub1', spot.x + (rng() - 0.5) * reach, spot.z + (rng() - 0.5) * reach, rng() * Math.PI * 2, 0.55 + rng() * 0.4);
    }
    if (spot.scale > 2.4 && rng() < 0.45 && Math.abs(spot.x) > 2.5) {
      push('scrub1', spot.x + (rng() - 0.5) * reach * 0.4, spot.z + (rng() - 0.5) * reach * 0.4, rng() * Math.PI * 2, 0.55 + rng() * 0.35);
    }
  }

  const buckets = new Map();
  for (const point of points) {
    if (!buckets.has(point.id)) buckets.set(point.id, []);
    buckets.get(point.id).push(point);
  }
  const dummy = new THREE.Object3D();
  for (const [id, list] of buckets) {
    const model = kit.get(id);
    for (const part of model.parts) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      mesh.userData.sharedGeometry = true;
      mesh.castShadow = model.shadow;
      mesh.receiveShadow = true;
      list.forEach((point, index) => {
        const scale = model.baseScale * point.vary;
        dummy.position.set(
          point.x,
          terrainHeight(point.x, point.z) - model.bury * model.target * point.vary,
          point.z,
        );
        dummy.rotation.set(0, point.yaw, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
  return group;
}

export function buildDesertChunk(key, kit, physics = null) {
  const group = new THREE.Group();
  group.name = `desert-${key}`;
  const named = [];
  const bodies = [];
  group.userData.movables = [];
  group.userData.physics = physics;
  if (!kit) return { group, named, bodies };

  const buckets = new Map();
  for (const point of scatterPoints(key)) {
    if (!kit.has(point.id)) continue;
    if (!buckets.has(point.id)) buckets.set(point.id, []);
    buckets.get(point.id).push(point);
  }

  /** @type {Map<string, object>} */
  const solidBodies = new Map();

  const dummy = new THREE.Object3D();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  for (const [id, list] of buckets) {
    const model = kit.get(id);
    const meshes = model.parts.map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      mesh.userData.sharedGeometry = true;
      mesh.castShadow = model.shadow;
      mesh.receiveShadow = true;
      if (model.interaction === WorldTag.MOVABLE) markMovable(mesh, true);
      if (model.interaction) mesh.userData.worldTag = model.interaction;
      group.add(mesh);
      return mesh;
    });

    list.forEach((point, index) => {
      const scale = model.baseScale * point.vary;
      const feetY = terrainHeight(point.x, point.z) - model.bury * model.target * point.vary;
      dummy.position.set(point.x, feetY, point.z);
      dummy.rotation.set(0, point.yaw, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      for (const mesh of meshes) mesh.setMatrixAt(index, dummy.matrix);

      if (!physics) return;
      const size = {
        x: Math.max(model.size.x * scale, 0.2),
        y: Math.max(model.size.y * scale, 0.2),
        z: Math.max(model.size.z * scale, 0.2),
      };
      const center = {
        x: point.x,
        y: feetY + size.y / 2,
        z: point.z,
      };
      euler.set(0, point.yaw, 0);
      quaternion.setFromEuler(euler);
      const materialId = model.material || 'default';
      const tag = model.interaction;

      if (tag === WorldTag.BUILDING || tag === WorldTag.RIDABLE) {
        const groups = groupsForTag(tag);
        const bodyKey = `${tag}:${materialId}`;
        let rockBody = solidBodies.get(bodyKey);
        if (!rockBody) {
          rockBody = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
          materialRegistry.registerBody(rockBody.handle, materialId, [tag]);
          solidBodies.set(bodyKey, rockBody);
          bodies.push(rockBody);
        }
        physics.world.createCollider(
          physics.RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
            .setTranslation(center.x, center.y, center.z)
            .setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w })
            .setFriction(0.95)
            .setRestitution(0.02)
            .setCollisionGroups(groups)
            .setSolverGroups(groups),
          rockBody,
        );
        addColliderOutline(group, {
          position: center,
          size,
          rotationY: point.yaw,
        });
      } else if (tag === WorldTag.MOVABLE) {
        const body = createMovableBody(physics, center, quaternion, size, materialId);
        bodies.push(body);
        trackMovableInstances(
          group,
          body,
          meshes.map((mesh) => ({
            mesh,
            index,
            base: dummy.matrix.clone(),
            scratch: new THREE.Matrix4(),
          })),
        );
      }
      // Unmarked props: no collider — truck and player pass through.
    });

    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  return { group, named, bodies };
}

/**
 * Three tippable cactuses on the parade ground (debug / feel targets).
 * @param {THREE.Object3D} parent
 * @param {Map<string, object> | null | undefined} kit
 * @param {{ RAPIER: object, world: object } | null | undefined} physics
 */
export function placeParadeCactuses(parent, kit, physics) {
  if (!parent || !kit?.has?.('cactus1') || !physics) return null;
  const model = kit.get('cactus1');
  const group = new THREE.Group();
  group.name = 'parade-cactuses';
  group.userData.movables = [];
  group.userData.physics = physics;

  const spots = [
    { x: PARADE_AT.x - 14, z: PARADE_AT.z - 10, yaw: 0.4, vary: 1 },
    { x: PARADE_AT.x + 12, z: PARADE_AT.z + 8, yaw: 1.9, vary: 0.92 },
    { x: PARADE_AT.x + 2, z: PARADE_AT.z - 18, yaw: 2.7, vary: 1.08 },
  ];

  const meshes = model.parts.map((part) => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, spots.length);
    mesh.userData.sharedGeometry = true;
    mesh.castShadow = model.shadow;
    mesh.receiveShadow = true;
    markMovable(mesh, true);
    mesh.userData.worldTag = WorldTag.MOVABLE;
    group.add(mesh);
    return mesh;
  });

  const dummy = new THREE.Object3D();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  // Parade slab top (ground box uses lift 0.04 + slab height 0.15).
  const groundY = COMPOUND.elevation + 0.19;
  spots.forEach((spot, index) => {
    const scale = model.baseScale * spot.vary;
    const feetY = groundY - model.bury * model.target * spot.vary;
    dummy.position.set(spot.x, feetY, spot.z);
    dummy.rotation.set(0, spot.yaw, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    for (const mesh of meshes) mesh.setMatrixAt(index, dummy.matrix);

    const size = {
      x: Math.max(model.size.x * scale, 0.2),
      y: Math.max(model.size.y * scale, 0.2),
      z: Math.max(model.size.z * scale, 0.2),
    };
    const center = {
      x: spot.x,
      y: feetY + size.y / 2,
      z: spot.z,
    };
    euler.set(0, spot.yaw, 0);
    quaternion.setFromEuler(euler);
    const body = createMovableBody(physics, center, quaternion, size, model.material || 'vegetation');
    trackMovableInstances(
      group,
      body,
      meshes.map((mesh) => ({
        mesh,
        index,
        base: dummy.matrix.clone(),
        scratch: new THREE.Matrix4(),
      })),
    );
  });

  for (const mesh of meshes) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  parent.add(group);
  return group;
}
