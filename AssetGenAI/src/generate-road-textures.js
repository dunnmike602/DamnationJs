import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateRoadMaterial, ROAD_MATERIALS, roadMaterialScaleNote } from './generator/roadTextures.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const library = path.join(root, 'AssetGenAI', 'assets', 'road-materials');
const game = path.join(root, 'src', 'environment', 'assets', 'roads');

await mkdir(library, { recursive: true });
await mkdir(game, { recursive: true });

for (const material of ROAD_MATERIALS) {
  const started = Date.now();
  const generated = generateRoadMaterial(material.id);
  for (const [name, png] of Object.entries(generated.maps)) {
    const file = `${material.id}_${name}.png`;
    await writeFile(path.join(library, file), png);
    await copyFile(path.join(library, file), path.join(game, file));
  }
  console.log(`${material.id} ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

await writeFile(path.join(library, 'SCALE.md'), roadMaterialScaleNote());
console.log(library);
