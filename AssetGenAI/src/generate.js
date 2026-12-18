import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import settings from '../config/settings.js';
import { generateEnvironment } from './generator/generateEnvironment.js';
import { resolveEnvironment } from './generator/project.js';

try {
  const started = performance.now();
  const { values } = parseArgs({ options: { environment: { type: 'string' } } });
  const environment = resolveEnvironment({ ...settings, environmentId: values.environment ?? settings.environmentId });
  console.log(`Generating ${environment.preset.id}…`);
  const { outputDir, report } = await generateEnvironment(environment);
  const m = report.measurements;
  console.log(`Stage ${report.stage} validation passed in ${((performance.now() - started) / 1000).toFixed(2)} s.`);
  console.log(`${m.heightSamples.toLocaleString('en-US')} height samples; ${m.previewTriangles.toLocaleString('en-US')} preview triangles.`);
  console.log(`${Object.keys(report.surfaceMaps).length} surface maps at ${environment.preset.materials.resolution} × ${environment.preset.materials.resolution}.`);
  if (report.mainRoad) console.log(`Main road: ${report.mainRoad.length} m long × ${report.mainRoad.width} m wide.`);
  console.log(`${report.production.roads.length} additional road paths; ${report.production.rocks} rock placements.`);
  console.log(`Elevation: ${m.elevationMin.toFixed(2)} m to ${m.elevationMax.toFixed(2)} m.`);
  console.log(outputDir);
} catch (error) {
  console.error(`Generation failed: ${error.message}`);
  process.exitCode = 1;
}
