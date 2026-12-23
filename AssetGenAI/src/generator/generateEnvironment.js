import { randomUUID } from 'node:crypto';
import { open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MAIN_ROAD_FILES, PREVIEW_FORMAT, SAMPLE_STRIDE, samplePreviewHeight } from '../format.js';
import { prepareOutput } from './project.js';
import { generatePreview, encodeFloat32LE } from './previewData.js';
import { createTerrain, generateHeightfield } from './terrain.js';
import { generateSurfaceMaps } from './surfaceMaps.js';
import { validateData } from './validate.js';
import { validateSurfaceMaps } from './validateSurfaceMaps.js';
import { buildRoadMask, exportMainRoad } from './mainRoad.js';
import { validateMainRoad } from './validateMainRoad.js';
import { createRoadNetwork, exportRoadNetwork } from './roadNetwork.js';
import { generateRocks } from './rocks.js';
import { exportTerrainAssets } from './terrainAssets.js';
import { validateAssets } from './validateAssets.js';
import { DATA_FILES, makeManifest, MANIFEST, OPTIONAL_ASSETS, REPORT, sha256 } from './manifest.js';
import { generateScrub, SCRUB_FILE, validateScrub } from './scrub.js';
import { measureRouteGrades, prepareRouteGrading } from './routeGrading.js';
import { createCompoundFinish } from './compoundFinish.js';

const paths = {
  data: 'preview/terrain.json',
  heightfield: 'preview/heightfield.f32',
  samples: 'preview/terrain_samples.f32',
};
const json = (object) => `${JSON.stringify(object, null, 2)}\n`;

async function writeAtomic(file, contents) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, contents, { flag: 'wx' });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

