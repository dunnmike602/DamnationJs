// A broad wash in the terrain itself. Use road-relative axes so the cut crosses
// the drive and cannot drift down the centre line as the seed changes.
export function createRoadCrossing(spec, road, base, noise) {
  if (!spec) return null;
  const { station, width, length, depth, meander } = spec;
  if (!road || ![station, width, length, depth, meander].every(Number.isFinite) ||
      width < 8 || depth <= 0 || length < width * 2 || meander < 0 ||
      station <= 0 || station >= road.spec.grade.levelAt ||
      Math.max(Math.abs(road.pointAt(station).x - (base.centerX ?? 0)), Math.abs(road.pointAt(station).z - (base.centerZ ?? 0))) < base.size / 2 + width / 2 + 5) {
    throw new Error('The erosion crossing must be across the graded road, outside the compound.');
  }
  const cap = (v) => Math.min(1, Math.max(0, v));
  const ease = (v) => { const t = cap(v); return t * t * (3 - 2 * t); };
  function cut(x, z, fromBase) {
    if (fromBase <= 0) return 0;
    const u = road.acrossAt(x, z), along = road.alongAt(x, z) - station;
    if (Math.abs(u) >= length / 2 || Math.abs(along) > width * 0.78 + meander * 1.5) return 0;
    const away = ease(Math.abs(u) / 28);
    const bend = away * meander * (0.64 * Math.sin(u / 23) + 0.43 * noise(u / 37, 58));
    const localWidth = width / 2 * (1 + away * 0.23 * noise(u / 35, 91));
    const bank = along - bend + away * 1.1 * noise(u / 8, along / 10 + 56);
    const crossSection = (1 + Math.cos(Math.PI * cap(Math.abs(bank) / localWidth))) * 0.5;
    return depth * (1 + away * 0.29 * noise(u / 31, 13)) * crossSection *
      (1 - ease((Math.abs(u) - length * 0.34) / (length * 0.16))) * ease(fromBase / 17);
  }
  return { spec, center: road.pointAt(station), cut };
}
