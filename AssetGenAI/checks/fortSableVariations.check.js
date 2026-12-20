import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fortSableVariants } from '../config/fort-sable-variations.js';
import { createCompoundFinish } from '../src/generator/compoundFinish.js';
import { generateEnvironment } from '../src/generator/generateEnvironment.js';
import { roadGeometryBytes } from '../src/generator/glbMaterial.js';
import { exportMainRoad } from '../src/generator/mainRoad.js';
import { auditEnvironment } from '../src/generator/manifest.js';
import { generatePreview } from '../src/generator/previewData.js';
import { createRoadNetwork } from '../src/generator/roadNetwork.js';
import { prepareRouteGrading } from '../src/generator/routeGrading.js';
import { rasterSoilRoads } from '../src/generator/surfaceRoads.js';
import { createTerrain } from '../src/generator/terrain.js';
import { MAIN_ROAD_FILES, SAMPLE_STRIDE } from '../src/format.js';

test('all seeds preserve the road survey, and the crossing actually cuts the graded ground', () => {
  const first = fortSableVariants.get('SABLE_001');
  const uncut = createTerrain({ ...first, roadCrossing: null });
  const alignment = ({ start, end, width, grade }) => ({ start, end, width, grade });
  const heights = new Set();
  for (const preset of fortSableVariants.values()) {
    assert.deepEqual(preset.roads.filter(({ surfaceOnly }) => !surfaceOnly),
      first.roads.filter(({ surfaceOnly }) => !surfaceOnly));
    assert.deepEqual(alignment(preset.mainRoad), alignment(first.mainRoad));
    const terrain = createTerrain(preset);
    assert.deepEqual(terrain.crossing.center, { x: 2.379525, z: -224 });
    const { x, z } = terrain.crossing.center;
    assert.ok(terrain.elevationAt(x, z) < terrain.road.heights(26) - 2);
    assert.equal(terrain.elevationAt(105.5, 105.5), 4);
    assert.equal(terrain.elevationAt(0, 0), 4);
    heights.add(terrain.elevationAt(-187, 39));
  }
  assert.equal(heights.size, 3);
  assert.ok(Math.abs(uncut.elevationAt(2.379525, -224) - uncut.road.heights(26)) < 1e-8);
  const southRing = first.roads.find(({ id }) => id === 'parade-road-s');
  assert.equal(southRing.points[0].z - southRing.width / 2, first.mainRoad.end.z);
  assert.equal(southRing.points[1].x - southRing.points[0].x, 97.5);
});

test('only SABLE_001 uses round soil patches and a rectangular parade finish', () => {
  const preset = fortSableVariants.get('SABLE_001');
  const terrain = createTerrain(preset);
  const net = createRoadNetwork(preset, terrain);
  const finish = createCompoundFinish(preset.materials.compoundFinish, preset.base.size / 2, net);
  const hq = preset.materials.compoundFinish.circles.find(({ id }) => id === 'hq');
  assert.equal(finish.compactedAt(hq.x, hq.z, 0), 1);
  const offset = hq.radius - hq.feather / 2;
  assert.ok(Math.abs(finish.compactedAt(hq.x + offset, hq.z, 0) - 0.5) < 1e-8);
  assert.ok(Math.abs(finish.compactedAt(hq.x, hq.z - offset, 0) - 0.5) < 1e-8);
  assert.equal(finish.compactedAt(hq.x - offset, hq.z - offset, 0), 0);
  const control = preset.materials.compoundFinish.circles.find(({ id }) => id === 'control-tower');
  const controlRoad = finish.surfaceRoads.find(({ spec }) => spec.id === 'spur-control-1');
  const controlAccess = controlRoad.spec.points.at(-1);
  assert.equal(finish.compactedAt(control.x, control.z, 0), 1);
  assert.equal(finish.compactedAt(control.x + 4.4, control.z + 7.14, 0), 1);
  assert.equal(finish.compactedAt(controlAccess.x, controlAccess.z, 0), 1);
  assert.equal(finish.compactedAt(control.x + control.radius + 1, control.z, 0), 0);
  assert.equal(finish.paradeAt(34, 37), 1);
  assert.equal(finish.paradeAt(36.5, 37), 0);
  assert.deepEqual([...finish.ribbons].sort(), ['gen-pad', 'medical-apron', 'transmitter-pad']);
  const roads = finish.surfaceRoads.map(({ spec }) => spec.id);
  assert.ok(roads.includes('spur-hq') && roads.includes('west-desert') && roads.includes('parade-road-s'));
  assert.ok(!roads.includes('medical-apron') && !roads.includes('east-patrol'));
  assert.equal(finish.sandAt(60, 60, 0), 0);
  assert.ok(finish.sandAt(103, 103, 0) > finish.sandAt(103, 80, 0));
  assert.ok(preset.mainRoad.material.wornTarmac.centreLine);
  for (const id of ['SABLE_002', 'SABLE_003']) {
    assert.equal(fortSableVariants.get(id).materials.compoundFinish, undefined);
    assert.equal(fortSableVariants.get(id).mainRoad.material.wornTarmac.centreLine, undefined);
  }
});

