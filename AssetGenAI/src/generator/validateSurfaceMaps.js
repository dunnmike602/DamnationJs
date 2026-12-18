import { PNG } from 'pngjs';
import { SURFACE_MAPS } from '../format.js';

export function validateSurfaceMaps(resolution, entries) {
  const measurements = {};
  const maskTotal = new Uint16Array(resolution ** 2);
  for (const [name, spec] of Object.entries(SURFACE_MAPS)) {
    const bytes = entries.get(spec.file);
    if (!bytes) throw new Error(`Missing surface map: ${spec.file}`);
    const image = PNG.sync.read(bytes, { checkCRC: true });
    const type = spec.channels === 1 ? 0 : 2;
    if (image.width !== resolution || image.height !== resolution || image.depth !== 8 || image.colorType !== type) {
      throw new Error(`Incorrect dimensions or PNG format: ${spec.file}`);
    }
    let min = 255, max = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      const sample = image.data[i];
      min = Math.min(min, sample);
      max = Math.max(max, sample);
      if (spec.file.startsWith('masks/')) maskTotal[i / 4] += sample;
      if (name === 'normal' && image.data[i + 2] < 128) {
        throw new Error('Terrain normal points below the surface.');
      }
    }
    measurements[name] = { width: resolution, height: resolution, min, max };
  }
  if (maskTotal.some((sum) => Math.abs(sum - 255) > 2)) {
    throw new Error('Surface mask weights do not sum to one.');
  }
  return measurements;
}
