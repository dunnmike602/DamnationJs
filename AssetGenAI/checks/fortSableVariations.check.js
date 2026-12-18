import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fortSableVariants } from '../config/fort-sable-variations.js';
import { generateEnvironment } from '../src/generator/generateEnvironment.js';
import { auditEnvironment } from '../src/generator/manifest.js';
import { createTerrain } from '../src/generator/terrain.js';

test('all seeds preserve the road survey, and the crossing actually cuts the graded ground', () => {
  const first = fortSableVariants.get('SABLE_001');
  const uncut = createTerrain({ ...first, roadCrossing: null });
  const heights = new Set();
  for (const preset of fortSableVariants.values()) {
    assert.deepEqual(preset.roads, first.roads);
    assert.deepEqual(preset.mainRoad, first.mainRoad);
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

test('the exported road follows the wash and the scrub placement passes exclusions', async (t) => {
  const pathToTemp = await mkdtemp(path.join(os.tmpdir(), 'sable-variations-'));
  t.after(() => rm(pathToTemp, { recursive: true, force: true }));
  const source = fortSableVariants.get('SABLE_002');
  const preset = { ...source, terrain: { ...source.terrain, resolution: 129 }, materials: { ...source.materials, resolution: 128 } };
  const { outputDir, report } = await generateEnvironment({ rootDir: pathToTemp, preset });
  assert.ok(report.mainRoad.crossing.drop > 2.5);
  assert.ok(report.mainRoad.crossing.maxGrade <= 0.24);
  assert.deepEqual(report.production.scrub, { compoundPatches: 9, desertPatches: source.scrub.desertPatches });
  assert.ok(report.files['data/gully_crossing.json']);
  assert.ok(report.files['data/vegetation_placement.json']);
  await auditEnvironment(outputDir, preset.id);
});
