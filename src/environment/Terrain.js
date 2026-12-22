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

export class Terrain {
  heightAt(x, z) {
    return terrainHeight(x, z);
  }

  async loadMaterials() {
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
    this.mesh.material.setValues(Object.fromEntries(textures));
    this.mesh.material.color.set(0xffffff);
    this.mesh.material.needsUpdate = true;

    try {
      const albedo = textures.find(([name]) => name === 'map')[1];
      const normal = textures.find(([name]) => name === 'normalMap')[1];
      const colors = createTerrainColorTextures(albedo.image, this.bounds);
      this.mesh.material.map = colors.color;
      this.mesh.material.normalMap = softenTerrainNormal(normal.image, this.bounds);
      this.roadEndFadeTexture = colors.fade;
      setRoadEndFadeTexture(colors.fade);
      albedo.dispose();
      normal.dispose();
    } catch (error) {
      console.warn('The terrain colour adjustments could not be applied. The original terrain maps remain in use.', error);
    }

    try {
      const detail = await loadTerrainDetailTextures(this.mesh.material.map?.anisotropy || 8);
      const influence = createRockInfluenceTexture(this.bounds, [
        ...rockData.placements,
        ...createCompanionPlacements(),
      ]);
      applyTerrainSurfaceMaterial(this.mesh.material, detail, influence);
      this.detailTextures = detail;
      this.rockInfluenceTexture = influence;
    } catch (error) {
      console.warn('The detailed terrain material could not be loaded. The base terrain material remains in use.', error);
    }
  }

  constructor(physics, bounds) {
    const { RAPIER, world } = physics;
    this.bounds = bounds;
    const spanX = bounds.maxX - bounds.minX;
    const spanZ = bounds.maxZ - bounds.minZ;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerZ = (bounds.minZ + bounds.maxZ) / 2;
    const { x: xs, z: zs } = sable;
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
        uvs[index * 2] = (x - bounds.minX) / spanX;
        uvs[index * 2 + 1] = (z - bounds.minZ) / spanZ;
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
    addTerrainSurfaceAttributes(geometry);

    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ color: 0xb49774, roughness: 1, metalness: 0 }),
    );
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';

    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const terrainCollider = world.createCollider(
      // Use the export's exact triangles for physics, including the road wash.
      RAPIER.ColliderDesc.trimesh(positions, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(1.05)
        .setRestitution(0)
        .setCollisionGroups(GROUND_GROUPS)
        .setSolverGroups(GROUND_GROUPS),
      groundBody,
    );
    materialRegistry.registerBody(groundBody.handle, 'sand');
    this.body = groundBody;
    if (import.meta.env.DEV) bindDesignObject(this.mesh, {
      id: 'fort-sable-terrain',
      type: 'Generated terrain',
      asset: 'src/environment/assets/sable_grid.json',
      colliders: [terrainCollider],
      notice: 'Terrain preview and collision updated. Authored height queries, roads and world bounds remain fixed.',
      properties: { environmentId: sable.environmentId, bounds },
    });

    const wallTop = sable.maxElevation + 36;
    const wallBottom = sable.minElevation - 4;
    const wallHeight = wallTop - wallBottom;
    const thickness = 2;
    const walls = [
      { x: bounds.maxX, z: centerZ, hx: thickness, hz: spanZ / 2 },
      { x: bounds.minX, z: centerZ, hx: thickness, hz: spanZ / 2 },
      { x: centerX, z: bounds.maxZ, hx: spanX / 2, hz: thickness },
      { x: centerX, z: bounds.minZ, hx: spanX / 2, hz: thickness },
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
  }
}
