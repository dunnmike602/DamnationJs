import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { fortSableVariants, variationRoot } from '../config/fort-sable-variations.js';
import { capturePreviews } from './capture-variations.js';
import { MAIN_ROAD_FILES, SURFACE_MAPS } from './format.js';
import { generateEnvironment } from './generator/generateEnvironment.js';
import { readGlb, roadGeometryBytes } from './generator/glbMaterial.js';
import { auditEnvironment, MANIFEST, REPORT, sha256 } from './generator/manifest.js';
import { projectRoot, resolveEnvironment } from './generator/project.js';
import { ROAD_GROUPS } from './generator/roadNetwork.js';
import { SCRUB_FILE } from './generator/scrub.js';
import { TERRAIN_FILES } from './generator/terrainAssets.js';

const root = path.resolve(projectRoot, variationRoot);
const replaceable = new Set([
  ...['albedo', 'normal', 'roughness'].map((key) => SURFACE_MAPS[key].file),
  TERRAIN_FILES.albedo, MAIN_ROAD_FILES.model, MAIN_ROAD_FILES.config,
  'preview/terrain.json', 'data/terrain_config.json', 'data/environment_metadata.json', MANIFEST,
]);
const previewImages = new Set(['aerial.png', 'ground.png', 'road_crossing.png', 'tarmac_detail.png']);
const previewIndex = 'preview/preview_index.json';

function compareSurfaceRibbons(before, after, replaced, added = [], revised = new Set()) {
  const left = readGlb(before), right = readGlb(after);
  const { materials: oldMaterials, ...oldGeometry } = left.document;
  const { materials: newMaterials, ...newGeometry } = right.document;
  const priorRibbons = new Map(oldGeometry.nodes.filter(({ mesh }) => mesh !== undefined)
    .map(({ name, mesh }) => [name, oldGeometry.meshes[mesh]]));
  if (!added.length && !revised.size) {
    assert.ok(right.binary.equals(left.binary), 'The road ribbon mesh data changed.');
    assert.deepEqual(newGeometry, oldGeometry, 'The road ribbon mesh structure changed.');
  } else {
    const ribbons = newGeometry.nodes.filter(({ mesh }) => mesh !== undefined);
    assert.deepEqual(ribbons.map(({ name }) => name), [...priorRibbons.keys(), ...added]);
    // Painted routes can change buffer offsets. Compare the protected ribbon data by name.
    for (const { name, mesh } of ribbons.slice(0, priorRibbons.size)) {
      if (revised.has(name)) continue;
      const readAttributes = (asset, { primitives }) => primitives.map(({ attributes, indices, mode }) => ({
        mode,
        attributes: Object.fromEntries(Object.entries({ ...attributes, indices }).map(([key, index]) => {
          const { bufferView, ...accessor } = asset.document.accessors[index];
          const { byteOffset = 0, byteLength, ...view } = asset.document.bufferViews[bufferView];
          return [key, { accessor, view, bytes: asset.binary.subarray(byteOffset, byteOffset + byteLength) }];
        })),
      }));
      assert.deepEqual(readAttributes(right, newGeometry.meshes[mesh]), readAttributes(left, priorRibbons.get(name)),
        `Protected geometry changed for ${name}.`);
    }
  }
  for (const { name, mesh } of newGeometry.nodes) {
    if (mesh === undefined) continue;
    for (const [i, { material }] of newGeometry.meshes[mesh].primitives.entries()) {
      const current = newMaterials[material];
      const previous = oldMaterials[priorRibbons.get(name)?.primitives[i]?.material];
      if (!replaced.has(name)) {
        assert.deepEqual(current, previous, `The ${name} road material changed.`);
        continue;
      }
      assert.equal(current.alphaMode, 'MASK');
      assert.equal(current.pbrMetallicRoughness.baseColorFactor[3], 0);
    }
  }
}

async function previewHashes(directory, report) {
  const index = await readFile(path.join(directory, previewIndex));
  const { generation, images } = JSON.parse(index);
  assert.equal(generation, report.generation, 'Preview generation must match the report.');
  const files = new Map([[previewIndex, sha256(index)]]);
  for (const { file, sha256: expected } of images) {
    assert.ok(previewImages.has(file) && !files.has(`preview/${file}`), `Unexpected preview path: ${file}`);
    const name = `preview/${file}`;
    assert.equal(sha256(await readFile(path.join(directory, name))), expected, `${file} differs from its preview index.`);
    files.set(name, expected);
  }
  for (const name of ['aerial.png', 'ground.png', 'road_crossing.png']) assert.ok(files.has(`preview/${name}`));
  if (report.mainRoad.surface) assert.ok(files.has('preview/tarmac_detail.png'));
  return files;
}

