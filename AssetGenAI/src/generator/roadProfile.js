const unit = (value) => Math.min(1, Math.max(0, value));
export function smoothstep(lo, hi, value) {
  const t = unit((value - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

export function createRoadProfile(spec, bounds, base, limits) {
  if (!spec) return null;
  const { start, end, width, grade, material } = spec;
  const { startElevation, endElevation, levelAt, startBlend = 0, flatApron, shoulderWidth } = grade;
  const length = Math.hypot(end.x - start.x, end.z - start.z);
  const colors = [material.asphalt, material.dust, material.paint];
  if (material.wornTarmac) colors.push(material.wornTarmac.asphalt, material.wornTarmac.dust);
  const stripe = material.wornTarmac?.centreLine;
  if (stripe) {
    colors.push(stripe.paint);
    if (!Number.isFinite(stripe.width) || stripe.width < 0.06 || stripe.width > Math.min(0.25, width / 3)) {
      throw new Error('The tarmac centre line must have a valid width in metres.');
    }
  }
  if (![start.x, start.z, end.x, end.z, width, startElevation, endElevation, levelAt, startBlend, flatApron, shoulderWidth]
    .every(Number.isFinite) || length < 1 || width <= 0 || flatApron <= 0 ||
    shoulderWidth <= flatApron || startBlend < 0 || levelAt <= 0 || levelAt > length ||
    [startElevation, endElevation].some((y) => y < limits.minElevation || y > limits.maxElevation) ||
      !colors.every((hex) => typeof hex === 'string' && /^#[\da-f]{6}$/i.test(hex))) {
    throw new Error('Main road settings are invalid.');
  }
  const dx = (end.x - start.x) / length, dz = (end.z - start.z) / length;
  const half = width / 2;
  const alongAt = (x, z) => (x - start.x) * dx + (z - start.z) * dz;
  const acrossAt = (x, z) => (x - start.x) * dz - (z - start.z) * dx;
  const pointAt = (distance, across = 0) => ({
    x: start.x + distance * dx + across * dz,
    z: start.z + distance * dz - across * dx,
  });
  const heights = (distance) => startElevation + (endElevation - startElevation) * smoothstep(0, levelAt, distance);
  const corners = [pointAt(0, -half), pointAt(0, half), pointAt(length, -half), pointAt(length, half)];
  if (corners.some(({ x, z }) => x < bounds.minX - 1e-8 || x > bounds.maxX + 1e-8 ||
      z < bounds.minZ - 1e-8 || z > bounds.maxZ + 1e-8)) {
    throw new Error('The main-road footprint lies outside the terrain.');
  }
  // The level section runs onto the flat compound. Do not cut or raise its floor.
  const centerX = base.centerX ?? 0, centerZ = base.centerZ ?? 0;
  const inside = (x, z) => Math.max(Math.abs(x - centerX), Math.abs(z - centerZ)) <= base.size / 2 + 1e-8;
  if (endElevation !== base.elevation ||
      ![pointAt(length, -half), pointAt(length, half)].every(({ x, z }) => inside(x, z))) {
    throw new Error('The main road must join the compound at its floor elevation.');
  }
  for (let distance = 0; distance < levelAt; distance += 0.25) {
    if (distance + 1e-6 >= levelAt) break;
    if ([-half, 0, half].some((across) => {
      const { x, z } = pointAt(distance, across);
      return inside(x, z) && Math.abs(heights(distance) - base.elevation) > 0.002;
    })) throw new Error('The graded part of the road enters the compound before it is level.');
  }

  function gradeGround(x, z, terrainHeight) {
    const along = alongAt(x, z);
    if (along < -2 || along > length) return terrainHeight;
    const across = Math.abs(acrossAt(x, z));
    if (across >= half + shoulderWidth) return terrainHeight;
    const taper = smoothstep(half + flatApron, half + shoulderWidth, across);
    // A road that starts in open ground eases in, so no step forms across its start.
    const longitudinal = (1 - smoothstep(levelAt, length, along)) *
      (startBlend ? smoothstep(0, startBlend, along) : 1);
    const weight = (1 - taper) * longitudinal;
    return terrainHeight + (heights(along) - terrainHeight) * weight;
  }

  return { spec, half, length, alongAt, acrossAt, pointAt, heights, gradeGround };
}
