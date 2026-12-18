import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import sable from '../config/environments/sable_001.js';
import { SURFACE_MAPS } from '../src/format.js';
import { generateSurfaceMaps } from '../src/generator/surfaceMaps.js';
import { createTerrain, generateHeightfield } from '../src/generator/terrain.js';
import { validateSurfaceMaps } from '../src/generator/validateSurfaceMaps.js';

const preset = {
  ...sable,
  terrain: { ...sable.terrain, resolution: 257 },
  materials: { ...sable.materials, resolution: 192 },
};

test('surface maps are deterministic, complete and aligned with world coordinates', () => {
  const terrain = createTerrain(preset);
  const heights = generateHeightfield(preset, terrain);
  const first = generateSurfaceMaps(preset, terrain, heights);
  const second = generateSurfaceMaps(preset, terrain, heights);
  const stored = new Map(Object.values(first).map(({ file, png }) => [file, png]));
  const measurements = validateSurfaceMaps(192, stored);
  assert.deepEqual(Object.keys(first), Object.keys(SURFACE_MAPS));
  for (const name of Object.keys(first)) {
    assert.deepEqual(first[name].png, second[name].png);
    assert.ok(measurements[name].max > measurements[name].min, `${name} has no variation`);
  }

  const maps = Object.fromEntries(Object.entries(first).map(([name, { png }]) => [name, PNG.sync.read(png)]));
  const size = preset.materials.resolution;
  const localIndex = (x, z) => (Math.floor((z + 250) / 500 * size) * size + Math.floor((x + 250) / 500 * size)) * 4;
  const at = (name, x, z) => maps[name].data[localIndex(x, z)];
  assert.equal(at('dirt', 0, 0), 255);
  assert.equal(at('rock', 0, 0), 0);
  assert.equal(at('gully', 0, 0), 0);
  assert.equal(at('gully', 0, -186), 0);
  assert.ok(at('gully', 0, 186) > 160, 'Gully PNG rows must increase toward the north.');
  assert.equal(at('ao', 0, 0), 255, 'A flat floor has no macro cavity.');
  for (let i = 0; i < maps.sand.data.length; i += 4) {
    const sum = maps.sand.data[i] + maps.rock.data[i] + maps.dirt.data[i] + maps.gully.data[i];
    assert.ok(Math.abs(sum - 255) <= 2, 'The four surface masks should form one material blend.');
  }
});

test('map validation rejects missing, corrupt and wrong-resolution textures', () => {
  const terrain = createTerrain(preset);
  const maps = generateSurfaceMaps(preset, terrain, generateHeightfield(preset, terrain));
  const stored = new Map(Object.values(maps).map(({ file, png }) => [file, png]));
  assert.throws(() => validateSurfaceMaps(2048, stored), /Incorrect dimensions/);
  const bad = Buffer.from(maps.normal.png);
  bad[40] ^= 0x80;
  stored.set(maps.normal.file, bad);
  assert.throws(() => validateSurfaceMaps(192, stored));
  stored.delete(maps.normal.file);
  assert.throws(() => validateSurfaceMaps(192, stored), /Missing surface map/);
});
