import { smoothstep } from './roadProfile.js';
import { roundedInset } from './surfaceRoads.js';
import { baseCenter } from './basePad.js';

export function createCompoundFinish(config, half, network, base = {}) {
  const { x: centerX, z: centerZ } = baseCenter(base);
  if (!config) return null;
  const { circles, parade, softEdges, hardstands = [], roadAppearance, roadStitches = [] } = config;
  const valid = (...values) => values.every(Number.isFinite);
  const ribbons = new Set();
  if (!Array.isArray(circles) || !parade) throw new Error('Compound finish requires circles and a parade rectangle.');
  for (const { id, x, z, radius, feather, replaceRibbon } of circles) {
    if (!id || !valid(x, z, radius, feather) || feather <= 0 || radius <= feather ||
        Math.max(Math.abs(x - centerX), Math.abs(z - centerZ)) + radius + feather * 0.25 > half) {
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
      Math.abs(x - centerX) + width / 2 > half || Math.abs(z - centerZ) + depth / 2 > half) {
    throw new Error('Invalid parade ground finish.');
  }
  if (!Array.isArray(hardstands) || hardstands.some(({ x, z, width, depth, radius, feather }) =>
    !valid(x, z, width, depth, radius, feather) || feather <= 0 || radius <= 0 ||
    Math.min(width, depth) <= 2 * Math.max(radius, feather) ||
    Math.abs(x - centerX) + width / 2 > half || Math.abs(z - centerZ) + depth / 2 > half)) {
    throw new Error('Invalid compound hardstand.');
  }
  if (roadAppearance && (![roadAppearance.dark, roadAppearance.light].every((v) =>
    typeof v === 'string' && /^#[\da-f]{6}$/i.test(v)) ||
    !valid(roadAppearance.opacity) || roadAppearance.opacity <= 0 || roadAppearance.opacity > 1)) {
    throw new Error('Invalid compound road appearance.');
  }
  if (softEdges && (!valid(softEdges.cornerRadius, softEdges.sandReach) ||
      softEdges.cornerRadius <= 0 || softEdges.cornerRadius >= half ||
      softEdges.sandReach <= 0 || softEdges.sandReach >= half ||
      !Array.isArray(softEdges.approaches) || softEdges.approaches.some((id) =>
        !network.some(({ spec }) => spec.id === id && !spec.allowCompound)))) {
    throw new Error('Invalid compound edge or approach finish.');
  }
  // Gate approaches stay visible tarmac meshes. Camp roads are painted into the terrain.
  const surfaceRoads = softEdges ? network.filter(({ spec }) =>
    !ribbons.has(spec.id) && spec.allowCompound) : [];
  if (!Array.isArray(roadStitches)) throw new Error('Compound road stitches must be an array.');
  const junctionPaint = roadStitches.map(({ from, to, width }, index) => {
    const inside = (p) => p && valid(p.x, p.z) && Math.max(Math.abs(p.x - centerX), Math.abs(p.z - centerZ)) + width / 2 <= half;
    if (!softEdges || !valid(width) || width <= 0 || !inside(from) || !inside(to)) {
      throw new Error(`Invalid compound road stitch ${index + 1}.`);
    }
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    if (length < 0.5) throw new Error(`Compound road stitch ${index + 1} is too short.`);
    return {
      spec: { width, allowCompound: true }, length, order: network.length + index,
      rows: [{ ...from, along: 0 }, { ...to, along: length }],
    };
  });
  const hardstandInset = ({ x, z, width, depth, radius }, px, pz) =>
    roundedInset(width / 2 - Math.abs(px - x), depth / 2 - Math.abs(pz - z), radius);
  return {
    ribbons,
    surfaceRoads,
    junctionPaint,
    roadAppearance,
    hardstandAt(px, pz, variation) {
      let weight = 0;
      for (const pad of hardstands) {
        const inset = hardstandInset(pad, px, pz);
        const edge = 0.42 * variation * (1 - smoothstep(0, pad.feather, inset));
        weight = Math.max(weight, smoothstep(0, pad.feather, inset + edge));
      }
      return weight;
    },
    hardstandClearance(px, pz) {
      return hardstands.reduce((gap, pad) => Math.min(gap, -hardstandInset(pad, px, pz)), Infinity);
    },
    sandAt(px, pz, variation) {
      const span = Math.max(Math.abs(px - centerX), Math.abs(pz - centerZ));
      if (!softEdges || span < half - softEdges.sandReach - softEdges.cornerRadius || span >= half + softEdges.sandReach) return 0;
      const { cornerRadius, sandReach } = softEdges;
      const inset = roundedInset(half - Math.abs(px - centerX), half - Math.abs(pz - centerZ), cornerRadius);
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
