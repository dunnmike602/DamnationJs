import * as THREE from 'three';
import { terrainHeight } from './terrainHeight.js';
import { sableAssetUrl } from './sableAssetUrls.js';
import sable from './assets/sable_grid.json';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { BUILDING_GROUPS, WorldTag } from '../world/CollisionProtocol.js';
import { bindDesignObject } from '../development/design-mode/SceneBindings.js';
import {
  addTerrainSurfaceAttributes,
  applyTerrainSurfaceMaterial,
  createRockInfluenceTexture,
  loadTerrainDetailTextures,
} from './terrainSurface.js';
import { createTerrainColorTextures, softenTerrainNormal } from './terrainColor.js';
import { applyDenseSandGroundMaterial, loadDenseSandTextures } from './denseSandMaterial.js';
import { setRoadEndFadeTexture } from '../world/fortSableRoad.js';
import { createCompanionPlacements } from '../world/rockScatter.js';
import rockData from './assets/sable_rock_placement.json';
import {
  SOUTH_DESERT_SQUARE,
  fortSableTerrainBounds,
  terrainBounds,
} from '../world/fortSable.js';
import { REGIONS, REGION_SIZE, regionById } from '../world/regionCatalog.js';
import { REGION_FAR_DISTANCE, distanceToRegion, wantsRegion } from '../world/regionStreamer.js';
import { farHeight, farTint } from '../world/farLandforms.js';
import { GroundTile } from './GroundTile.js';
import { coarseGround, splitAxis } from './groundPieces.js';

/** Vertex spacing of open desert. Twice the authored grid spacing, close to the fort grid. */
const DESERT_STEP = 3.90625;

