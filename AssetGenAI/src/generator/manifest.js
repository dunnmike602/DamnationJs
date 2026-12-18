import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MAIN_ROAD_FILES, SURFACE_MAPS } from '../format.js';
import { ROAD_GROUPS } from './roadNetwork.js';
import { TERRAIN_FILES } from './terrainAssets.js';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const REPORT = 'reports/validation_report.json';
export const MANIFEST = 'data/terrain_manifest.json';
export const DATA_FILES = ['base/base_config.json', 'data/terrain_config.json', 'data/environment_metadata.json'];
const PREVIEW_FILES = ['preview/terrain.json', 'preview/terrain_samples.f32', 'preview/heightfield.f32'];
export const EXTRA_FILES = ['data/gully_crossing.json', 'data/vegetation_placement.json'];
export const rockModelPaths = Array.from({ length: 12 }, (_, i) => `rocks/rock_${String(i + 1).padStart(2, '0')}.glb`);
export const OPTIONAL_ASSETS = [MAIN_ROAD_FILES.model, MAIN_ROAD_FILES.mask, ...Object.values(ROAD_GROUPS),
  'rocks/rock_placement.json', ...rockModelPaths];
const REQUIRED = [...PREVIEW_FILES, ...DATA_FILES, MAIN_ROAD_FILES.config,
  ...Object.values(SURFACE_MAPS).map(({ file }) => file), ...Object.values(TERRAIN_FILES)];
const ALLOWED = new Set([...REQUIRED, ...OPTIONAL_ASSETS, ...EXTRA_FILES, MANIFEST]);

export function makeManifest(preset, metadata, inventory, meshes, rocks) {
  const { generation, coordinates, dimensions } = metadata;
  const png = (width, colorSpace, bitDepth = 8) => ({ width, height: width, colorSpace, bitDepth });
  const terrainSize = preset.terrain.resolution, mapSize = preset.materials.resolution;
  const mapFormats = Object.fromEntries(Object.values(SURFACE_MAPS).map(({ file, colorSpace }) => [file, png(mapSize, colorSpace)]));
  const formats = {
    ...mapFormats,
    [TERRAIN_FILES.png]: png(terrainSize, 'linear height', 16),
    [TERRAIN_FILES.binary]: { width: terrainSize, height: terrainSize, encoding: 'float32-le', units: 'metres' },
    [TERRAIN_FILES.albedo]: png(mapSize, 'srgb'),
    [MAIN_ROAD_FILES.mask]: png(mapSize, 'linear'),
    'preview/heightfield.f32': { width: terrainSize, height: terrainSize, encoding: 'float32-le', units: 'metres' },
    'preview/terrain_samples.f32': { width: metadata.grid.x.length, height: metadata.grid.z.length, stride: metadata.grid.stride },
  };
  for (const required of REQUIRED) if (!inventory[required]) throw new Error(`Missing standard asset: ${required}.`);
  if ((preset.roadCrossing && !inventory[EXTRA_FILES[0]]) || (preset.scrub && !inventory[EXTRA_FILES[1]])) {
    throw new Error('Configured erosion or vegetation data is missing.');
  }
  const assets = Object.entries(inventory).map(([file, info]) => {
    if (!ALLOWED.has(file)) throw new Error(`Nonstandard asset name: ${file}.`);
    const format = file.split('.').at(-1);
    return {
      name: path.basename(file), path: file, status: 'generated', format,
      ...info, ...formats[file], ...meshes[file],
      ...(format === 'glb' ? { scale: 1, units: 'metres' } : {}),
    };
  });
  const applicableVariants = rocks.available ? preset.rocks.variants : 3;
  for (const file of OPTIONAL_ASSETS) {
    // Variants 01–03 are part of the standard. Extra variants are only listed when requested.
    const i = rockModelPaths.indexOf(file);
    if (i >= applicableVariants || inventory[file]) continue;
    assets.push({ name: path.basename(file), path: file, status: 'not_applicable', reason: 'Not configured for this environment.' });
  }
  assets.push({ name: path.basename(REPORT), path: REPORT, status: 'generated', format: 'json' });
  return {
    version: 1, environmentId: preset.id, name: preset.name, generation, coordinates, dimensions,
    heightEncoding: {
      png: { zeroElevation: preset.terrain.minElevation,
        metresPerStep: (preset.terrain.maxElevation - preset.terrain.minElevation) / 65535 },
      float32: 'Little-endian world elevations in metres.',
      sampleOrder: 'Rows from min Z to max Z, columns from min X to max X; endpoints included.',
    },
    settings: preset, assets: assets.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  };
}

export async function auditEnvironment(directory, id) {
  const parse = async (file) => JSON.parse(await readFile(path.join(directory, file)));
  const report = await parse(REPORT);
  if (report.status !== 'passed' || report.environmentId !== id || !report.files?.[MANIFEST]) {
    throw new Error(`There is no passed production report for ${id}. Run npm run generate first.`);
  }
  const manifest = await parse(MANIFEST);
  if (manifest.environmentId !== id || manifest.generation !== report.generation) {
    throw new Error('The manifest does not match the validation report.');
  }
  const required = new Set([...REQUIRED, MANIFEST]);
  const listed = new Map(manifest.assets.filter((asset) => asset.status === 'generated').map((asset) => [asset.path, asset]));
  for (const [file, entry] of Object.entries(report.files)) {
    if (!ALLOWED.has(file) || (file !== MANIFEST && listed.get(file)?.sha256 !== entry.sha256)) {
      throw new Error(`Unexpected or mismatched entry in the asset report: ${file}.`);
    }
    const bytes = await readFile(path.join(directory, file));
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) {
      throw new Error(`Saved asset differs from the validated file: ${file}.`);
    }
    required.delete(file);
    listed.delete(file);
  }
  listed.delete(REPORT);
  if (required.size || listed.size) throw new Error('The validated asset set is incomplete.');
  return { files: Object.keys(report.files).length, report };
}
