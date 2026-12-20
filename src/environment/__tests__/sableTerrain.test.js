import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { Box3, DoubleSide, Raycaster, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/PhysicsWorld.js';
import { materialRegistry } from '../../ballistics/MaterialRegistry.js';
import { ROAD, terrainBounds } from '../../world/fortSable.js';
import { isTerrainCollider } from '../../world/CollisionProtocol.js';
import { PLACEMENTS } from '../../world/fortSableLayout.js';
import sable from '../assets/sable_grid.json';
import rocks from '../assets/sable_rock_placement.json';
import scrub from '../assets/sable_vegetation_placement.json';
import { Terrain } from '../Terrain.js';
import { terrainHeight } from '../terrainHeight.js';
import { loadNodeGlb } from './loadNodeGlb.js';

async function loadAsset(file) {
  const bytes = await readFile(new URL(`../assets/${file}`, import.meta.url));
  const { scene } = await loadNodeGlb(bytes);
  scene.updateMatrixWorld(true);
  return { bytes, scene };
}

function disposeAsset(scene) {
  scene.traverse((mesh) => {
    mesh.geometry?.dispose();
    mesh.material?.map?.dispose();
    mesh.material?.normalMap?.dispose();
    mesh.material?.dispose();
  });
}

describe('SABLE_001 game terrain', () => {
  let physics, terrain;
  beforeAll(async () => {
    await RAPIER.init();
    physics = new PhysicsWorld(RAPIER);
    terrain = new Terrain(physics, terrainBounds());
    physics.step();
  });
  afterAll(() => {
    terrain?.mesh.geometry.dispose();
    terrain?.mesh.material.dispose();
    physics?.dispose();
    materialRegistry.clearBodies();
  });

  it('fills a 500 m square and preserves the existing 211 m compound floor', () => {
    const box = new Box3().setFromObject(terrain.mesh);
    expect([box.min.x, box.min.z, box.max.x, box.max.z]).toEqual([-250, -250, 250, 250]);
    expect(box.min.y).toBeLessThan(0);
    expect(box.max.y).toBeGreaterThan(15);
    expect(box.max.y).toBeLessThan(25);
    for (const [x, z] of [[105.5, 105.5], [-105.5, -105.5], [0, -105.5], [0, 0]]) {
      expect(terrain.heightAt(x, z)).toBeCloseTo(4, 4);
    }
  });

  it('descends into a real wash and climbs out at a driveable grade', () => {
    const { x, z } = sable.crossing.center;
    const bed = terrainHeight(x, z);
    const banks = [z - 24, z + 24].map((at) => terrainHeight(x, at));
    expect(bed).toBeCloseTo(sable.crossing.bed, 4);
    expect(Math.min(...banks) - bed).toBeCloseTo(sable.crossing.drop, 4);
    expect(Math.min(...banks) - bed).toBeGreaterThan(2);
    for (let at = z - 24; at < z + 24; at += 0.25) {
      expect(Math.abs(terrainHeight(x, at + 0.25) - terrainHeight(x, at)) / 0.25)
        .toBeLessThan(0.24);
    }
    expect(terrainHeight(x, ROAD.toZ)).toBe(4);
  });

  it('loads the matched road mesh and keeps it above the game grid through the parade junction', async () => {
    const { bytes, scene } = await loadAsset('sable_main_road.glb');
    const { scene: secondary } = await loadAsset('sable_secondary_roads.glb');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(sable.mainRoad.sha256);
    const mesh = scene.getObjectByName('main-road');
    expect(mesh?.isMesh).toBe(true);
    try {
      expect(mesh.material.vertexColors).toBe(true);
      expect(mesh.material.map.image).toEqual({ width: 256, height: 8192 });
      expect(mesh.material.normalMap.image).toEqual(mesh.material.map.image);
      expect(mesh.material.alphaTest).toBe(0.5);
      const box = new Box3().setFromObject(scene);
      const parade = PLACEMENTS.find(({ id }) => id === 'parade-road-s');
      expect(box.min.x).toBeCloseTo(ROAD.x - ROAD.halfWidth, 5);
      expect(box.max.x).toBeCloseTo(ROAD.x + ROAD.halfWidth, 5);
      expect(box.min.z).toBe(ROAD.fromZ);
      expect(box.max.z).toBeCloseTo(parade.position.z - parade.size.z / 2, 5);
      const junction = new Box3().setFromObject(secondary.getObjectByName('parade-road-s'));
      expect(junction.min.z).toBeCloseTo(box.max.z, 5);
      expect(junction.min.x).toBeLessThan(ROAD.x);
      expect(junction.max.x).toBeGreaterThan(ROAD.x);
      for (const id of ['medical-apron', 'gen-pad', 'transmitter-pad', 'parade-road-s', 'spur-hq', 'spur-mess']) {
        const { opacity, alphaTest } = secondary.getObjectByName(id).material;
        expect(opacity).toBeLessThan(alphaTest);
      }

      const positions = mesh.geometry.attributes.position;
      let minGap = Infinity;
      let maxGap = -Infinity;
      for (let i = 0; i < positions.count; i += 1) {
        const clearance = positions.getY(i) - terrainHeight(positions.getX(i), positions.getZ(i));
        minGap = Math.min(minGap, clearance);
        maxGap = Math.max(maxGap, clearance);
      }
      expect(minGap).toBeGreaterThan(0.02);
      expect(maxGap).toBeLessThan(0.05);

      const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
      for (const z of [-249.9, -240.3, -232.1, -227.9, -224, -219.5, -208.8,
        -200.9, -168.1, -108.2, -105.5, -50.3, box.max.z - 0.01]) {
        for (const x of [box.min.x + 0.01, ROAD.x, box.max.x - 0.01]) {
          ray.ray.origin.set(x, 80, z);
          const [hit] = ray.intersectObject(mesh);
          const clearance = hit?.point.y - terrainHeight(x, z);
          expect(clearance).toBeGreaterThan(0.02);
          expect(clearance).toBeLessThan(0.05);
        }
      }
    } finally {
      disposeAsset(scene);
      disposeAsset(secondary);
    }
  });

  it.each([
    ['sable_secondary_roads.glb', true],
    ['sable_tracks.glb', false],
  ])('loads all configured paths in %s over the matching game terrain', async (file, secondary) => {
    const { scene } = await loadAsset(file);
    try {
      const paths = sable.roads.filter(({ type }) => (type === 'secondary') === secondary);
      const meshes = [];
      scene.traverse((object) => { if (object.isMesh) meshes.push(object); });
      expect(meshes.map(({ name }) => name).sort()).toEqual(paths.map(({ id }) => id).sort());
      if (!secondary) {
        const { opacity, alphaTest } = scene.getObjectByName('west-desert').material;
        expect(opacity).toBeLessThan(alphaTest);
        expect(scene.getObjectByName('east-patrol').material.opacity).toBe(1);
      }
      const point = new Vector3();
      for (const mesh of meshes) {
        const vertices = mesh.geometry.attributes.position;
        const indices = mesh.geometry.index;
        let minClearance = Infinity;
        let maxClearance = -Infinity;
        const check = () => {
          point.applyMatrix4(mesh.matrixWorld);
          const gap = point.y - terrainHeight(point.x, point.z);
          minClearance = Math.min(minClearance, gap);
          maxClearance = Math.max(maxClearance, gap);
        };
        for (let i = 0; i < vertices.count; i += 1) {
          point.fromBufferAttribute(vertices, i);
          check();
        }
        for (let i = 0; i < indices.count; i += 3) {
          const a = indices.getX(i), b = indices.getX(i + 1), c = indices.getX(i + 2);
          point.set(
            (vertices.getX(a) + vertices.getX(b) + vertices.getX(c)) / 3,
            (vertices.getY(a) + vertices.getY(b) + vertices.getY(c)) / 3,
            (vertices.getZ(a) + vertices.getZ(b) + vertices.getZ(c)) / 3,
          );
          check();
        }
        expect(minClearance, mesh.name).toBeGreaterThan(0.008);
        expect(maxClearance, mesh.name).toBeLessThan(0.65);
      }
    } finally {
      disposeAsset(scene);
    }
  });

  it('imports the new painted spur from the armoury road to the Satellite Array', async () => {
    const spur = sable.roads.find(({ id }) => id === 'spur-satellite-array');
    const approach = sable.roads.find(({ id }) => id === spur.join);
    const dish = PLACEMENTS.find(({ id }) => id === 'satellite-dish');
    expect(spur.points[0]).toEqual(approach.points.at(-1));
    const end = spur.points.at(-1);
    expect(Math.hypot(end.x - dish.position.x, end.z - dish.position.z)).toBeLessThan(15);
    expect(terrain.heightAt(end.x, end.z)).toBeCloseTo(4, 4);
    const { scene } = await loadAsset('sable_secondary_roads.glb');
    try {
      const { opacity, alphaTest } = scene.getObjectByName(spur.id).material;
      expect(opacity).toBeLessThan(alphaTest);
    } finally {
      disposeAsset(scene);
    }
  });

  it('keeps the south parade road connection beside the rotated Control Tower', () => {
    const spur = sable.roads.find(({ id }) => id === 'spur-control-1');
    const parade = sable.roads.find(({ id }) => id === spur.join);
    const control = PLACEMENTS.find(({ id }) => id === 'control-1');
    expect(spur.surfaceOnly).toBe(true);
    expect(spur.points[0]).toEqual(parade.points.at(-1));
    const end = spur.points.at(-1);
    const towerWest = control.position.x - control.size.z / 2;
    expect(Math.abs(towerWest - end.x)).toBeLessThan(spur.width / 2);
    expect(end.z).toBeCloseTo(control.position.z, 9);
    expect(terrain.heightAt(control.position.x, control.position.z))
      .toBeCloseTo(control.position.y - control.size.y / 2, 4);
    for (const { x, z } of spur.points) expect(terrain.heightAt(x, z)).toBeCloseTo(4, 4);
  });

  it('imports the relocated mess path between the north parade road and the mess base', () => {
    const path = sable.roads.find(({ id }) => id === 'spur-mess');
    const parade = sable.roads.find(({ id }) => id === path.join);
    const mess = PLACEMENTS.find(({ id }) => id === 'mess');
    const [start, end] = path.points;
    expect(path.surfaceOnly).toBe(true);
    expect(parade.id).toBe('parade-road-n');
    expect(start.z).toBe(parade.points[0].z);
    const paradeX = parade.points.map(({ x }) => x);
    expect(start.x).toBeGreaterThan(Math.min(...paradeX));
    expect(start.x).toBeLessThan(Math.max(...paradeX));
    expect(end.x).toBeCloseTo(mess.position.x, 5);
    // At 90 degrees, the model's X size runs along world Z.
    const southWallZ = mess.position.z - mess.size.x / 2;
    expect(end.z - southWallZ).toBeGreaterThan(0);
    expect(end.z - southWallZ).toBeLessThan(1.25);
    for (const { x, z } of [start, end, mess.position]) expect(terrain.heightAt(x, z)).toBeCloseTo(4, 4);
  });

  it('imports the five rock variants and reserves the camp floor for gameplay', () => {
    expect(rocks.models).toHaveLength(5);
    expect(rocks.placements.length).toBeGreaterThan(500);
    expect(rocks.placements.every(({ x, z, scale }) =>
      Math.max(Math.abs(x), Math.abs(z)) - scale > sable.baseSize / 2)).toBe(true);
    expect(scrub.patches.length).toBeGreaterThan(0);
  });

  it('matches rendered and Rapier ground between grid vertices', () => {
    const down = new Vector3(0, -1, 0);
    const raycaster = new Raycaster();
    const pos = new Vector3();
    expect(terrain.mesh.material.side).not.toBe(DoubleSide);
    // Sample both triangles in different cells, including high slopes and gully banks.
    for (const [x, z] of [[190.3, 172.6], [191.1, 173.5], [-222.3, 185.7], [29.9, 203.8],
      [-165.7, -230.8], [-136.7, 45.4], [ROAD.x + 0.1, -190.4], [ROAD.x, -224],
      [ROAD.x - 1.7, -225.9], [ROAD.x + 1.1, -215.6]]) {
      const ray = new RAPIER.Ray({ x, y: 80, z }, down);
      const hit = physics.world.castRay(ray, 150, true);
      expect(hit?.collider.parent().handle).toBe(terrain.body.handle);
      expect(isTerrainCollider(hit.collider, RAPIER)).toBe(true);
      expect(80 - hit.timeOfImpact).toBeCloseTo(terrainHeight(x, z), 3);
      pos.set(x, 80, z);
      raycaster.set(pos, down);
      const [renderHit] = raycaster.intersectObject(terrain.mesh);
      expect(renderHit.point.y).toBeCloseTo(terrainHeight(x, z), 4);
    }
  });
});
