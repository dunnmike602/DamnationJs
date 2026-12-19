import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { defineConfig } from 'vite';
import { projectRoot, resolveEnvironment } from './src/generator/project.js';
import { fortSableVariants, variationRoot } from './config/fort-sable-variations.js';
import { MAIN_ROAD_FILES, SURFACE_MAPS } from './src/format.js';

const routes = new Map([
  ['/environment/terrain.json', ['preview', 'terrain.json', 'application/json']],
  ['/environment/terrain_samples.f32', ['preview', 'terrain_samples.f32', 'application/octet-stream']],
  ['/environment/validation_report.json', ['reports', 'validation_report.json', 'application/json']],
  ...Object.values(SURFACE_MAPS).map(({ file }) =>
    [`/environment/${file}`, [...file.split('/'), 'image/png']]),
  ...[[MAIN_ROAD_FILES.model, 'model/gltf-binary'], [MAIN_ROAD_FILES.config, 'application/json'],
    [MAIN_ROAD_FILES.mask, 'image/png'], ['terrain/terrain.glb', 'model/gltf-binary'],
    ['roads/secondary_roads.glb', 'model/gltf-binary'], ['roads/tracks.glb', 'model/gltf-binary'],
    ['rocks/rock_placement.json', 'application/json'],
    ['data/vegetation_placement.json', 'application/json'],
    ...Array.from({ length: 12 }, (_, i) =>
      [`rocks/rock_${String(i + 1).padStart(2, '0')}.glb`, 'model/gltf-binary']),
  ].map(([file, mime]) => [`/environment/${file}`, [...file.split('/'), mime]]),
]);

export function serveEnvironment(server, variantOutputRoot = variationRoot) {
  const active = resolveEnvironment();
  server.middlewares.use(async (req, res, next) => {
    const url = req.url?.split('?')[0];
    const select = /^\/environment\/variations\/([A-Z0-9_]+)\/(.+)$/.exec(url ?? '');
    if (select && !fortSableVariants.has(select[1])) return next();
    const route = routes.get(select ? `/environment/${select[2]}` : url);
    if (!route || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    const { rootDir, outputDir } = select
      ? resolveEnvironment({ outputRoot: variantOutputRoot, environmentId: select[1] }, projectRoot, fortSableVariants)
      : active;
    const [folder, filename, contentType] = route;
    try {
      const file = path.join(await realpath(rootDir), path.basename(outputDir), folder, filename);
      if (await realpath(file) !== file) throw new Error('Generated file is outside the configured output.');
      const info = await stat(file);
      if (!info.isFile()) throw new Error('Generated file is not a regular file.');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', info.size);
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(file);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch {
      res.statusCode = 404;
      res.end('Generated preview data is missing. Run npm run generate from AssetGenAI.');
    }
  });
}

export default defineConfig({
  publicDir: false,
  server: { host: '127.0.0.1', port: 4174 },
  preview: { host: '127.0.0.1', port: 4175 },
  plugins: [{
    name: 'assetgen-environment',
    configureServer: serveEnvironment,
    configurePreviewServer: serveEnvironment,
  }],
});
