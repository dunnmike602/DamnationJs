import { PREVIEW_FORMAT, SAMPLE_STRIDE } from '../format.js';

function requireCheck(ok, message) {
  if (!ok) throw new Error(message);
}

export function validateData(preset, terrain, data, heightfield, preview) {
  const t = preset.terrain;
  const base = preset.base;
  const half = base.size / 2;
  const floor = Math.fround(base.elevation);
  const { bounds } = terrain;
  requireCheck(data.version === PREVIEW_FORMAT && data.environmentId === preset.id &&
    data.dimensions.width === t.width && data.dimensions.depth === t.depth &&
    data.dimensions.minElevation === t.minElevation && data.dimensions.maxElevation === t.maxElevation &&
    data.heightfield.resolution === t.resolution && data.grid.stride === SAMPLE_STRIDE &&
    data.base.size === base.size && data.base.elevation === base.elevation,
  'Preview metadata does not match the environment preset.');
  requireCheck(heightfield.length === t.resolution ** 2 * 4, 'Heightfield byte length is not correct.');
  requireCheck(bounds.minX === -t.width / 2 && bounds.maxX === t.width / 2 &&
    bounds.minZ === -t.depth / 2 && bounds.maxZ === t.depth / 2, 'The terrain is not centred.');

  let min = Infinity, max = -Infinity, floorPoints = 0;
  for (let row = 0, index = 0; row < t.resolution; row++) {
    const z = bounds.minZ + t.depth * (row / (t.resolution - 1));
    for (let col = 0; col < t.resolution; col++, index += 4) {
      const x = bounds.minX + t.width * (col / (t.resolution - 1));
      const elevation = heightfield.readFloatLE(index);
      if (!Number.isFinite(elevation) || elevation < Math.fround(t.minElevation) ||
          elevation > Math.fround(t.maxElevation)) throw new Error(`Invalid elevation at sample ${row}, ${col}.`);
      min = Math.min(elevation, min);
      max = Math.max(elevation, max);
      if (Math.abs(x - (base.centerX ?? 0)) <= half && Math.abs(z - (base.centerZ ?? 0)) <= half) {
        requireCheck(elevation === floor, 'A full-resolution compound sample is not flat.');
        floorPoints++;
      }
    }
  }
  requireCheck(max > base.elevation && min < max, 'The terrain lacks elevation above the compound.');

  const { x, z } = data.grid;
  const edgeChecks = [
    [x, bounds.minX, bounds.maxX, base.centerX ?? 0],
    [z, bounds.minZ, bounds.maxZ, base.centerZ ?? 0],
  ];
  for (const [coordinates, low, high, center] of edgeChecks) {
    requireCheck(coordinates[0] === low && coordinates.at(-1) === high &&
      coordinates.every((v, i) => Number.isFinite(v) && (!i || v > coordinates[i - 1])) &&
      [center - half, center, center + half].every((v) => coordinates.includes(v)),
    'Grid bounds or exact compound edges are missing.');
  }
  requireCheck(preview.length === x.length * z.length * SAMPLE_STRIDE * 4, 'Preview byte length is not correct.');
  let maxCarve = 0, insideCarve = 0, perimeterMin = Infinity;
  const carvedColumns = new Map();
  let carvedMinZ = Infinity, carvedMaxZ = -Infinity;
  for (let row = 0, index = 0; row < z.length; row++) {
    for (let col = 0; col < x.length; col++, index += SAMPLE_STRIDE * 4) {
      const worldX = x[col], worldZ = z[row];
      const expected = Math.fround(terrain.elevationAt(worldX, worldZ));
      const actual = preview.readFloatLE(index);
      requireCheck(Number.isFinite(actual) && actual === expected, 'Preview elevation differs from the terrain.');
      for (let channel = 1; channel < SAMPLE_STRIDE; channel++) {
        const weight = preview.readFloatLE(index + channel * 4);
        requireCheck(Number.isFinite(weight) && Math.abs(weight) <= 1 && (channel === 4 || weight >= 0),
          'A preview surface weight is invalid.');
      }
      const distance = terrain.baseDistance(worldX, worldZ);
      const carve = terrain.channel(worldX, worldZ);
      if (distance <= 0) {
        requireCheck(actual === floor, 'The exact preview compound is not flat.');
        insideCarve = Math.max(insideCarve, carve);
      }
      const road = terrain.road;
      const inApproach = road && Math.abs(road.acrossAt(worldX, worldZ)) < road.half + road.spec.grade.shoulderWidth &&
        road.alongAt(worldX, worldZ) >= 0 && road.alongAt(worldX, worldZ) <= road.spec.grade.levelAt;
      const inGate = preset.gates?.some((gate) =>
        Math.hypot((worldX - gate.x) / gate.radiusX, (worldZ - gate.z) / gate.radiusZ) < 1);
      if (!inApproach && !inGate && distance >= base.transitionWidth * 0.62 && distance <= base.transitionWidth * 0.8) {
        perimeterMin = Math.min(perimeterMin, actual);
      }
      if (carve > preset.gully.depth * 0.25 && terrain.baseDistance(worldX, worldZ) > 0) {
        if (carve > (carvedColumns.get(worldX)?.carve ?? 0)) carvedColumns.set(worldX, { carve, worldZ });
        carvedMinZ = Math.min(carvedMinZ, worldZ);
        carvedMaxZ = Math.max(carvedMaxZ, worldZ);
        maxCarve = Math.max(maxCarve, carve);
      }
    }
  }
  const centerlineZ = [...carvedColumns.values()].map(({ worldZ }) => worldZ);
  const cut = [...carvedColumns.keys()].sort((a, b) => a - b);
  const gullySpan = Math.max(
    cut.length ? cut.at(-1) - cut[0] : 0,
    Number.isFinite(carvedMinZ) ? carvedMaxZ - carvedMinZ : 0,
  );
  const gullyVariation = cut.length ? Math.max(...centerlineZ) - Math.min(...centerlineZ) : 0;
  requireCheck(insideCarve === 0, 'The rear gully cuts into the compound.');
  requireCheck(perimeterMin > base.elevation, 'The compound transition is not lower than the surrounding ground.');
  requireCheck(gullySpan >= t.width * 0.35 && gullyVariation > 0 && maxCarve >= preset.gully.depth * 0.5,
    'The rear gully lacks a visible cut across the north section.');

  return {
    elevationMin: min, elevationMax: max, heightSamples: t.resolution ** 2, flatCompoundSamples: floorPoints,
    compoundWidth: base.size, compoundDepth: base.size, compoundElevation: base.elevation, perimeterMin,
    gullySpan, gullyVariation, maxCarve, previewVertices: x.length * z.length,
    previewTriangles: (x.length - 1) * (z.length - 1) * 2,
  };
}