/** Evenly spaced coordinates from `from` to `to`, both included. */
function desertAxis(from, to) {
  const count = Math.round((to - from) / DESERT_STEP);
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

/** Pieces of ground this close to the player are always ready, even right after a jump. */
const READY_METRES = 60;
/** Time per frame for background ground work. One piece can take longer than this. */
const WORK_MS = 3;
/** Pieces and cells along each side of a square that is only seen from a distance. */
const FAR_PIECES = 4;
const FAR_CELLS = 16;
/** Cells along an edge that touches a playable square, so that the two grounds meet closely. */
const FAR_EDGE_CELLS = 64;

/** True when a built square lies beside this one in the given direction. */
function touchesBuilt(region, columns, rows) {
  return REGIONS.some((other) => other.built
    && Math.abs(other.column - region.column) === columns && Math.abs(other.row - region.row) === rows);
}

/** Vertex colours for the shared desert material. Without `tintAt` the sand keeps its colour. */
function addGroundColor(geometry, tintAt) {
  const { position, normal } = geometry.attributes;
  const colors = new Uint8Array(position.count * 4).fill(255);
  if (tintAt) {
    for (let i = 0; i < position.count; i += 1) {
      const tint = tintAt(position.getX(i), position.getZ(i), normal.getY(i));
      for (let c = 0; c < 3; c += 1) colors[i * 4 + c] = Math.round(tint[c] * 255);
    }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  geometry.setAttribute('uv1', geometry.attributes.uv);
}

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

    let denseSand = null;
    try {
      denseSand = await loadDenseSandTextures();
      this.denseSandTextures = denseSand;
    } catch (error) {
      console.warn('The dense sand material could not be loaded. The existing sand material remains in use.', error);
    }

    try {
      const detail = await loadTerrainDetailTextures(this.fortMaterial.map?.anisotropy || 8);
      const influence = createRockInfluenceTexture(this.bounds, [
        ...rockData.placements,
        ...createCompanionPlacements(),
      ]);
      applyTerrainSurfaceMaterial(this.fortMaterial, detail, influence, denseSand);
      this.detailTextures = detail;
      this.rockInfluenceTexture = influence;
    } catch (error) {
      console.warn('The detailed terrain material could not be loaded. The base terrain material remains in use.', error);
    }
    if (denseSand) applyDenseSandGroundMaterial(this.desertMaterial, denseSand);
    this.materialsReady = true;
  }

  constructor(physics, bounds) {
    const { RAPIER, world } = physics;
    const fortBounds = fortSableTerrainBounds();
    const playable = bounds ?? terrainBounds();
    this.physics = physics;
    this.bounds = fortBounds;
    this.playableBounds = playable;
    this.root = new THREE.Group();
    this.root.name = 'terrain-regions';
    this.materialsReady = false;
    this.fortMaterial = new THREE.MeshStandardMaterial({ color: 0xb49774, roughness: 1, metalness: 0 });
    this.desertMaterial = new THREE.MeshStandardMaterial({
      color: 0xc5a372, roughness: 1, metalness: 0, vertexColors: true,
    });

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

    this.tiles = new Map([
      ['fort-sable', new GroundTile({
        name: 'terrain',
        region: regionById('fort-sable'),
        xs: sable.x,
        zs: sable.z,
        material: this.fortMaterial,
        physics,
        body: groundBody,
        heightAt: terrainHeight,
        finishGeometry: addTerrainSurfaceAttributes,
      })],
      ['sable-training-area', new GroundTile({
        name: 'south-desert-terrain',
        region: regionById('sable-training-area'),
        // Both squares use the fort columns, so the shared edge has no gaps.
        xs: sable.x,
        zs: desertAxis(SOUTH_DESERT_SQUARE.minZ, SOUTH_DESERT_SQUARE.maxZ),
        material: this.desertMaterial,
        physics,
        body: groundBody,
        heightAt: terrainHeight,
        finishGeometry: (geometry) => addGroundColor(geometry),
      })],
    ]);
    for (const tile of this.tiles.values()) tile.addTo(this.root);
    /** Groups that hold the full ground of each square. */
    this.mesh = this.tiles.get('fort-sable').group;
    this.desertMesh = this.tiles.get('sable-training-area').group;
    /** Distant ground of squares that are not built: id to { mesh } or { job }. */
    this.far = new Map();
    this.focus = { x: 0, z: 0 };
    this.view = null;
    this.parked = null;
    /** Called when solid ground appears or is about to go. */
    this.onSolidChange = null;

    if (import.meta.env.DEV) {
      const record = bindDesignObject(this.mesh, {
        id: 'fort-sable-terrain',
        type: 'Generated terrain',
        asset: 'src/environment/assets/sable_grid.json',
        notice: 'Terrain preview and collision updated. Authored height queries, roads and world bounds remain fixed.',
        properties: { environmentId: sable.environmentId, bounds: this.bounds },
      });
      const fort = this.tiles.get('fort-sable');
      Object.defineProperty(record, 'colliders', { enumerable: true, get: () => fort.colliders });
    }

    // The Fort Sable square is enough for the opening view. Other ground loads after the menu.
    this.holdOpenDesert = false;
    this.loadRegion('fort-sable');
  }

  /** True when the full ground of a square is wanted, even if some pieces are still to come. */
  isRegionLoaded(id) {
    return !!this.tiles.get(id)?.solid;
  }

  /** True when a square shows its full ground, so its small props are worth drawing. */
  hasDetail(id) {
    return !!this.tiles.get(id)?.detail;
  }

  loadedMeshes() {
    return [...this.tiles.values()].filter((tile) => tile.detail).map((tile) => tile.group);
  }

  /** True when the ground under a point is solid. Points outside the built squares are not. */
  solidAt(x, z) {
    for (const tile of this.tiles.values()) {
      if (distanceToRegion(x, z, tile.region) > 0) continue;
      if (tile.solid && tile.solidAt(x, z)) return true;
    }
    return false;
  }

  /**
   * Choose which squares are full around the player, and make the ground at the player ready now.
   * `view` and `parked` keep their last value when they are left out.
   * @param {number} x
   * @param {number} z
   * @param {{ view?: { x: number, z: number } | null, parked?: { x: number, z: number } | null }} [others]
   *   `view`: the camera. `parked`: the truck, which needs solid ground wherever it stands.
   * @returns {boolean} True when new collision was made. Step physics before a query there.
   */
  streamAt(x, z, { view = this.view, parked = this.parked } = {}) {
    this.focus = { x, z };
    this.view = view && { x: view.x, z: view.z };
    this.parked = parked && { x: parked.x, z: parked.z };
    const seen = this.view ? [this.focus, this.view] : [this.focus];
    const stood = this.parked ? [this.focus, this.parked] : [this.focus];
    let made = false;
    let changed = false;
    for (const [id, tile] of this.tiles) {
      if (this.holdOpenDesert && id !== 'fort-sable') continue;
      const solid = wantsRegion(tile.region, stood, tile.solid);
      if (solid !== tile.solid) {
        tile.solid = solid;
        changed = true;
      }
      const detail = wantsRegion(tile.region, seen, tile.detail);
      // The coarse ground must exist before the full ground goes.
      if (!detail && tile.detail) tile.buildCoarse(() => false);
      tile.setDetail(detail);
      if (!solid && !detail) continue;
      for (const piece of tile.pieces) {
        if (solid && !piece.collider
          && stood.some((point) => distanceToRegion(point.x, point.z, piece) <= READY_METRES)) {
          tile.buildSolid(piece);
          made = true;
        }
        if (detail && !piece.mesh && distanceToRegion(x, z, piece) <= READY_METRES) tile.buildDetail(piece);
      }
    }
    if (made || changed) this.onSolidChange?.();
    return made;
  }

  /**
   * Background work for one frame: nearest missing pieces first, then distant ground, then removal.
   * @param {number} [budget]  Milliseconds.
   * @returns {boolean} True when nothing is left to do.
   */
  work(budget = WORK_MS) {
    if (this.holdOpenDesert) return true;
    const end = performance.now() + budget;
    const outOfTime = () => performance.now() >= end;
    let solidMade = false;
    let done = false;
    do {
      const next = this.nextPiece(true);
      if (next) {
        if (next.tile.stepPiece(next.piece) === 'solid') solidMade = true;
        continue;
      }
      if (!this.workFar(outOfTime)) break;
      const old = this.nextPiece(false);
      if (!old) {
        done = true;
        break;
      }
      old.tile.stepPiece(old.piece);
    } while (!outOfTime());
    if (solidMade) this.onSolidChange?.();
    return done;
  }

  /** Nearest piece to build, or any piece to give up. */
  nextPiece(building) {
    let best = null;
    let nearest = Infinity;
    for (const tile of this.tiles.values()) {
      for (const piece of tile.pieces) {
        const missing = (tile.solid && !piece.collider) || (tile.detail && !piece.mesh);
        if (building ? !missing : missing || !tile.pending(piece)) continue;
        if (!building) return { tile, piece };
        const away = distanceToRegion(this.focus.x, this.focus.z, piece);
        if (away >= nearest) continue;
        nearest = away;
        best = { tile, piece };
      }
    }
    return best;
  }

  /** Distant ground around the camera. Returns true when all of it is ready. */
  workFar(outOfTime) {
    const { x, z } = this.view ?? this.focus;
    for (const tile of this.tiles.values()) {
      if (!tile.buildCoarse(outOfTime)) return false;
    }
    for (const region of REGIONS) {
      if (region.built) continue;
      const away = distanceToRegion(x, z, region);
      const entry = this.far.get(region.id);
      if (away > REGION_FAR_DISTANCE * 1.2) {
        if (entry) this.dropFar(region.id);
        continue;
      }
      if (entry?.mesh || away > REGION_FAR_DISTANCE) continue;
      if (!this.buildFar(region, outOfTime)) return false;
    }
    return true;
  }

  buildFar(region, outOfTime) {
    let entry = this.far.get(region.id);
    if (!entry) {
      const axis = (from) => Array.from({ length: FAR_PIECES + 1 }, (_, i) => from + (REGION_SIZE * i) / FAR_PIECES);
      const xs = axis(region.minX);
      const zs = axis(region.minZ);
      const cellsX = touchesBuilt(region, 0, 1) ? FAR_EDGE_CELLS : FAR_CELLS;
      const cellsZ = touchesBuilt(region, 1, 0) ? FAR_EDGE_CELLS : FAR_CELLS;
      entry = {
        job: coarseGround(
          xs, zs, splitAxis(xs, FAR_PIECES), splitAxis(zs, FAR_PIECES), cellsX, cellsZ, farHeight, region,
        ),
      };
      this.far.set(region.id, entry);
    }
    while (!outOfTime()) {
      const step = entry.job.next();
      if (!step.done) continue;
      const { geometry } = step.value;
      addGroundColor(geometry, farTint);
      const mesh = new THREE.Mesh(geometry, this.desertMaterial);
      mesh.name = `far-${region.id}`;
      mesh.matrixAutoUpdate = false;
      mesh.userData.designIgnore = true;
      this.root.add(mesh);
      this.far.set(region.id, { mesh });
      return true;
    }
    return false;
  }

  dropFar(id) {
    const { mesh } = this.far.get(id);
    mesh?.removeFromParent();
    mesh?.geometry.dispose();
    this.far.delete(id);
  }

  /** Do all waiting work now. */
  finish() {
    while (!this.work(Infinity));
  }

  /** Make the full ground of one square now. */
  loadRegion(id) {
    const tile = this.tiles.get(id);
    if (!tile) return;
    tile.solid = true;
    tile.setDetail(true);
    for (const piece of tile.pieces) {
      if (!piece.collider) tile.buildSolid(piece);
      if (!piece.mesh) tile.buildDetail(piece);
    }
    this.onSolidChange?.();
  }

  dispose() {
    for (const tile of this.tiles.values()) tile.dispose();
    for (const id of [...this.far.keys()]) this.dropFar(id);
    this.fortMaterial.dispose();
    this.desertMaterial.dispose();
  }
}