export async function generateEnvironment(environment) {
  const { preset } = environment;
  const outputDir = await prepareOutput(environment);
  const reportPath = path.join(outputDir, REPORT);
  const environmentId = preset.id;
  const stage = 4;
  const lockPath = path.join(outputDir, 'reports', '.generation.lock');
  const lock = await open(lockPath, 'wx').catch((error) => {
    if (error.code === 'EEXIST') throw new Error(`Generation is already locked for ${environmentId}: ${lockPath}`);
    throw error;
  });

  try {
    await lock.writeFile(`${process.pid}\n`);
    await writeAtomic(reportPath, json({ stage, environmentId, status: 'running' }));
    const terrain = createTerrain(preset);
    const network = createRoadNetwork(preset, terrain);
    const compoundFinish = createCompoundFinish(preset.materials.compoundFinish, preset.base.size / 2, network, preset.base);
    const soilRibbons = new Set([...(compoundFinish?.ribbons ?? []),
      ...(compoundFinish?.surfaceRoads ?? []).map(({ spec }) => spec.id)]);
    if (preset.routeGrading) terrain.setRouteGrade(prepareRouteGrading(terrain, network, preset.routeGrading));
    const heightfield = generateHeightfield(preset, terrain);
    const heightBytes = encodeFloat32LE(heightfield);
    const { x, z, samples } = generatePreview(preset, terrain);
    const sampleBytes = encodeFloat32LE(samples);
    const maps = generateSurfaceMaps(preset, terrain, heightfield, compoundFinish, network);
    const textures = Object.fromEntries(Object.entries(maps).map(([key, { png, ...spec }]) =>
      [key, { ...spec, sha256: sha256(png) }]));
    const heightHash = sha256(heightBytes), sampleHash = sha256(sampleBytes);
    const grid = { file: paths.samples, x, z, stride: SAMPLE_STRIDE, encoding: 'float32-le', sha256: sampleHash };
    const roadGlb = terrain.road ? await exportMainRoad(terrain, preset.seed, grid, samples) : null;
    const markedNetwork = compoundFinish ? network.filter(({ spec }) => !compoundFinish.ribbons.has(spec.id)) : network;
    const roadMask = terrain.road || markedNetwork.length ? buildRoadMask(terrain, preset.materials.resolution, markedNetwork) : null;
    const roadSpecs = network.map(({ spec, length }) => ({ ...spec, length }));
    const mainRoad = terrain.road ? {
      ...terrain.road.spec, length: terrain.road.length, files: MAIN_ROAD_FILES, network: roadSpecs,
      sha256: { model: sha256(roadGlb), mask: sha256(roadMask) },
    } : undefined;
    const roadFiles = await exportRoadNetwork(network, grid, samples, preset.seed, soilRibbons);
    const rocks = await generateRocks(preset, terrain, network, grid, samples);
    const scrub = generateScrub(preset, terrain, network, grid, samples, rocks.placements, compoundFinish);
    const terrainFiles = await exportTerrainAssets(preset, grid, samples, heightfield, heightBytes, maps.albedo.png);
    if (rocks.available) rocks.files.set('rocks/rock_placement.json', json({
      version: 1, units: 'metres', rotation: 'radians about +Y', models: rocks.models, placements: rocks.placements,
    }));
    const additions = new Map([...roadFiles, ...rocks.files, ...terrainFiles]);
    if (scrub) additions.set(SCRUB_FILE, json(scrub));
    if (terrain.crossing) {
      const { spec, center, cut } = terrain.crossing;
      const point = (station, side) => {
        const { x, z } = terrain.road.pointAt(station, side);
        return { x, z, y: terrain.elevationAt(x, z), carve: cut(x, z, terrain.baseDistance(x, z)) };
      };
      additions.set('data/gully_crossing.json', json({
        units: 'metres', center, settings: spec, source: 'terrain/heightmap.bin',
        longitudinal: Array.from({ length: 49 }, (_, i) => point(spec.station + spec.width * (i / 48 - 0.5), 0)),
        crossWash: Array.from({ length: 63 }, (_, i) => point(spec.station, spec.length * (i / 62 - 0.5))),
      }));
    }
    const generation = sha256(JSON.stringify([PREVIEW_FORMAT, preset, heightHash, sampleHash, textures, mainRoad,
      roadMask ? sha256(roadMask) : null, [...additions].map(([file, contents]) => [file, sha256(contents)])]));
    const { width, depth, minElevation, maxElevation, resolution } = preset.terrain;
    const metadata = {
      version: PREVIEW_FORMAT, generation, environmentId, name: preset.name, seed: preset.seed,
      coordinates: { units: 'metres', up: '+Y', east: '+X', north: '+Z', bounds: terrain.bounds },
      dimensions: { width, depth, minElevation, maxElevation },
      base: preset.base, gully: preset.gully, roadCrossing: terrain.crossing?.center,
      mainRoad,
      roadFiles: [...(mainRoad ? [MAIN_ROAD_FILES.model] : []), ...roadFiles.keys()],
      rocks: rocks.available ? 'rocks/rock_placement.json' : null,
      vegetation: scrub ? SCRUB_FILE : undefined,
      surfaceMaps: { layout: 'first row min Z; first column min X; texel centres; V increases with Z', textures },
      heightfield: { file: paths.heightfield, resolution, encoding: 'float32-le', layout: 'x-fastest, from min X and min Z, inclusive', sha256: heightHash },
      grid,
    };
    const files = new Map([
      [paths.heightfield, heightBytes], [paths.samples, sampleBytes], [paths.data, json(metadata)],
      ...Object.values(maps).map(({ file, png }) => [file, png]),
      ...additions,
      [DATA_FILES[0], json({ center: { x: 0, z: 0 }, units: 'metres', ...preset.base })],
      [DATA_FILES[1], json(preset)],
      [DATA_FILES[2], json({
        environmentId, generation, name: preset.name, seed: preset.seed, coordinates: metadata.coordinates,
        dimensions: metadata.dimensions, base: preset.base, heightfield: metadata.heightfield, manifest: MANIFEST,
      })],
      [MAIN_ROAD_FILES.config, json(mainRoad ?? { main: null, network: roadSpecs })],
    ]);
    if (mainRoad) files.set(MAIN_ROAD_FILES.model, roadGlb);
    if (roadMask) files.set(MAIN_ROAD_FILES.mask, roadMask);
    const stored = new Map();
    const inventory = {};
    for (const [file, contents] of files) {
      await writeAtomic(path.join(outputDir, file), contents);
      const readBack = await readFile(path.join(outputDir, file));
      const digest = sha256(readBack);
      if (digest !== sha256(contents)) throw new Error(`Written file does not match: ${file}`);
      stored.set(file, readBack);
      inventory[file] = { bytes: readBack.length, sha256: digest };
    }

    const measurements = validateData(preset, terrain, JSON.parse(stored.get(paths.data)),
      stored.get(paths.heightfield), stored.get(paths.samples));
    const road = mainRoad ? await validateMainRoad({
      road: terrain.road, terrain, resolution: preset.materials.resolution, grid: metadata.grid, samples,
      glb: stored.get(MAIN_ROAD_FILES.model), mask: stored.get(MAIN_ROAD_FILES.mask),
      combinedMask: network.length > 0,
    }) : undefined;
    const production = await validateAssets(preset, terrain, grid, samples, network, rocks, stored, soilRibbons);
    if (preset.routeGrading) {
      production.routeGrades = measureRouteGrades(network, (x, z) => samplePreviewHeight(grid, samples, x, z));
      for (const [id, grade] of Object.entries(production.routeGrades)) {
        if (grade > preset.routeGrading.gradeLimit) throw new Error(`Route ${id} is too steep: ${(grade * 100).toFixed(1)}%.`);
      }
    }
    if (scrub) {
      production.scrub = validateScrub(JSON.parse(stored.get(SCRUB_FILE)),
        preset, terrain, network, grid, samples, compoundFinish);
    }
    const meshes = { ...production.models };
    if (road) meshes[MAIN_ROAD_FILES.model] = { vertices: road.vertices, width: road.width, length: road.length };
    const manifestBytes = Buffer.from(json(makeManifest(preset, metadata, inventory, meshes, rocks)));
    await writeAtomic(path.join(outputDir, MANIFEST), manifestBytes);
    const manifestCheck = await readFile(path.join(outputDir, MANIFEST));
    if (!manifestCheck.equals(manifestBytes)) throw new Error('The saved manifest differs from the validated asset set.');
    inventory[MANIFEST] = { bytes: manifestBytes.length, sha256: sha256(manifestBytes) };
    for (const file of OPTIONAL_ASSETS) {
      if (!files.has(file)) await rm(path.join(outputDir, file), { force: true });
    }
    const report = {
      stage, status: 'passed', environmentId, generation, measurements,
      surfaceMaps: validateSurfaceMaps(preset.materials.resolution, stored),
      mainRoad: road,
      production,
      files: inventory,
    };
    await writeAtomic(reportPath, json(report));
    return { outputDir, report };
  } catch (error) {
    await writeAtomic(reportPath, json({ stage, status: 'failed', environmentId, error: error.message }));
    throw error;
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}
