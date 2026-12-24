import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { BASE_OFFSET } from '../src/world/fortSableScale.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.resolve(root, process.argv[2] ?? 'AssetGenAI/exports/fort-sable-1000/terrain/SABLE_001');
const report = JSON.parse(await readFile(path.join(source, 'reports/validation_report.json'), 'utf8'));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function readVerified(file) {
  const contents = await readFile(path.join(source, file));
  const entry = report.files?.[file];
  if (entry?.bytes !== contents.length || entry.sha256 !== hash(contents)) {
    throw new Error(`The validation report does not match ${file}.`);
  }
  return contents;
}

if (report.status !== 'passed' || report.environmentId !== 'SABLE_001' ||
    path.basename(source) !== 'SABLE_001') {
  throw new Error('The main game accepts only a validated SABLE_001 export.');
}
const preview = JSON.parse(await readVerified('preview/terrain.json'));
const grid = await readVerified('preview/terrain_samples.f32');
const { version, environmentId, generation, coordinates, dimensions, base, grid: gridInfo, mainRoad } = preview;
if (version !== 1 || environmentId !== report.environmentId || generation !== report.generation ||
    coordinates.up !== '+Y' || coordinates.north !== '+Z' || coordinates.units !== 'metres' ||
    dimensions.width !== 1000 || dimensions.depth !== 1000 ||
    base.centerX !== BASE_OFFSET.x || base.centerZ !== BASE_OFFSET.z || base.size !== 211 || base.elevation !== 4 ||
    gridInfo.stride !== 5 || gridInfo.encoding !== 'float32-le' ||
    grid.length !== gridInfo.x.length * gridInfo.z.length * 20 || gridInfo.sha256 !== hash(grid)) {
  throw new Error(`${environmentId} uses incompatible dimensions, coordinates or grid format.`);
}

if (!(report.stage >= 3) || !mainRoad || mainRoad.files?.model !== 'roads/main_roads.glb' ||
    mainRoad.files?.config !== 'roads/road_config.json') {
  throw new Error('Generate the terrain and main road together before importing them into the game.');
}
const roadConfig = JSON.parse(await readVerified('roads/road_config.json'));
const road = await readVerified('roads/main_roads.glb');
if (!isDeepStrictEqual(roadConfig, mainRoad) || hash(road) !== mainRoad.sha256?.model ||
    mainRoad.end?.x !== BASE_OFFSET.x - 75 || mainRoad.end?.z !== BASE_OFFSET.z - 101 || mainRoad.width !== 5.3) {
  throw new Error('The main road does not match the Fort Sable game layout.');
}

if (report.stage < 4 || !preview.vegetation ||
    !mainRoad.network?.some((entry) => entry.id === 'parade-road-s')) {
  throw new Error('Select the complete Fort Sable export with the camp roads and scrub data.');
}
const { range } = JSON.parse(await readVerified('data/terrain_config.json'));
const target = path.join(root, 'src/environment/assets');
const files = new Map([
  ['sable_grid.bin', grid],
  ['sable_main_road.glb', road],
]);
for (const name of ['secondary_roads', 'tracks']) {
  files.set(`sable_${name}.glb`, await readVerified(`roads/${name}.glb`));
}
for (const name of ['albedo', 'normal', 'roughness', 'ao']) {
  files.set(`sable_terrain_${name}.png`, await readVerified(`textures/terrain_${name}.png`));
}
const rocks = JSON.parse(await readVerified('rocks/rock_placement.json'));
if (!Array.isArray(rocks.models) || rocks.models.length !== 5 ||
    rocks.placements?.length !== report.production?.rocks) {
  throw new Error('Rock data does not match the validated Fort Sable export.');
}
for (const [i, model] of rocks.models.entries()) {
  const id = `rock_${String(i + 1).padStart(2, '0')}`;
  if (model.id !== id || model.file !== `rocks/${id}.glb`) throw new Error('Unexpected Fort Sable rock model.');
  files.set(`sable_${id}.glb`, await readVerified(model.file));
}
files.set('sable_rock_placement.json', Buffer.from(JSON.stringify(rocks)));
files.set('sable_vegetation_placement.json', await readVerified('data/vegetation_placement.json'));
files.set('sable_grid.json', Buffer.from(`${JSON.stringify({
  environmentId, name: preview.name, generation, ...dimensions, baseSize: base.size, baseElevation: base.elevation,
  mountains: { eastFoot: range.eastFoot, northFoot: range.northFoot, southFoot: range.southFoot, southFrom: range.southFrom },
  mainRoad: { start: mainRoad.start, end: mainRoad.end, width: mainRoad.width, sha256: mainRoad.sha256.model },
  roads: mainRoad.network, crossing: report.mainRoad.crossing, x: gridInfo.x, z: gridInfo.z,
}, null, 2)}\n`));
await mkdir(target, { recursive: true });
for (const [name, bytes] of files) await writeFile(path.join(target, name), bytes);
const roadLibrary = path.join(root, 'AssetGenAI/assets/road-materials');
const roadTarget = path.join(target, 'roads');
await mkdir(roadTarget, { recursive: true });
for (const family of ['asphalt', 'gravel', 'earth', 'sand', 'track']) {
  for (const map of ['albedo', 'normal', 'roughness', 'height']) {
    const file = `${family}_${map}.png`;
    await writeFile(path.join(roadTarget, file), await readFile(path.join(roadLibrary, file)));
  }
}
console.log(`Imported ${files.size} game assets for ${preview.name} from ${source}.`);
