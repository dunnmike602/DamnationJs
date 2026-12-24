import { Group, InstancedMesh, Matrix4, Object3D, Vector3 } from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';
import { makeRng } from '../environment/rng.js';
import { createRoundedRockGeometry, ROCK_VARIANTS } from './rockSurface.js';
import { createRockMaterial, loadRockMaterialTextures } from './rockMaterial.js';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { loadGlb } from '../core/glbCache.js';
import { sableAssetUrl } from '../environment/sableAssetUrls.js';
import rockData from '../environment/assets/sable_rock_placement.json';
import { mountains } from '../environment/assets/sable_grid.json';
import fortSableScrub from '../environment/assets/sable_vegetation_placement.json';
import { BUILDING_GROUPS, WorldTag } from './CollisionProtocol.js';
import { bindDesignInstances } from '../development/design-mode/SceneBindings.js';
import {
  createCompanionPlacements,
  createLooseStonePlacements,
  hashPlacement,
} from './rockScatter.js';

export const fortSableRockUrls = rockData.models.map(({ id }) => sableAssetUrl(`sable_${id}.glb`));
export { fortSableScrub };

function variantForPlacement(placement) {
  return hashPlacement(placement, 'variant') % ROCK_VARIANTS.length;
}

function addHullCollider({ RAPIER, world, body, geometry, matrix }) {
  const vertices = geometry.attributes.position;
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
  if (!hull) return null;
  return world.createCollider(
    hull.setTranslation(e[12], e[13], e[14])
      .setFriction(0.9)
      .setCollisionGroups(BUILDING_GROUPS)
      .setSolverGroups(BUILDING_GROUPS),
    body,
  );
}

function placementMatrix(placement, meshMatrix, transform, matrix) {
  transform.position.set(placement.x, placement.y, placement.z);
  transform.rotation.set(0, placement.yaw, 0);
  transform.scale.set(placement.scale, placement.scale * (placement.scaleY ?? 1), placement.scale);
  transform.updateMatrix();
  return matrix.multiplyMatrices(transform.matrix, meshMatrix);
}

/**
 * Distances as multiples of the radius of a rock. At 60 degrees and 1080 p a rock is about
 * 21 px in radius where it changes to the simple shape, and under 3 px where it is hidden.
 */
const ROCK_SIMPLE_RATIO = 45;
const ROCK_HIDE_RATIO = 350;

export async function loadFortSableRocks({ RAPIER, world }, culler = null) {
  const group = new Group();
  group.name = 'fort-sable-rocks';
  const [models, rockTextures] = await Promise.all([
    Promise.all(fortSableRockUrls.map(loadGlb)),
    loadRockMaterialTextures().catch((error) => {
      console.warn('The rock surface textures could not be loaded. The original rock material remains in use.', error);
      return null;
    }),
  ]);
  const visualGeometry = new Map();
  const transform = new Object3D();
  const matrix = new Matrix4();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(body.handle, 'concrete', [WorldTag.BUILDING]);

  const companions = createCompanionPlacements();
  const looseStones = createLooseStonePlacements();
  const sources = [];

  const geometryFor = (sourceGeometry, modelIndex, variant, simple = false) => {
    const key = `${modelIndex}:${variant}:${simple}`;
    let geometry = visualGeometry.get(key);
    if (!geometry) {
      geometry = createRoundedRockGeometry(sourceGeometry, modelIndex + 1 + variant * 5, variant, simple);
      visualGeometry.set(key, geometry);
    }
    return geometry;
  };

  for (const [index, model] of rockData.models.entries()) {
    const root = models[index].scene;
    root.updateMatrixWorld(true);
    const placements = rockData.placements.filter(({ model: id }) => id === model.id);
    const design = import.meta.env.DEV
      ? placements.map((placement) => ({ placement, parts: [], colliders: [], pivot: null }))
      : null;
    root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const collisionGeometry = mesh.geometry;
      sources.push({ model: model.id, index, mesh, collisionGeometry });
      const materialCache = new Map();
      const materialFor = (geometry) => {
        geometry.computeBoundingBox();
        const rockHeight = geometry.boundingBox.max.y - geometry.boundingBox.min.y;
        const key = rockHeight.toFixed(3);
        if (!materialCache.has(key)) {
          materialCache.set(key, rockTextures ? createRockMaterial(mesh.material, rockTextures, rockHeight) : mesh.material);
        }
        return materialCache.get(key);
      };

      for (const shape of ROCK_VARIANTS) {
        const members = placements
          .map((placement, i) => ({ placement, i }))
          .filter(({ placement }) => variantForPlacement(placement) === shape.id);
        if (!members.length) continue;
        const rounded = geometryFor(collisionGeometry, index, shape.id);
        const instances = new InstancedMesh(rounded, materialFor(rounded), members.length);
        instances.name = shape.id === 0 ? model.id : `${model.id}-variant-${shape.id}`;
        instances.castShadow = true;
        instances.receiveShadow = true;
        members.forEach(({ placement, i }, slot) => {
          const { x, y, z, yaw, scale } = placement;
          transform.position.set(x, y, z);
          transform.rotation.set(0, yaw, 0);
          transform.scale.setScalar(scale);
          transform.updateMatrix();
          matrix.multiplyMatrices(transform.matrix, mesh.matrixWorld);
          instances.setMatrixAt(slot, matrix);
          if (import.meta.env.DEV) {
            design[i].parts.push({ mesh: instances, index: slot });
            design[i].pivot ??= transform.matrix.clone();
          }
          // Stones are visual. The larger formations are solid and use the mesh's convex envelope.
          if (scale >= 0.9) {
            const collider = addHullCollider({ RAPIER, world, body, geometry: collisionGeometry, matrix });
            if (collider && import.meta.env.DEV) design[i].colliders.push(collider);
          }
        });
        instances.computeBoundingSphere();
        group.add(instances);
        culler?.add(instances, {
          ratio: ROCK_HIDE_RATIO,
          farGeometry: geometryFor(collisionGeometry, index, shape.id, true),
          farRatio: ROCK_SIMPLE_RATIO,
        });
      }
    });
    if (import.meta.env.DEV) design.forEach(({ placement, parts, pivot, colliders }, i) => {
      bindDesignInstances(parts, {
        id: `${model.id}-${i}`, name: `${model.id} ${i + 1}`, type: 'Rock placement',
        asset: fortSableRockUrls[index], pivot, colliders, properties: { model: placement.model },
      });
    });
  }

  addScatteredRocks({
    group, sources, placements: companions, geometryFor, rockTextures, culler,
    name: 'rock-companion', shadows: true,
    collide: ({ RAPIER: physics, placement, visualGeometry, matrix: placed }) => {
      if (placement.type !== 'companion' || placement.scale < 0.9) return;
      addHullCollider({ RAPIER: physics, world, body, geometry: visualGeometry, matrix: placed });
    },
    RAPIER,
    transform,
    matrix,
  });

  addScatteredRocks({
    group, sources, placements: looseStones, geometryFor, rockTextures, culler,
    name: 'loose-stone', shadows: false,
    RAPIER,
    transform,
    matrix,
  });

  group.userData.companionCount = companions.length;
  group.userData.looseStoneCount = looseStones.length;

  const stones = await createRockBaseStones(culler).catch((error) => {
    console.warn('The stones around the rock bases could not be loaded.', error);
    return null;
  });
  if (stones) group.add(stones);
  return group;
}

