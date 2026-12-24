import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import sable from '../config/environments/sable_001.js';
import { applyRevision } from '../src/generator/applyRevision.js';
import { createRoadNetwork } from '../src/generator/roadNetwork.js';
import { revisePreset } from '../src/generator/revision.js';
import { createTerrain } from '../src/generator/terrain.js';
import { projectRoot } from '../src/generator/project.js';

test('a regional revision preserves the compound and unrelated settings', () => {
  const zone = { centerX: -180, centerZ: -30, radiusX: 65, radiusZ: 85, heightFactor: 1.8 };
  const result = revisePreset(sable, { terrain: { duneZones: [zone] } });
  assert.deepEqual(result.changed.map(({ field }) => field), ['terrain.duneZones']);
  const { duneZones, ...remaining } = result.preset.terrain;
  assert.deepEqual(remaining, sable.terrain);
  assert.deepEqual(duneZones, [zone]);
  assert.deepEqual(result.preset.roads, sable.roads);
  assert.deepEqual(result.preset.mainRoad, sable.mainRoad);
  const before = createTerrain(sable), after = createTerrain(result.preset);
  assert.equal(after.elevationAt(95, 55), before.elevationAt(95, 55));
  assert.equal(after.elevationAt(195, -30), before.elevationAt(195, -30));
  assert.ok(after.elevationAt(-180, -30) > before.elevationAt(-180, -30));
});

test('revisions reject protected keys, type changes and disconnected junctions', () => {
  assert.throws(() => revisePreset(sable, { id: 'TEST_001' }), /protected setting/);
  assert.throws(() => revisePreset(sable, { gully: { height: 7 } }), /Unknown/);
  assert.throws(() => revisePreset(sable, { base: { size: '211' } }), /Wrong setting type/);
  const terrain = createTerrain(sable);
  const roads = structuredClone(sable.roads);
  roads.find((road) => road.id === 'maze-track').points[0].x += 25;
  assert.throws(() => createRoadNetwork({ ...sable, roads }, terrain), /does not meet/);
  assert.throws(() => revisePreset(sable, JSON.parse('{"terrain":{"__proto__":{}}}')), /Not a configuration key/);
  const empty = revisePreset(sable, { roads: null, mainRoad: null, rocks: null }).preset;
  assert.equal(createRoadNetwork(empty, createTerrain(empty)).length, 0);
});

test('the revision command provides a dry run for a different environment ID', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'assetgen-revise-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const patch = path.join(directory, 'patch.json');
  await writeFile(patch, JSON.stringify({ gully: { depth: 17 } }));
  const { stdout } = await promisify(execFile)(process.execPath,
    ['src/revise.js', patch, '--environment', 'SABLE_001', '--new', 'DRYRUNTEST_001'], { cwd: projectRoot });
  assert.match(stdout, /"environmentId": "DRYRUNTEST_001"/);
  assert.match(stdout, /"field": "gully.depth"/);
  assert.match(stdout, /Dry run\. No files were changed/);
});

test('applying a revision saves only a validated preset', async (t) => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'assetgen-apply-'));
  t.after(() => rm(rootDir, { recursive: true, force: true }));
  const original = {
    ...sable, id: 'TEST_001', terrain: { ...sable.terrain, resolution: 1025, previewSegments: 256 },
    materials: { ...sable.materials, resolution: 64 },
  };
  const { preset } = revisePreset(original, { gully: { depth: 17 }, rocks: { counts: { stones: 8 } } });
  const environment = { preset, rootDir };
  const presetPath = path.join(rootDir, 'test_001.json');
  const verified = await applyRevision(environment, presetPath);
  assert.equal(verified.report.status, 'passed');
  const saved = await readFile(presetPath, 'utf8');
  assert.deepEqual(JSON.parse(saved), preset);
  assert.deepEqual(preset.roads, original.roads);
  await assert.rejects(applyRevision({ ...environment, preset: { ...preset, gully: { ...preset.gully, width: 0 } } }, presetPath));
  assert.equal(await readFile(presetPath, 'utf8'), saved);
});
