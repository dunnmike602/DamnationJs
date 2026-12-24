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
import { BASE_OFFSET } from '../../world/fortSableScale.js';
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
    terrain?.dispose();
    physics?.dispose();
    materialRegistry.clearBodies();
  });

  it('fills a 1000 m square and preserves the existing 211 m compound floor', () => {
    const box = new Box3().setFromObject(terrain.mesh);
    expect([box.min.x, box.min.z, box.max.x, box.max.z]).toEqual([-500, -500, 500, 500]);
    expect(box.min.y).toBeLessThan(0);
    expect(box.max.y).toBeGreaterThan(15);
    expect(box.max.y).toBeLessThan(40);
    for (const [x, z] of [[0, 0], [-105.4, -105.4], [105.4, 105.4], [105.4, -105.4]]) {
      expect(terrain.heightAt(BASE_OFFSET.x + x, BASE_OFFSET.z + z)).toBeCloseTo(4, 4);
    }
  });

  it('grades the southwest approach onto the compound floor', () => {
    const start = ROAD.start;
    const end = ROAD.end;
    expect(terrainHeight(end.x, end.z)).toBeCloseTo(4, 3);
    let previous = terrainHeight(start.x, start.z);
    for (let step = 1; step <= 40; step += 1) {
      const t = step / 40;
      const x = start.x + (end.x - start.x) * t;
      const z = start.z + (end.z - start.z) * t;
      const height = terrainHeight(x, z);
      expect(Math.abs(height - previous)).toBeLessThan(1.2);
      previous = height;
    }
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
      expect(box.min.x).toBeLessThan(ROAD.start.x);
      expect(box.max.x).toBeGreaterThan(ROAD.end.x);
      expect(box.min.z).toBeLessThan(ROAD.start.z);
      expect(box.max.z).toBeGreaterThan(ROAD.end.z);
      expect(secondary.getObjectByName('southwest-tarmac')).toBeTruthy();
      expect(secondary.getObjectByName('east-tarmac')).toBeTruthy();
      expect(secondary.getObjectByName('southwest-tarmac').material.opacity).toBe(1);
      expect(secondary.getObjectByName('east-tarmac').material.opacity).toBe(1);
      const junction = new Box3().setFromObject(secondary.getObjectByName('parade-road-s'));
      expect(junction.min.x).toBeGreaterThan(BASE_OFFSET.x - 50);
      expect(junction.max.x).toBeLessThan(BASE_OFFSET.x + 70);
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
      for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const x = ROAD.start.x + (ROAD.end.x - ROAD.start.x) * t;
        const z = ROAD.start.z + (ROAD.end.z - ROAD.start.z) * t;
        ray.ray.origin.set(x, 80, z);
        const [hit] = ray.intersectObject(mesh);
        const clearance = hit?.point.y - terrainHeight(x, z);
        expect(clearance).toBeGreaterThan(0.02);
        expect(clearance).toBeLessThan(0.05);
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
      const names = meshes.map(({ name }) => name);
      for (const { id } of paths) expect(names).toContain(id);
      const extras = names.filter((name) => !paths.some(({ id }) => id === name));
      expect(extras.every((name) => name.startsWith('east-tarmac-') || name.startsWith('desert-track-'))).toBe(true);
      if (secondary) {
        expect(scene.getObjectByName('east-tarmac').geometry.attributes.uv).toBeTruthy();
        expect(scene.getObjectByName('east-tarmac-shoulder')).toBeTruthy();
        expect(scene.getObjectByName('east-tarmac-verge')).toBeTruthy();
      }
      if (!secondary) {
        expect(scene.getObjectByName('maze-track')).toBeTruthy();
        expect(scene.getObjectByName('desert-track').material.opacity).toBe(1);
        expect(scene.getObjectByName('desert-track').geometry.attributes.uv).toBeTruthy();
        expect(scene.getObjectByName('desert-track-wheel')).toBeTruthy();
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
      Math.max(Math.abs(x - BASE_OFFSET.x), Math.abs(z - BASE_OFFSET.z)) - scale > sable.baseSize / 2)).toBe(true);
    expect(scrub.patches.length).toBeGreaterThan(0);
  });

  it('matches rendered and Rapier ground between grid vertices', () => {
    const down = new Vector3(0, -1, 0);
    const raycaster = new Raycaster();
    const pos = new Vector3();
    expect(terrain.fortMaterial.side).not.toBe(DoubleSide);
    // Sample both triangles in different cells, including high slopes and gully banks.
    for (const [x, z] of [[460.3, 172.6], [461.1, 473.5], [-382.3, 185.7], [150.9, 303.8],
      [-165.7, -230.8], [-136.7, 45.4], [ROAD.end.x, ROAD.end.z], [ROAD.start.x, ROAD.start.z],
      [-50, -81.1], [470, -80]]) {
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
