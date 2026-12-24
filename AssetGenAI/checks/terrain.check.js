import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sable from '../config/environments/sable_001.js';
import { SAMPLE_STRIDE } from '../src/format.js';
import { generateEnvironment } from '../src/generator/generateEnvironment.js';
import { auditEnvironment, MANIFEST } from '../src/generator/manifest.js';
import { generatePreview } from '../src/generator/previewData.js';
import { assetFolders, prepareOutput, resolveEnvironment } from '../src/generator/project.js';
import { createTerrain, generateHeightfield } from '../src/generator/terrain.js';
import { validateData } from '../src/generator/validate.js';

test('the full heightfield is finite, within the envelope, and reproducible', () => {
  const first = generateHeightfield(sable);
  const second = generateHeightfield(sable);
  assert.equal(first.length, 2048 ** 2);
  assert.deepEqual(first, second);
  assert.ok(first.every((height) => Number.isFinite(height) && height >= -50 && height <= 50));
  const terrain = createTerrain(sable);
  assert.deepEqual(terrain.bounds, { minX: -500, maxX: 500, minZ: -500, maxZ: 500 });
  assert.equal(first[0], Math.fround(terrain.elevationAt(-500, -500)));
  assert.equal(first.at(-1), Math.fround(terrain.elevationAt(500, 500)));
  const different = createTerrain({ ...sable, seed: sable.seed + 1 });
  assert.notEqual(Math.fround(different.elevationAt(-500, -500)), first[0]);
  // This coordinate previously exposed a fractional power of a negative round-off value.
  assert.ok(Number.isFinite(terrain.elevationAt(-175.98925256472887, -189.17928676111381)));
});

test('the exact compound stays flat and blends continuously on all sides', () => {
  const terrain = createTerrain(sable);
  // Sample the southern bank away from its intentional road opening.
  for (const [x, z] of [[105.5, 0], [-105.5, 0], [0, 105.5], [-44, -105.5], [105.5, 105.5]]) {
    assert.equal(terrain.elevationAt(x, z), 4);
    assert.equal(terrain.channel(x, z), 0);
    assert.ok(Math.abs(terrain.elevationAt(x * 1.00001, z * 1.00001) - 4) < 1e-5);
    assert.ok(terrain.elevationAt(x * 1.33, z * 1.33) > 4);
  }
  const preview = generatePreview(sable, terrain);
  for (const worldX of [-105.5, 0, 105.5]) {
    for (const worldZ of [-105.5, 0, 105.5]) {
      const i = preview.x.indexOf(worldX), j = preview.z.indexOf(worldZ);
      assert.ok(i >= 0 && j >= 0);
      assert.equal(preview.samples[(j * preview.x.length + i) * SAMPLE_STRIDE], 4);
    }
  }
  assert.ok((preview.x.length - 1) * (preview.z.length - 1) * 2 < 150_000);
});

test('high dunes and layered rock add distinct relief outside the protected compound', () => {
  const terrain = createTerrain(sable);
  const low = createTerrain({ ...sable, terrain: { ...sable.terrain, highDuneHeight: 0 } });
  const noRock = createTerrain({ ...sable, terrain: { ...sable.terrain, rockIntensity: 0 } });
  let highDunes = 0, exposedBands = 0;
  for (let z = -235; z <= 235; z += 5) {
    for (let x = -235; x <= 235; x += 5) {
      const height = terrain.elevationAt(x, z);
      if (height - low.elevationAt(x, z) > 5) highDunes++;
      if (height - noRock.elevationAt(x, z) > 4) exposedBands++;
      if (Math.max(Math.abs(x), Math.abs(z)) <= 105.5) {
        assert.equal(height, 4);
        assert.equal(low.elevationAt(x, z), height);
        assert.equal(noRock.elevationAt(x, z), height);
      }
    }
  }
  assert.ok(highDunes > 50);
  assert.ok(exposedBands > 50);
});

test('the rear gully meanders across the north and varies in width and depth', () => {
  const terrain = createTerrain(sable);
  const { centerX: x, centerZ: z, direction } = sable.gully;
  const angle = direction * Math.PI / 180;
  const widths = [], offsets = [], depths = [];
  for (const along of [-180, -150, -100, -50, 0, 50, 100, 150, 180]) {
    const section = [];
    for (let across = -45; across <= 45; across++) {
      const worldX = x + along * Math.cos(angle) - across * Math.sin(angle);
      const worldZ = z + along * Math.sin(angle) + across * Math.cos(angle);
      const cut = terrain.channel(worldX, worldZ);
      section.push({ across, cut });
      if (cut > 0) assert.ok(worldZ > 105.5);
    }
    const deepest = Math.max(...section.map(({ cut }) => cut));
    const bed = section.filter(({ cut }) => cut >= deepest * 0.95);
    widths.push(section.filter(({ cut }) => cut > 1).length);
    offsets.push(bed.reduce((sum, { across }) => sum + across, 0) / bed.length);
    depths.push(deepest);
  }
  assert.ok(widths.every((width) => width > 10));
  assert.ok(Math.max(...offsets) - Math.min(...offsets) > 12);
  assert.ok(Math.max(...widths) - Math.min(...widths) > 3);
  assert.ok(Math.max(...depths) - Math.min(...depths) > 2);
});

