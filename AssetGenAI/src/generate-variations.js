import { cp, lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fortSableVariants, variationRoot } from '../config/fort-sable-variations.js';
import { generateEnvironment } from './generator/generateEnvironment.js';
import { auditEnvironment, sha256 } from './generator/manifest.js';
import { projectRoot, resolveEnvironment } from './generator/project.js';

const final = path.resolve(projectRoot, variationRoot);
const collection = path.dirname(final);
const parent = path.dirname(collection);
let staging;
let reserved = false;
try {
  const existing = await lstat(collection).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing) throw new Error(`The collection already exists. No files were replaced: ${collection}`);
  const sameLayout = new Set([...fortSableVariants.values()].map(({ terrain, base, mainRoad, roads, roadCrossing }) =>
    sha256(JSON.stringify([terrain.width, terrain.depth, terrain.resolution, terrain.minElevation, terrain.maxElevation,
      base, mainRoad.start, mainRoad.end, mainRoad.width, roads, roadCrossing.station]))));
  if (sameLayout.size !== 1) throw new Error('All variants must have the same surveyed layout and coordinate settings.');
  await mkdir(parent, { recursive: true });
  staging = await mkdtemp(path.join(parent, '.fort-sable-'));
  const root = path.join(staging, 'terrain');
  const heightfields = new Set();
  for (const [environmentId] of fortSableVariants) {
    const environment = resolveEnvironment({ outputRoot: root, environmentId }, projectRoot, fortSableVariants);
    console.log(`Generating ${environmentId}…`);
    const { outputDir } = await generateEnvironment(environment);
    const { files, report } = await auditEnvironment(outputDir, environmentId);
    heightfields.add(report.files['terrain/heightmap.bin'].sha256);
    const { measurements, mainRoad, production } = report;
    if (!mainRoad.crossing || measurements.elevationMax > 27 || measurements.elevationMin < -10 ||
        measurements.compoundWidth !== 211 || measurements.compoundElevation !== 4) {
      throw new Error(`${environmentId} does not meet the variation terrain or crossing requirements.`);
    }
    console.log(`${environmentId}: ${files} verified files; ${measurements.elevationMin.toFixed(2)} to ${measurements.elevationMax.toFixed(2)} m; ` +
      `${mainRoad.crossing.drop.toFixed(2)} m road dip; ${production.scrub.compoundPatches + production.scrub.desertPatches} scrub patches.`);
  }
  if (heightfields.size !== fortSableVariants.size) throw new Error('The variants must have distinct terrain geometry.');
  // Reserve the destination with an exclusive mkdir; no prior collection can be replaced.
  await mkdir(collection);
  reserved = true;
  // Windows can hold a directory open after generation. Publish only into the
  // newly reserved destination, then verify every copied file before success.
  await cp(root, final, { recursive: true, force: false, errorOnExist: true });
  for (const id of fortSableVariants.keys()) await auditEnvironment(path.join(final, id), id);
  reserved = false;
  console.log(final);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (reserved) await rm(collection, { recursive: true, force: true });
  if (staging) await rm(staging, { recursive: true, force: true });
}
