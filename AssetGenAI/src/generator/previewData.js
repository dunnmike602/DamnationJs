import { SAMPLE_STRIDE } from '../format.js';

function axis(min, max, segments, features) {
  const coordinates = Array.from({ length: segments + 1 }, (_, i) => min + (max - min) * i / segments);
  for (const point of features) {
    const index = coordinates.findIndex((value) => Math.abs(value - point) < 0.05);
    if (index < 0) coordinates.push(point);
  }
  return coordinates.sort((a, b) => a - b);
}

export function generatePreview(preset, terrain) {
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const half = preset.base.size / 2;
  const centerX = preset.base.centerX ?? 0, centerZ = preset.base.centerZ ?? 0;
  const outer = half + preset.base.transitionWidth;
  const extraX = [centerX - outer, centerX - half, centerX, centerX + half, centerX + outer];
  const extraZ = [centerZ - outer, centerZ - half, centerZ, centerZ + half, centerZ + outer];
  if (terrain.road) {
    const { spec, half, pointAt, length } = terrain.road;
    const apron = half + spec.grade.flatApron;
    const edges = [-apron, -half, half, apron].map((offset) => pointAt(0, offset));
    const stations = [pointAt(0), pointAt(spec.grade.levelAt), pointAt(length)];
    if (terrain.crossing) stations.push(terrain.crossing.center);
    // Keep the pavement clear of terrain triangles even at lower preview resolutions.
    extraX.push(...edges.map(({ x }) => x).filter((x) => x >= minX && x <= maxX));
    extraZ.push(...stations.map(({ z }) => z).filter((z) => z >= minZ && z <= maxZ));
    extraZ.push(...edges.map(({ z }) => z).filter((z) => z >= minZ && z <= maxZ));
    extraX.push(...stations.map(({ x }) => x).filter((x) => x >= minX && x <= maxX));
    // A diagonal drive needs preview rows and columns along the graded corridor.
    for (let distance = 0; distance <= length; distance += 2) {
      for (const across of [-apron, -half, 0, half, apron]) {
        const point = pointAt(Math.min(distance, length), across);
        if (point.x >= minX && point.x <= maxX) extraX.push(point.x);
        if (point.z >= minZ && point.z <= maxZ) extraZ.push(point.z);
      }
    }
  }
  const x = axis(minX, maxX, preset.terrain.previewSegments, extraX);
  const z = axis(minZ, maxZ, preset.terrain.previewSegments, extraZ);
  const samples = new Float32Array(x.length * z.length * SAMPLE_STRIDE);
  let index = 0;
  for (const worldZ of z) {
    for (const worldX of x) {
      const height = terrain.elevationAt(worldX, worldZ);
      samples[index] = height;
      samples.set(terrain.previewWeightsAt(worldX, worldZ, height), index + 1);
      index += SAMPLE_STRIDE;
    }
  }
  return { x, z, samples };
}

export function encodeFloat32LE(values) {
  const buffer = Buffer.allocUnsafe(values.length * 4);
  for (let i = 0; i < values.length; i++) buffer.writeFloatLE(values[i], i * 4);
  return buffer;
}
