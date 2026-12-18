import { readFileSync } from 'node:fs';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import settings from '../../config/settings.js';
import sable from '../../config/environments/sable_001.js';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
export const assetFolders = ['terrain', 'roads', 'base', 'rocks', 'textures', 'masks', 'data', 'preview', 'reports'];
const presets = new Map([[sable.id, sable]]);

export function checkIdentifier(environmentId) {
  if (typeof environmentId !== 'string' || !/^[A-Z][A-Z0-9]*_[0-9]{3}$/.test(environmentId)) {
    throw new Error('Environment identifier must use the NAME_001 format.');
  }
  return environmentId;
}

export function presetFile(id) {
  return path.join(projectRoot, 'config', 'environments', `${checkIdentifier(id).toLowerCase()}.json`);
}

export function readPreset(environmentId) {
  try {
    return JSON.parse(readFileSync(presetFile(environmentId), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return presets.get(environmentId);
  }
}

export function resolveEnvironment(config = settings, root = projectRoot, available) {
  const { outputRoot, environmentId } = config;
  checkIdentifier(environmentId);
  if (typeof outputRoot !== 'string' || !outputRoot.trim()) {
    throw new Error('Set a non-empty output root in config/settings.js.');
  }
  const preset = available ? available.get(environmentId) : readPreset(environmentId);
  if (!preset || preset.id !== environmentId) throw new Error(`No preset is registered for ${environmentId}.`);
  const rootDir = path.resolve(root, outputRoot);
  return { preset, rootDir, outputDir: path.join(rootDir, environmentId) };
}

async function ensureChild(parent, name) {
  const child = path.join(parent, name);
  try {
    await mkdir(child);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const info = await lstat(child);
  if (!info.isDirectory() || info.isSymbolicLink() || path.dirname(await realpath(child)) !== parent) {
    throw new Error(`Output must be a directory inside its parent: ${child}`);
  }
  return child;
}

export async function prepareOutput({ rootDir, preset }) {
  await mkdir(rootDir, { recursive: true });
  const outputDir = await ensureChild(await realpath(rootDir), preset.id);
  for (const name of assetFolders) await ensureChild(outputDir, name);
  return outputDir;
}