async function compareOutputs(original, next, oldReport, nextReport) {
  const oldSettings = JSON.parse(await readFile(path.join(original, 'data/terrain_config.json')));
  const newSettings = JSON.parse(await readFile(path.join(next, 'data/terrain_config.json')));
  const finish = newSettings.materials.compoundFinish;
  const existing = new Map(oldSettings.roads.map((road) => [road.id, road]));
  const added = newSettings.roads.filter(({ id }) => !existing.has(id));
  const revised = newSettings.roads.filter((road) => existing.has(road.id) &&
    !isDeepStrictEqual(road, existing.get(road.id)));
  const isPaintedSpur = ({ surfaceOnly, allowCompound, type }) => surfaceOnly && allowCompound && type === 'secondary';
  assert.ok(added.every(isPaintedSpur) &&
    revised.every((road) => isPaintedSpur(road) && isPaintedSpur(existing.get(road.id))),
    'Only painted compound spurs can be added or revised during surface refresh.');
  const addedIds = new Set(added.map(({ id }) => id));
  const revisedIds = new Set(revised.map(({ id }) => id));
  const spursChanged = added.length > 0 || revised.length > 0;
  const hardstandsChanged = JSON.stringify(oldSettings.materials.compoundFinish?.hardstands) !==
    JSON.stringify(finish?.hardstands);
  const replacedRibbons = new Set((finish?.circles ?? [])
    .map(({ replaceRibbon }) => replaceRibbon).filter(Boolean));
  const soilRibbonIds = new Set(replacedRibbons);
  if (finish?.softEdges) {
    for (const { id, allowCompound } of newSettings.roads) {
      if (allowCompound || finish.softEdges.approaches.includes(id)) soilRibbonIds.add(id);
    }
  }
  const mutable = new Set(replaceable);
  const groups = new Set(newSettings.roads.filter(({ id }) => soilRibbonIds.has(id))
    .map(({ type }) => type === 'secondary' ? ROAD_GROUPS.secondary : ROAD_GROUPS.tracks));
  for (const file of groups) mutable.add(file);
  if (replacedRibbons.size || spursChanged) mutable.add(MAIN_ROAD_FILES.mask);
  if (spursChanged || hardstandsChanged) {
    mutable.add(SCRUB_FILE);
    const readScrub = async (directory) => JSON.parse(await readFile(path.join(directory, SCRUB_FILE))).patches;
    const [before, after] = await Promise.all([readScrub(original), readScrub(next)]);
    const desert = (patches) => patches.filter(({ area }) => area === 'desert');
    assert.deepEqual(desert(after), desert(before), 'Desert scrub outside the compound changed.');
    assert.equal(after.length, before.length, 'Scrub placement count changed.');
  }
  assert.deepEqual(Object.keys(nextReport.files).sort(), Object.keys(oldReport.files).sort());
  for (const [file, entry] of Object.entries(oldReport.files)) {
    if (!mutable.has(file)) assert.deepEqual(nextReport.files[file], entry, `Protected asset changed: ${file}`);
  }
  for (const file of groups) {
    const before = await readFile(path.join(original, file));
    const after = await readFile(path.join(next, file));
    if (file === ROAD_GROUPS.secondary) {
      compareSurfaceRibbons(before, after, soilRibbonIds, [...addedIds], revisedIds);
    } else {
      compareSurfaceRibbons(before, after, soilRibbonIds);
    }
  }
  const roadBefore = roadGeometryBytes(await readFile(path.join(original, MAIN_ROAD_FILES.model)));
  const roadAfter = roadGeometryBytes(await readFile(path.join(next, MAIN_ROAD_FILES.model)));
  for (let i = 0; i < roadBefore.length; i++) {
    assert.ok(roadBefore[i].equals(roadAfter[i]), `Main-road ${['positions', 'normals', 'indices'][i]} changed.`);
  }
  const { surface, ...geometry } = nextReport.mainRoad;
  const { surface: priorSurface, ...priorGeometry } = oldReport.mainRoad;
  assert.deepEqual(geometry, priorGeometry, 'Main-road layout or crossing measurements changed.');
  assert.ok(surface.verifiedBareWashLength >= 7.9, 'The exposed wash must extend across the road.');
  delete oldSettings.materials.weatheredGround;
  delete newSettings.materials.weatheredGround;
  delete oldSettings.materials.compoundFinish;
  delete newSettings.materials.compoundFinish;
  delete oldSettings.mainRoad.material.wornTarmac;
  delete newSettings.mainRoad.material.wornTarmac;
  newSettings.roads = newSettings.roads.filter(({ id }) => !addedIds.has(id))
    .map((road) => revisedIds.has(road.id) ? existing.get(road.id) : road);
  assert.deepEqual(newSettings, oldSettings, 'Settings outside the surface profiles changed.');
  return mutable;
}

