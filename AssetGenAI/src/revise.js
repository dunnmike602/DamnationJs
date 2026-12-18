import { lstat, readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import settings from '../config/settings.js';
import { applyRevision } from './generator/applyRevision.js';
import { checkIdentifier, presetFile, readPreset, resolveEnvironment } from './generator/project.js';
import { revisePreset } from './generator/revision.js';

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { environment: { type: 'string' }, new: { type: 'string' }, apply: { type: 'boolean' } },
  });
  if (positionals.length !== 1) {
    throw new Error('Use node src/revise.js patch.json [--environment NAME_001] [--new NAME_002] [--apply].');
  }
  const from = resolveEnvironment({ ...settings, environmentId: values.environment ?? settings.environmentId });
  const targetId = checkIdentifier(values.new ?? from.preset.id);
  if (values.new && readPreset(targetId)) throw new Error(`The preset ${targetId} already exists.`);
  const patch = JSON.parse(await readFile(positionals[0], 'utf8'));
  const { preset, changed } = revisePreset({ ...from.preset, id: targetId }, patch);
  const next = resolveEnvironment({ ...settings, environmentId: targetId }, undefined, new Map([[targetId, preset]]));
  if (values.new) {
    const existing = await lstat(next.outputDir).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (existing) throw new Error(`The output for ${targetId} already exists.`);
  }
  console.log(JSON.stringify({ environmentId: targetId, derivedFrom: from.preset.id, changed, output: next.outputDir }, null, 2));
  if (!values.apply) {
    console.log('Dry run. No files were changed. Add --apply to generate and validate the revision.');
  } else {
    const file = presetFile(targetId);
    await applyRevision(next, file);
    console.log(`Validated and saved ${targetId}: ${file}`);
  }
} catch (error) {
  console.error(`Revision failed: ${error.message}`);
  process.exitCode = 1;
}
