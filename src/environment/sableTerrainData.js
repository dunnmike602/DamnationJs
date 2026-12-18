import metadata from './assets/sable_grid.json';
import gridUrl from './assets/sable_grid.bin?url&inline';

const STRIDE = 5;
const { x: xs, z: zs } = metadata;
const encoded = atob(gridUrl.slice(gridUrl.indexOf(',') + 1));
const buffer = Uint8Array.from(encoded, (char) => char.charCodeAt(0));
const samples = new DataView(buffer.buffer);
if (samples.byteLength !== xs.length * zs.length * STRIDE * 4) {
  throw new Error('The imported SABLE_001 terrain grid is incomplete.');
}

function findCell(axis, coordinate) {
  let low = 0;
  let high = axis.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (coordinate < axis[mid]) high = mid;
    else low = mid;
  }
  return low;
}

const clampUnit = (value) => Math.max(0, Math.min(1, value));

export function sampleSableTerrain(x, z, channel = 0) {
  const i = findCell(xs, x);
  const j = findCell(zs, z);
  const u = clampUnit((x - xs[i]) / (xs[i + 1] - xs[i]));
  const v = clampUnit((z - zs[j]) / (zs[j + 1] - zs[j]));
  const left = (j * xs.length + i) * STRIDE + channel;
  const right = left + STRIDE;
  const nextRow = xs.length * STRIDE;
  const at = (index) => samples.getFloat32(index * 4, true);
  if (u + v <= 1) return at(left) * (1 - u - v) + at(right) * u + at(left + nextRow) * v;
  return at(right + nextRow) * (u + v - 1) + at(right) * (1 - v) + at(left + nextRow) * (1 - u);
}
