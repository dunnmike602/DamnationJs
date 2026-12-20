import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Starts GLB downloads and parsing early and in parallel.
 * `prefetchGlb` queues files. `loadGlb` returns the result for one file.
 * A file is handed out once. A second call for the same URL loads the file again.
 */

/** Most files that load at the same time. A larger number would raise memory use. */
export const MAX_PARALLEL_LOADS = 6;

/** @type {Map<string, {url: string, started: boolean, promise: Promise<object>, resolve: Function, reject: Function}>} */
const entries = new Map();
/** @type {Array<object>} */
const queue = [];
let active = 0;

function entryFor(url) {
  let entry = entries.get(url);
  if (entry) return entry;
  entry = { url, started: false, promise: null, resolve: null, reject: null };
  entry.promise = new Promise((resolve, reject) => {
    entry.resolve = resolve;
    entry.reject = reject;
  });
  // A failed prefetch must not raise an unhandled rejection before a caller asks for the file.
  entry.promise.catch(() => {});
  entries.set(url, entry);
  return entry;
}

function start(entry) {
  if (entry.started) return;
  entry.started = true;
  active += 1;
  new GLTFLoader().loadAsync(entry.url)
    .then((gltf) => {
      if (import.meta.env.DEV) gltf.scene.userData.designAsset = entry.url;
      entry.resolve(gltf);
    }, entry.reject)
    .finally(() => {
      active -= 1;
      pump();
    });
}

function pump() {
  while (active < MAX_PARALLEL_LOADS && queue.length > 0) {
    start(queue.shift());
  }
}

/** Queue files in the order that the game needs them. */
export function prefetchGlb(urls) {
  for (const url of urls) {
    const entry = entryFor(url);
    if (!entry.started && !queue.includes(entry)) queue.push(entry);
  }
  pump();
}

/** Return the parsed GLB. A file that is not yet started starts now, before the queue. */
export function loadGlb(url) {
  const entry = entryFor(url);
  start(entry);
  return entry.promise.finally(() => {
    if (entries.get(url) === entry) entries.delete(url);
  });
}
