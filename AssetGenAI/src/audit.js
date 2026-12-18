import { parseArgs } from 'node:util';
import settings from '../config/settings.js';
import { auditEnvironment } from './generator/manifest.js';
import { resolveEnvironment } from './generator/project.js';

try {
  const { values } = parseArgs({ options: { environment: { type: 'string' } } });
  const { outputDir, preset } = resolveEnvironment({ ...settings, environmentId: values.environment ?? settings.environmentId });
  const { files, report } = await auditEnvironment(outputDir, preset.id);
  console.log(`${preset.id} passed: ${files} verified files; ${report.production.roads.length} additional road paths; ${report.production.rocks} rock placements.`);
  console.log(outputDir);
} catch (error) {
  console.error(`Validation failed: ${error.message}`);
  process.exitCode = 1;
}