/** Add instanced rocks that use the same shape variants and material as the placed rocks. */
function addScatteredRocks({
  group, sources, placements, geometryFor, rockTextures, culler, name, shadows, collide, RAPIER, transform, matrix,
}) {
  const buckets = new Map();
  for (const placement of placements) {
    const key = `${placement.model}:${placement.variant}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(placement);
  }
  for (const [key, members] of buckets) {
    const [modelId, variantText] = key.split(':');
    const variant = Number(variantText);
    for (const source of sources.filter(({ model }) => model === modelId)) {
      const geometry = geometryFor(source.collisionGeometry, source.index, variant);
      geometry.computeBoundingBox();
      const rockHeight = geometry.boundingBox.max.y - geometry.boundingBox.min.y;
      const material = rockTextures
        ? createRockMaterial(source.mesh.material, rockTextures, rockHeight)
        : source.mesh.material;
      const instances = new InstancedMesh(geometry, material, members.length);
      instances.name = `${name}-${modelId}-${variant}`;
      instances.castShadow = shadows;
      instances.receiveShadow = true;
      members.forEach((placement, i) => {
        placementMatrix(placement, source.mesh.matrixWorld, transform, matrix);
        instances.setMatrixAt(i, matrix);
        collide?.({ RAPIER, placement, visualGeometry: geometry, matrix });
      });
      instances.instanceMatrix.needsUpdate = true;
      instances.computeBoundingSphere();
      group.add(instances);
      culler?.add(instances, {
        ratio: ROCK_HIDE_RATIO,
        farGeometry: geometryFor(source.collisionGeometry, source.index, variant, true),
        farRatio: ROCK_SIMPLE_RATIO,
      });
    }
  }
}

/** Small stone clusters around the larger rocks. They are visual and have no collision. */
async function createRockBaseStones(culler) {
  const url = `${import.meta.env.BASE_URL}models/desert/stones1.glb`;
  const gltf = await loadGlb(url);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = child.geometry.clone();
    geometry.applyMatrix4(child.matrixWorld);
    parts.push({ geometry, material: child.material });
  });
  if (!parts.length) return null;

  const bounds = parts.reduce((box, part) => {
    part.geometry.computeBoundingBox();
    return box.union(part.geometry.boundingBox);
  }, parts[0].geometry.boundingBox.clone().makeEmpty());
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  for (const part of parts) {
    part.geometry.translate(-center.x, -bounds.min.y, -center.z);
    part.geometry.computeBoundingSphere();
  }

  const spots = [];
  for (const placement of rockData.placements) {
    if (placement.type === 'stones' || placement.scale < 0.45) continue;
    const rng = makeRng(hashPlacement(placement, 'base-stones'));
    const count = placement.type === 'outcrops' || placement.type === 'boulders'
      ? 3 + Math.floor(rng() * 2)
      : 1 + Math.floor(rng() * 2);
    const radius = placement.scale * 0.95;
    const start = rng() * Math.PI * 2;
    for (let i = 0; i < count; i += 1) {
      const angle = start + (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.9;
      const distance = radius + 0.15 + rng() * (0.35 + placement.scale * 0.55);
      const x = placement.x + Math.cos(angle) * distance;
      const z = placement.z + Math.sin(angle) * distance;
      const scale = (0.55 + rng() * 0.65) * Math.min(1.35, 0.65 + placement.scale * 0.45);
      spots.push({
        x,
        y: terrainHeight(x, z) - size.y * scale * 0.28,
        z,
        yaw: rng() * Math.PI * 2,
        scale,
      });
    }
  }
  if (!spots.length) return null;

  const group = new Group();
  group.name = 'fort-sable-rock-base-stones';
  const transform = new Object3D();
  for (const [partIndex, part] of parts.entries()) {
    const instances = new InstancedMesh(part.geometry, part.material, spots.length);
    instances.name = `rock-base-stones-${partIndex}`;
    instances.castShadow = false;
    instances.receiveShadow = true;
    spots.forEach((spot, i) => {
      transform.position.set(spot.x, spot.y, spot.z);
      transform.rotation.set(0, spot.yaw, 0);
      transform.scale.setScalar(spot.scale);
      transform.updateMatrix();
      instances.setMatrixAt(i, transform.matrix);
    });
    instances.instanceMatrix.needsUpdate = true;
    instances.computeBoundingSphere();
    group.add(instances);
    culler?.add(instances, { ratio: ROCK_HIDE_RATIO });
  }
  group.userData.stoneCount = spots.length;
  return group;
}

/** Scrub is thin, so it disappears in the distance sooner than a rock of the same size. */
const SCRUB_HIDE_RATIO = 260;

/** Metres in front of the mountains where scrub grows thicker. */
const FOOTHILL_METRES = 45;

function nearMountains({ x, z }) {
  return x > mountains.eastFoot - FOOTHILL_METRES || z > mountains.northFoot - FOOTHILL_METRES
    || (z < mountains.southFoot + FOOTHILL_METRES && x > mountains.southFrom);
}

/** Draw desert scrub from the imported patches, thicker toward the foothills. */
export async function loadFortSableScrub(culler = null) {
  const group = new Group();
  group.name = 'fort-sable-scrub';
  const [scrub, bush] = await Promise.all([
    loadGlb(`${import.meta.env.BASE_URL}models/desert/scrub1.glb`),
    loadGlb(`${import.meta.env.BASE_URL}models/desert/deadbush1.glb`),
  ]);
  const sources = [scrub.scene, bush.scene];
  const transform = new Object3D();
  const spots = [];
  for (const patch of fortSableScrub.patches) {
    const foothill = nearMountains(patch);
    const count = Math.max(1, Math.round(patch.density * (foothill ? 16 : 3)));
    const rng = makeRng(patch.shapeSeed >>> 0);
    for (let i = 0; i < count; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = rng() * patch.radius;
      const x = patch.x + Math.cos(angle) * radius;
      const z = patch.z + Math.sin(angle) * radius;
      spots.push({
        x, z, y: terrainHeight(x, z), yaw: rng() * Math.PI * 2,
        scale: 0.75 + rng() * 0.5, bush: rng() > 0.55,
      });
    }
  }
  for (const [index, source] of sources.entries()) {
    const chosen = spots.filter((spot) => spot.bush === (index === 1));
    source.updateMatrixWorld(true);
    source.traverse((child) => {
      if (!child.isMesh || !chosen.length) return;
      const geometry = child.geometry.clone();
      geometry.applyMatrix4(child.matrixWorld);
      const instances = new InstancedMesh(geometry, child.material, chosen.length);
      instances.name = index === 1 ? 'deadbush' : 'scrub';
      instances.castShadow = false;
      instances.receiveShadow = true;
      chosen.forEach((spot, i) => {
        transform.position.set(spot.x, spot.y, spot.z);
        transform.rotation.set(0, spot.yaw, 0);
        transform.scale.setScalar(spot.scale);
        transform.updateMatrix();
        instances.setMatrixAt(i, transform.matrix);
      });
      instances.instanceMatrix.needsUpdate = true;
      instances.computeBoundingSphere();
      group.add(instances);
      culler?.add(instances, { ratio: SCRUB_HIDE_RATIO });
    });
  }
  group.userData.scrubCount = spots.length;
  return group;
}
