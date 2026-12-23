import * as THREE from 'three';
import { terrainHeight } from './terrainHeight.js';
import { sableAssetUrl } from './sableAssetUrls.js';
import sable from './assets/sable_grid.json';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { BUILDING_GROUPS, GROUND_GROUPS, WorldTag } from '../world/CollisionProtocol.js';
import { bindDesignObject } from '../development/design-mode/SceneBindings.js';
import {
  addTerrainSurfaceAttributes,
  applyTerrainSurfaceMaterial,
  createRockInfluenceTexture,
  loadTerrainDetailTextures,
} from './terrainSurface.js';
import { createTerrainColorTextures, softenTerrainNormal } from './terrainColor.js';
import { setRoadEndFadeTexture } from '../world/fortSableRoad.js';
import { createCompanionPlacements } from '../world/rockScatter.js';
import rockData from './assets/sable_rock_placement.json';
import {
  SOUTH_DESERT_SQUARE,
  fortSableTerrainBounds,
  terrainBounds,
} from '../world/fortSable.js';
import { regionById } from '../world/regionCatalog.js';
import { RegionStreamer } from '../world/regionStreamer.js';

/**
 * @param {number[]} xs
 * @param {number[]} zs
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} uvBounds
 */
function buildHeightMesh(xs, zs, uvBounds) {
  const spanX = uvBounds.maxX - uvBounds.minX;
  const spanZ = uvBounds.maxZ - uvBounds.minZ;
  const segX = xs.length - 1;
  const segZ = zs.length - 1;
  const rows = zs.length;
  const positions = new Float32Array(xs.length * rows * 3);
  const uvs = new Float32Array(xs.length * rows * 2);
  const indices = new Uint32Array(segX * segZ * 6);

  for (let col = 0; col <= segX; col += 1) {
    for (let row = 0; row <= segZ; row += 1) {
      const x = xs[col];
      const z = zs[row];
      const index = col * rows + row;
      positions[index * 3] = x;
      positions[index * 3 + 1] = terrainHeight(x, z);
      positions[index * 3 + 2] = z;
      uvs[index * 2] = (x - uvBounds.minX) / spanX;
      uvs[index * 2 + 1] = (z - uvBounds.minZ) / spanZ;
    }
  }

  for (let col = 0, index = 0; col < segX; col += 1) {
    for (let row = 0; row < segZ; row += 1) {
      const a = col * rows + row;
      const b = a + rows;
      indices.set([a, a + 1, b, a + 1, b + 1, b], index);
      index += 6;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return { geometry, positions, indices };
}

export class Terrain {
  heightAt(x, z) {
    return terrainHeight(x, z);
  }

  async loadMaterials() {
    if (!this.mesh) this.loadRegion('fort-sable');
    const loader = new THREE.TextureLoader();
    const maps = { map: 'albedo', normalMap: 'normal', roughnessMap: 'roughness', aoMap: 'ao' };
    const textures = await Promise.all(Object.entries(maps).map(async ([name, type]) => {
      const url = sableAssetUrl(`sable_terrain_${type}.png`);
      const texture = await loader.loadAsync(url);
      if (import.meta.env.DEV) texture.userData.designAsset = url;
      texture.flipY = false;
      texture.colorSpace = name === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = 8;
      return [name, texture];
    }));
    this.fortMaterial.setValues(Object.fromEntries(textures));
    this.fortMaterial.color.set(0xffffff);
    this.fortMaterial.needsUpdate = true;

    try {
      const albedo = textures.find(([name]) => name === 'map')[1];
      const normal = textures.find(([name]) => name === 'normalMap')[1];
      const colors = createTerrainColorTextures(albedo.image, this.bounds);
      this.fortMaterial.map = colors.color;
      this.fortMaterial.normalMap = softenTerrainNormal(normal.image, this.bounds);
      this.roadEndFadeTexture = colors.fade;
      setRoadEndFadeTexture(colors.fade);
      albedo.dispose();
      normal.dispose();
    } catch (error) {
      console.warn('The terrain colour adjustments could not be applied. The original terrain maps remain in use.', error);
    }

    try {
      const detail = await loadTerrainDetailTextures(this.fortMaterial.map?.anisotropy || 8);
      const influence = createRockInfluenceTexture(this.bounds, [
        ...rockData.placements,
        ...createCompanionPlacements(),
      ]);
      applyTerrainSurfaceMaterial(this.fortMaterial, detail, influence);
      this.detailTextures = detail;
      this.rockInfluenceTexture = influence;
    } catch (error) {
      console.warn('The detailed terrain material could not be loaded. The base terrain material remains in use.', error);
    }
    this.materialsReady = true;
  }

  constructor(physics, bounds) {
    const { RAPIER, world } = physics;
    const fortBounds = fortSableTerrainBounds();
    const playable = bounds ?? terrainBounds();
    this.physics = physics;
    this.bounds = fortBounds;
    this.playableBounds = playable;
    this.loadedRegions = new Map();
    this.root = new THREE.Group();
    this.root.name = 'terrain-regions';
    this.mesh = null;
    this.desertMesh = null;
    this.materialsReady = false;
    this.fortMaterial = new THREE.MeshStandardMaterial({ color: 0xb49774, roughness: 1, metalness: 0 });
    this.desertMaterial = new THREE.MeshStandardMaterial({ color: 0xc5a372, roughness: 1, metalness: 0 });

    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    materialRegistry.registerBody(groundBody.handle, 'sand');
    this.body = groundBody;

    const spanX = playable.maxX - playable.minX;
    const spanZ = playable.maxZ - playable.minZ;
    const centerX = (playable.minX + playable.maxX) / 2;
    const centerZ = (playable.minZ + playable.maxZ) / 2;
    const wallTop = sable.maxElevation + 36;
    const wallBottom = sable.minElevation - 4;
    const wallHeight = wallTop - wallBottom;
    const thickness = 2;
    const walls = [
      { x: playable.maxX, z: centerZ, hx: thickness, hz: spanZ / 2 },
      { x: playable.minX, z: centerZ, hx: thickness, hz: spanZ / 2 },
      { x: centerX, z: playable.maxZ, hx: spanX / 2, hz: thickness },
      { x: centerX, z: playable.minZ, hx: spanX / 2, hz: thickness },
    ];
    const wallBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // Playable-area skirt walls: absorb bullet ammo (no ricochet back into the map).
    materialRegistry.registerBody(wallBody.handle, 'absorption', [WorldTag.BUILDING]);
    for (const wall of walls) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(wall.hx, wallHeight / 2, wall.hz)
          .setTranslation(wall.x, (wallTop + wallBottom) / 2, wall.z)
          .setFriction(0.6)
          .setCollisionGroups(BUILDING_GROUPS)
          .setSolverGroups(BUILDING_GROUPS),
        wallBody,
      );
    }

    this.streamer = new RegionStreamer(this);
    // The two built regions are neighbours, so the opening view loads both.
    this.loadRegion('fort-sable');
    this.loadRegion('sable-training-area');
  }

  /**
   * @param {string} id
   */
  isRegionLoaded(id) {
    return this.loadedRegions.has(id);
  }

  loadedMeshes() {
    return [...this.loadedRegions.values()].map((entry) => entry.mesh);
  }

  /**
   * @param {number} x
   * @param {number} z
   */
  streamAt(x, z) {
    this.streamer.update(x, z);
  }

  /**
   * @param {string} id
   */
  loadRegion(id) {
    if (this.loadedRegions.has(id)) return;
    const region = regionById(id);
    if (!region?.built) return;
    if (id === 'fort-sable') this.loadFortRegion();
    else if (id === 'sable-training-area') this.loadTrainingRegion();
  }

  /**
   * @param {string} id
   */
  unloadRegion(id) {
    const entry = this.loadedRegions.get(id);
    if (!entry) return;
    this.root.remove(entry.mesh);
    entry.mesh.geometry.dispose();
    if (entry.collider) this.physics.world.removeCollider(entry.collider, true);
    this.loadedRegions.delete(id);
    if (id === 'fort-sable') this.mesh = null;
    if (id === 'sable-training-area') this.desertMesh = null;
  }

  loadFortRegion() {
    const { RAPIER, world } = this.physics;
    const { x: xs, z: zs } = sable;
    const fortMesh = buildHeightMesh(xs, zs, this.bounds);
    addTerrainSurfaceAttributes(fortMesh.geometry);
    const mesh = new THREE.Mesh(fortMesh.geometry, this.fortMaterial);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.root.add(mesh);
    const collider = world.createCollider(
      RAPIER.ColliderDesc.trimesh(fortMesh.positions, fortMesh.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(1.05)
        .setRestitution(0)
        .setCollisionGroups(GROUND_GROUPS)
        .setSolverGroups(GROUND_GROUPS),
      this.body,
    );
    this.mesh = mesh;
    this.loadedRegions.set('fort-sable', { mesh, collider });
    if (import.meta.env.DEV) bindDesignObject(mesh, {
      id: 'fort-sable-terrain',
      type: 'Generated terrain',
      asset: 'src/environment/assets/sable_grid.json',
      colliders: [collider],
      notice: 'Terrain preview and collision updated. Authored height queries, roads and world bounds remain fixed.',
      properties: { environmentId: sable.environmentId, bounds: this.bounds },
    });
  }

  loadTrainingRegion() {
    const { RAPIER, world } = this.physics;
    const { x: xs, z: zs } = sable;
    const desertZs = zs.map((z) => z - SOUTH_DESERT_SQUARE.sizeZ);
    const desertMesh = buildHeightMesh(xs, desertZs, SOUTH_DESERT_SQUARE);
    const mesh = new THREE.Mesh(desertMesh.geometry, this.desertMaterial);
    mesh.receiveShadow = true;
    mesh.name = 'south-desert-terrain';
    this.root.add(mesh);
    const collider = world.createCollider(
      RAPIER.ColliderDesc.trimesh(desertMesh.positions, desertMesh.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(1.05)
        .setRestitution(0)
        .setCollisionGroups(GROUND_GROUPS)
        .setSolverGroups(GROUND_GROUPS),
      this.body,
    );
    this.desertMesh = mesh;
    this.loadedRegions.set('sable-training-area', { mesh, collider });
  }
}
