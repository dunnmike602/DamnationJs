/** Compound pad centre. Older presets stay centred on the origin. */
export function baseCenter(base) {
  return { x: base.centerX ?? 0, z: base.centerZ ?? 0 };
}

export function padDistance(base, x, z) {
  const { x: cx, z: cz } = baseCenter(base);
  return Math.max(Math.abs(x - cx), Math.abs(z - cz));
}
