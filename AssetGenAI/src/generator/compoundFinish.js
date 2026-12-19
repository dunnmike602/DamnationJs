import { smoothstep } from './roadProfile.js';
import { roundedInset } from './surfaceRoads.js';

export function createCompoundFinish(config, half, network) {
  if (!config) return null;
  const { circles, parade, softEdges } = config;
  const valid = (...values) => values.every(Number.isFinite);
  const ribbons = new Set();
  if (!Array.isArray(circles) || !parade) throw new Error('Compound finish requires circles and a parade rectangle.');
  for (const { id, x, z, radius, feather, replaceRibbon } of circles) {
    if (!id || !valid(x, z, radius, feather) || feather <= 0 || radius <= feather ||
        Math.max(Math.abs(x), Math.abs(z)) + radius + feather * 0.25 > half) {
      throw new Error(`Invalid compound ground patch: ${id}`);
    }
    if (replaceRibbon) {
      if (!network.some(({ spec }) => spec.id === replaceRibbon && spec.allowCompound && spec.exactEdges) ||
          ribbons.has(replaceRibbon)) throw new Error(`Invalid compound apron to replace: ${replaceRibbon}`);
      ribbons.add(replaceRibbon);
    }
  }
  const { x, z, width, depth, feather } = parade;
  if (!valid(x, z, width, depth, feather) || feather <= 0 || Math.min(width, depth) <= 2 * feather ||
      Math.abs(x) + width / 2 > half || Math.abs(z) + depth / 2 > half) {
    throw new Error('Invalid parade ground finish.');
  }
  if (softEdges && (!valid(softEdges.cornerRadius, softEdges.sandReach) ||
      softEdges.cornerRadius <= 0 || softEdges.cornerRadius >= half ||
      softEdges.sandReach <= 0 || softEdges.sandReach >= half ||
      !Array.isArray(softEdges.approaches) || softEdges.approaches.some((id) =>
        !network.some(({ spec }) => spec.id === id && !spec.allowCompound)))) {
    throw new Error('Invalid compound edge or approach finish.');
  }
  const surfaceRoads = softEdges ? network.filter(({ spec }) =>
    !ribbons.has(spec.id) && (spec.allowCompound || softEdges.approaches.includes(spec.id))) : [];
  return {
    ribbons,
    surfaceRoads,
    sandAt(px, pz, variation) {
      const span = Math.max(Math.abs(px), Math.abs(pz));
      if (!softEdges || span < half - softEdges.sandReach - softEdges.cornerRadius || span >= half + softEdges.sandReach) return 0;
      const { cornerRadius, sandReach } = softEdges;
      const inset = roundedInset(half - Math.abs(px), half - Math.abs(pz), cornerRadius);
      return (1 - smoothstep(-1.5, sandReach, inset + 4.2 * variation)) *
        (1 - smoothstep(0, sandReach, span - half));
    },
    paradeAt(px, pz) {
      const inset = Math.min(width / 2 - Math.abs(px - x), depth / 2 - Math.abs(pz - z));
      return smoothstep(0, feather, inset);
    },
    compactedAt(px, pz, variation) {
      let weight = 0;
      for (const patch of circles) {
        const edge = patch.radius + patch.feather * (softEdges ? 0.56 : 0.23) * variation;
        const dx = px - patch.x, dz = pz - patch.z;
        if (Math.abs(dx) >= edge || Math.abs(dz) >= edge) continue;
        weight = Math.max(weight, smoothstep(0, patch.feather, edge - Math.hypot(dx, dz)));
      }
      return weight;
    },
  };
}
