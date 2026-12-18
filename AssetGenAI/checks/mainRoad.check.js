import assert from 'node:assert/strict';
import { test } from 'node:test';
import sable from '../config/environments/sable_001.js';
import { buildRoadMask, exportMainRoad } from '../src/generator/mainRoad.js';
import { generatePreview } from '../src/generator/previewData.js';
import { createTerrain } from '../src/generator/terrain.js';
import { validateMainRoad } from '../src/generator/validateMainRoad.js';

test('the Fort Sable road keeps the surveyed game footprint and the compound floor', () => {
  const { road, elevationAt } = createTerrain(sable);
  const { elevationAt: original } = createTerrain({ ...sable, mainRoad: undefined });
  assert.deepEqual(road.pointAt(0), { x: 2.379525, z: -250 });
  assert.deepEqual(road.pointAt(road.length), { x: 2.379525, z: -14.25 });
  assert.equal(road.spec.width, 5.3);
  assert.equal(road.acrossAt(2.379525, -105), 0);
  assert.equal(elevationAt(2.379525, -250), 2);
  assert.equal(elevationAt(2.379525, -105), 4);
  assert.equal(elevationAt(2.379525, -14.25), 4);
  for (const [x, z] of [[-60, -200], [80, -200], [0, 186], [105.5, 105.5]]) {
    assert.equal(elevationAt(x, z), original(x, z));
  }
  for (let distance = 1; distance < road.length; distance++) {
    const { x, z } = road.pointAt(distance);
    const previous = road.pointAt(distance - 1);
    assert.ok(Math.abs(elevationAt(x, z) - elevationAt(previous.x, previous.z)) < 0.025);
  }
});

test('the main road exports deterministically and clears the lower-resolution preview ground', async () => {
  const preset = { ...sable, terrain: { ...sable.terrain, previewSegments: 48 } };
  const terrain = createTerrain(preset);
  const grid = generatePreview(preset, terrain);
  const glb = await exportMainRoad(terrain, preset.seed);
  const mask = buildRoadMask(terrain, 256);
  assert.deepEqual(glb, await exportMainRoad(terrain, preset.seed));
  const report = await validateMainRoad({ road: terrain.road, terrain, resolution: 256,
    grid, samples: grid.samples, glb, mask });
  assert.equal(report.length, 235.75);
  assert.ok(report.minGap >= 0.012);
});

test('a road that leaves the playable terrain or raises the compound is rejected', () => {
  for (const [override, message] of [
    [{ start: { ...sable.mainRoad.start, z: -251 } }, /outside the terrain/],
    [{ grade: { ...sable.mainRoad.grade, endElevation: 5 } }, /floor elevation/],
  ]) {
    assert.throws(() => createTerrain({ ...sable, mainRoad: { ...sable.mainRoad, ...override } }), message);
  }
});
