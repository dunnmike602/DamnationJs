import { lstat, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { createServer } from 'vite';
import { fortSableVariants, variationRoot } from '../config/fort-sable-variations.js';
import { auditEnvironment, sha256 } from './generator/manifest.js';
import { projectRoot } from './generator/project.js';
import { serveEnvironment } from '../vite.config.js';

const views = [['overhead', 'aerial.png'], ['ground', 'ground.png'], ['crossing', 'road_crossing.png']];
async function previewTargets(root, ids, refresh) {
  const targets = [];
  for (const id of ids) {
    const directory = path.join(root, id);
    const { report } = await auditEnvironment(directory, id);
    const output = path.join(directory, 'preview');
    const indexPath = path.join(output, 'preview_index.json');
    let existing;
    if (refresh) {
      existing = JSON.parse(await readFile(indexPath, 'utf8'));
      if (existing.generation !== report.generation) throw new Error(`Not a preview of this generation: ${indexPath}`);
    }
    const targetViews = report.mainRoad?.surface ? [...views, ['road', 'tarmac_detail.png']] : views;
    for (const file of [...targetViews.map((view) => view[1]), 'preview_index.json']) {
      if (existing) {
        if (file !== 'preview_index.json' &&
            sha256(await readFile(path.join(output, file))) !== existing.images.find((image) => image.file === file)?.sha256) {
          throw new Error(`Not an unchanged generated preview: ${path.join(output, file)}`);
        }
        continue;
      }
      if (await lstat(path.join(output, file)).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      })) throw new Error(`Preview already exists: ${path.join(output, file)}`);
    }
    targets.push({ id, output, generation: report.generation, refresh: !!existing, views: targetViews });
  }
  return targets;
}

async function captureViews(page, port, targets) {
  const captured = [];
  for (const target of targets) {
    const pageErrors = [];
    const onError = (error) => pageErrors.push(error.message);
    page.on('pageerror', onError);
    await page.goto(`http://127.0.0.1:${port}/?variation=${target.id}`);
    await page.waitForFunction(() => !document.querySelector('#controls').disabled ||
      document.querySelector('#status').dataset.error, undefined, { timeout: 25_000 });
    const error = await page.locator('#status').getAttribute('data-error');
    if (error) throw new Error(`${target.id}: ${await page.locator('#status').textContent()}`);
    await page.waitForFunction(() => document.querySelector('#surface').dataset.displayed === 'material', undefined,
      { timeout: 20_000 });
    if (await page.locator('#scrub-control').isHidden()) throw new Error(`Scrub layer missing for ${target.id}.`);
    const images = [];
    for (const [view, file] of target.views) {
      await page.locator(`[data-view="${view}"]`).click();
      await page.waitForFunction((v) =>
        document.querySelector(`[data-view="${v}"]`).getAttribute('aria-pressed') === 'true', view);
      const style = await page.addStyleTag({ content: `
        .panel { width: min(460px, 42vw); pointer-events: none; padding: 12px 16px; }
        .panel fieldset, .panel .hint { display: none; }
      ` });
      const bytes = await page.screenshot({ animations: 'disabled' });
      await style.evaluate((node) => node.remove());
      const { width, height, data } = PNG.sync.read(bytes, { checkCRC: true });
      const colors = new Set();
      for (let y = 320; y < 760; y += 14) {
        for (let x = 440; x < 1110; x += 14) {
          const i = (y * width + x) * 4;
          colors.add((data[i] >> 2) * 4096 + (data[i + 1] >> 2) * 64 + (data[i + 2] >> 2));
        }
      }
      if (width !== 1440 || height !== 900 || colors.size < 18 || pageErrors.length) {
        throw new Error(`Preview image did not render for ${target.id}/${file}: ${pageErrors.join('; ')}`);
      }
      images.push({ file, view, width, height, sha256: sha256(bytes), bytes });
    }
    page.off('pageerror', onError);
    captured.push({ ...target, images });
  }
  for (const { id, output, generation, images, refresh } of captured) {
    const flag = refresh ? 'w' : 'wx';
    for (const { file, bytes } of images) await writeFile(path.join(output, file), bytes, { flag });
    await writeFile(path.join(output, 'preview_index.json'), `${JSON.stringify({
      generation, images: images.map(({ bytes, ...image }) => image),
    }, null, 2)}\n`, { flag });
    console.log(`${id}: ${images.length} checked preview images`);
  }
}

export async function capturePreviews(root, ids, { refresh = false } = {}) {
  const targets = await previewTargets(root, ids, refresh);
  const server = await createServer({
    root: projectRoot, server: { host: '127.0.0.1', port: 0, watch: null },
    plugins: [{ name: 'assetgen-capture-source', enforce: 'pre', configureServer: (vite) => serveEnvironment(vite, root) }],
  });
  let browser;
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    const options = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
    browser = process.env.ASSETGEN_BROWSER
      ? await chromium.launch({ ...options, executablePath: process.env.ASSETGEN_BROWSER })
      : await chromium.launch({ ...options, channel: 'chrome' }).catch(() => chromium.launch({ ...options, channel: 'msedge' }));
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await captureViews(page, port, targets);
  } finally {
    await browser?.close();
    await server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { refresh: { type: 'boolean' } } });
    await capturePreviews(path.resolve(projectRoot, variationRoot), fortSableVariants.keys(), values);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