async function refresh() {
  const { values } = parseArgs({ options: { environment: { type: 'string' } } });
  const ids = values.environment ? [values.environment] : [...fortSableVariants.keys()];
  for (const id of ids) if (!fortSableVariants.has(id)) throw new Error(`Unknown Fort Sable variant: ${id}`);
  const lockPath = path.join(path.dirname(root), '.surface-refresh.lock');
  const lock = await open(lockPath, 'wx');
  let staging;
  let keepBackups = false;
  const swapped = [];
  try {
    staging = await mkdtemp(path.join(path.dirname(root), '.surface-refresh-'));
    const workRoot = path.join(staging, 'terrain');
    const outputs = [];
    for (const id of ids) {
      const original = path.join(root, id);
      const { report: oldReport } = await auditEnvironment(original, id);
      const oldPreviews = await previewHashes(original, oldReport);
      console.log(`${id}: generating staged surface assets.`);
      const { outputDir: next } = await generateEnvironment(
        resolveEnvironment({ outputRoot: workRoot, environmentId: id }, projectRoot, fortSableVariants));
      const { report: nextReport } = await auditEnvironment(next, id);
      const mutable = await compareOutputs(original, next, oldReport, nextReport);
      outputs.push({ id, original, next, oldReport, nextReport, oldPreviews, mutable });
      console.log(`${id}: protected files and main-road geometry match the original export.`);
    }

    await capturePreviews(workRoot, ids);
    // Prepare rollback copies and confirm nothing changed during generation.
    const moves = [];
    for (const { id, original, next, oldReport, nextReport, oldPreviews, mutable } of outputs) {
      const current = await auditEnvironment(original, id);
      assert.deepEqual(current.report, oldReport);
      assert.deepEqual(await previewHashes(original, oldReport), oldPreviews);
      const nextPreviews = await previewHashes(next, nextReport);
      const changed = [
        ...[...mutable].filter((file) => nextReport.files[file]?.sha256 !== oldReport.files[file]?.sha256),
        ...nextPreviews.keys(), REPORT,
      ];
      for (const file of changed) {
        const target = path.join(original, file);
        const backup = path.join(staging, 'backup', id, file);
        const newPreview = nextPreviews.has(file) && !oldPreviews.has(file);
        if (newPreview) {
          const exists = await readFile(target).then(() => true, (error) => {
            if (error.code !== 'ENOENT') throw error;
            return false;
          });
          assert.ok(!exists, `Will not replace an unindexed preview: ${target}`);
        } else {
          await mkdir(path.dirname(backup), { recursive: true });
          await copyFile(target, backup);
        }
        moves.push({ source: path.join(next, file), target, backup: newPreview ? null : backup });
      }
    }
    for (const move of moves) {
      await rename(move.source, move.target);
      swapped.push(move);
    }
    for (const { id, original, nextReport } of outputs) {
      const { report, files } = await auditEnvironment(original, id);
      assert.deepEqual(report, nextReport);
      await previewHashes(original, report);
      console.log(`${id}: ${files} verified assets and current previews at ${original}`);
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const { target, backup } of swapped.reverse()) {
      try {
        if (backup) await rename(backup, target);
        else await rm(target);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
      }
    }
    if (rollbackErrors.length) {
      keepBackups = true;
      throw new Error(`${error.message}\nRollback errors: ${rollbackErrors.join('; ')}\nBackups: ${staging}`);
    }
    throw error;
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
    if (staging && !keepBackups) await rm(staging, { recursive: true, force: true });
  }
}

refresh().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
