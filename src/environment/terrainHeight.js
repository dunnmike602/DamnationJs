export const WORLD_SIZE = 480;
export const ROAD_HALF_WIDTH = 7.5;
export const SHOULDER_WIDTH = 18;

export function terrainHeight(x, z) {
  const dune =
    Math.sin(x * 0.016) * Math.cos(z * 0.013) * 2.5 +
    Math.sin(x * 0.041 + 1.4) * Math.sin(z * 0.027) * 1.15 +
    Math.cos(z * 0.033 + x * 0.01) * 0.85 +
    Math.sin((x + z * 0.4) * 0.09) * 0.28;

  const ripples = Math.sin(z * 0.37) * 0.025 + Math.sin(x * 0.53 + z * 0.21) * 0.015;
  const distanceFromCenter = Math.abs(x);
  let height;

  if (distanceFromCenter <= ROAD_HALF_WIDTH) {
    height = ripples;
  } else if (distanceFromCenter >= SHOULDER_WIDTH) {
    height = dune;
  } else {
    const t = (distanceFromCenter - ROAD_HALF_WIDTH) / (SHOULDER_WIDTH - ROAD_HALF_WIDTH);
    const blend = t * t * (3 - 2 * t);
    height = ripples + (dune - ripples) * blend;
  }

  const edge = WORLD_SIZE * 0.5 - 20;
  const boundary = Math.max(Math.abs(x), Math.abs(z));
  if (boundary > edge) height += (boundary - edge) * 0.7;
  return height;
}