test('the painted Satellite Array spur connects the existing road to a blended hardstand in SABLE_001 only', () => {
  const preset = fortSableVariants.get('SABLE_001');
  const terrain = createTerrain(preset);
  const network = createRoadNetwork(preset, terrain);
  const finish = createCompoundFinish(preset.materials.compoundFinish, preset.base.size / 2, network);
  const spur = finish.surfaceRoads.find(({ spec }) => spec.id === 'spur-satellite-array');
  const approach = network.find(({ spec }) => spec.id === spur.spec.join);
  assert.deepEqual(spur.spec.points[0], approach.spec.points.at(-1));
  assert.ok(finish.hardstandAt(spur.spec.points.at(-1).x, spur.spec.points.at(-1).z, 0) > 0.9);
  assert.equal(finish.hardstandAt(84.9, 92.4, 0), 1);
  assert.ok(finish.hardstandAt(95, 92.4, 0) > 0 && finish.hardstandAt(95, 92.4, 0) < 1);
  assert.equal(finish.hardstandAt(97, 92.4, 0), 0);
  const { coverage, internal } = rasterSoilRoads([spur], 220, 30, 52, 0.25, 0.25, () => 0);
  for (const { x, z } of spur.rows.slice(0, -4)) {
    const texel = Math.floor((z - 52) * 4) * 220 + Math.floor((x - 30) * 4);
    assert.ok(coverage[texel] > 0.8);
    assert.equal(internal[texel], 1);
    assert.equal(terrain.elevationAt(x, z), 4);
  }
  for (const id of ['SABLE_002', 'SABLE_003']) {
    assert.ok(!fortSableVariants.get(id).roads.some(({ surfaceOnly }) => surfaceOnly));
  }
});

test('soil roads keep a continuous core with a soft shoulder and rounded ends', () => {
  const roads = [{ spec: { width: 4.5 }, length: 10, order: 0,
    rows: [{ x: 0, z: 0, along: 0 }, { x: 10, z: 0, along: 10 }] }];
  const { coverage } = rasterSoilRoads(roads, 64, -2.05, -3.25, 0.25, 0.1, () => 0);
  const at = (col, row) => coverage[64 * row + col];
  assert.equal(at(26, 32), 1); // The centre of the road.
  assert.ok(at(26, 51) > 0 && at(26, 51) < 0.65); // The shoulder.
  assert.equal(at(26, 60), 0); // Untouched ground.
  assert.ok(at(9, 53) < at(26, 53)); // The corner fades before the straight edge.
});

test('the exported road follows the wash and the scrub placement passes exclusions', async (t) => {
  const pathToTemp = await mkdtemp(path.join(os.tmpdir(), 'sable-variations-'));
  t.after(() => rm(pathToTemp, { recursive: true, force: true }));
  const source = fortSableVariants.get('SABLE_002');
  const preset = { ...source, terrain: { ...source.terrain, resolution: 129 }, materials: { ...source.materials, resolution: 128 } };
  const { outputDir, report } = await generateEnvironment({ rootDir: pathToTemp, preset });
  assert.ok(report.mainRoad.crossing.drop > 2.5);
  assert.ok(report.mainRoad.crossing.maxGrade <= 0.24);
  assert.ok(report.mainRoad.surface.verifiedBareWashLength >= 7.9);
  assert.ok(report.mainRoad.surface.meanPavementTone < 84);
  assert.deepEqual(report.production.scrub, { compoundPatches: 9, desertPatches: source.scrub.desertPatches });
  assert.ok(report.files['data/gully_crossing.json']);
  assert.ok(report.files['data/vegetation_placement.json']);
  await auditEnvironment(outputDir, preset.id);

  const { wornTarmac, ...originalMaterial } = preset.mainRoad.material;
  assert.ok(wornTarmac);
  const original = { ...preset, mainRoad: { ...preset.mainRoad, material: originalMaterial } };
  const terrain = createTerrain(original);
  terrain.setRouteGrade(prepareRouteGrading(terrain, createRoadNetwork(original, terrain), original.routeGrading));
  const { x, z, samples } = generatePreview(original, terrain);
  const untextured = await exportMainRoad(terrain, preset.seed, { x, z, stride: SAMPLE_STRIDE }, samples);
  const textured = await readFile(path.join(outputDir, MAIN_ROAD_FILES.model));
  assert.deepEqual(roadGeometryBytes(textured), roadGeometryBytes(untextured));
});