test('generation respects a configurable root, validates files, and leaves other environments unchanged', async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'assetgen-check-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const preset = {
    ...sable,
    terrain: { ...sable.terrain, resolution: 129, previewSegments: 80 },
    materials: { ...sable.materials, resolution: 128 },
  };
  const known = new Map([[preset.id, preset], ['SABLE_002', { ...preset, id: 'SABLE_002' }]]);
  const customRoot = path.join(tmp, 'my outputs');
  const other = resolveEnvironment({ outputRoot: customRoot, environmentId: 'SABLE_002' }, tmp, known);
  const otherDir = await prepareOutput(other);
  const marker = path.join(otherDir, 'data', 'marker.txt');
  await writeFile(marker, 'keep');
  const selected = resolveEnvironment({ outputRoot: 'my outputs', environmentId: preset.id }, tmp, known);
  const { outputDir, report } = await generateEnvironment(selected);
  assert.equal(report.status, 'passed');
  assert.equal(await readFile(marker, 'utf8'), 'keep');
  assert.deepEqual((await readdir(outputDir)).sort(), [...assetFolders].sort());
  for (const [file, info] of Object.entries(report.files)) {
    assert.ok(!path.basename(file).includes(preset.id));
    const bytes = await readFile(path.join(outputDir, file));
    assert.equal(bytes.length, info.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), info.sha256);
  }
  const second = await generateEnvironment(selected);
  assert.deepEqual(second.report, report);
  const audited = await auditEnvironment(outputDir, preset.id);
  assert.equal(audited.files, Object.keys(report.files).length);
  assert.equal(report.production.heightmapBitDepth, 16);
  assert.ok(report.production.heightmapError <= 0.00077);
  assert.equal(report.production.roads.length, preset.roads.length);
  assert.equal(report.production.rocks, 1077);
  const manifest = JSON.parse(await readFile(path.join(outputDir, MANIFEST)));
  assert.equal(manifest.assets.find(({ path }) => path === 'roads/main_roads.glb').width, 5.3);
  assert.deepEqual(manifest.assets.find(({ path }) => path === 'base/base_surface.glb').min, [-105.5, 4, -105.5]);
  const [height, samples, metadata] = await Promise.all([
    readFile(path.join(outputDir, 'preview', 'heightfield.f32')),
    readFile(path.join(outputDir, 'preview', 'terrain_samples.f32')),
    readFile(path.join(outputDir, 'preview', 'terrain.json'), 'utf8'),
  ]);
  height.writeFloatLE(NaN, 0);
  assert.throws(() => validateData(preset, createTerrain(preset), JSON.parse(metadata), height, samples), /Invalid elevation/);
  await writeFile(path.join(outputDir, 'terrain', 'heightmap.bin'), height);
  await assert.rejects(auditEnvironment(outputDir, preset.id), /heightmap.bin/);
  const sparse = await generateEnvironment({ ...selected, preset: {
    ...preset, mainRoad: undefined, roads: [], rocks: undefined,
  } });
  assert.equal(sparse.report.production.rocks, 0);
  const sparseManifest = JSON.parse(await readFile(path.join(outputDir, MANIFEST)));
  for (const file of ['roads/main_roads.glb', 'roads/secondary_roads.glb', 'masks/road_mask.png', 'rocks/rock_01.glb']) {
    assert.equal(sparseManifest.assets.find(({ path }) => path === file).status, 'not_applicable');
    await assert.rejects(readFile(path.join(outputDir, file)), { code: 'ENOENT' });
  }
  await auditEnvironment(outputDir, preset.id);
  const invalid = { ...selected, preset: { ...preset, gully: { ...preset.gully, width: 0 } } };
  await assert.rejects(generateEnvironment(invalid), /outside the supported ranges/);
  const failure = JSON.parse(await readFile(path.join(outputDir, 'reports', 'validation_report.json'), 'utf8'));
  assert.equal(failure.status, 'failed');
  assert.equal(await readFile(marker, 'utf8'), 'keep');
});

test('invalid IDs and redirected environment folders cannot escape the configured parent', async (t) => {
  for (const id of ['../SABLE_001', 'SABLE_1', 'sable_001', 'SABLE_001\n']) {
    assert.throws(() => resolveEnvironment({ outputRoot: 'output', environmentId: id }), /NAME_001/);
  }
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'assetgen-path-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const environment = resolveEnvironment({ outputRoot: 'output', environmentId: sable.id }, tmp);
  const target = path.join(tmp, 'outside');
  await mkdir(target);
  await mkdir(environment.rootDir);
  await symlink(target, environment.outputDir, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(prepareOutput(environment), /inside its parent/);
  assert.deepEqual(await readdir(target), []);
});
