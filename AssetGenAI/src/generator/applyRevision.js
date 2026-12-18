import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { generateEnvironment } from './generateEnvironment.js';
import { auditEnvironment } from './manifest.js';

export async function applyRevision(environment, presetPath) {
  const { preset } = environment;
  const { outputDir } = await generateEnvironment(environment);
  const verified = await auditEnvironment(outputDir, preset.id);
  const temporary = `${presetPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(preset, null, 2)}\n`, { flag: 'wx' });
    await rename(temporary, presetPath);
  } finally {
    await rm(temporary, { force: true });
  }
  return verified;
}
