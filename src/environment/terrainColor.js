import * as THREE from 'three';
import grid from './assets/sable_grid.json';
import { COMPOUND } from '../world/fortSableLayout.js';

/**
 * Open ends of roads and tracks that stop in open ground.
 * Ends that join another road, a building, a gate, or a pad are not in this list.
 * `direction` points from the road toward the open end.
 * `atStart` fades the first point of the path instead of the last.
 */
export const OPEN_ROAD_ENDS = [
  { id: 'southwest-tarmac', atStart: true, length: 13, rounded: true, irregular: 1.7 },
  { id: 'east-tarmac', width: 9.9, length: 13, rounded: true, irregular: 1.7 },
  { id: 'desert-track', width: 3.4, length: 12, rounded: true, irregular: 1.7 },
  { id: 'maze-track', width: 3.6, length: 10, rounded: true, irregular: 1.5 },
];

function pathById(id) {
  if (id === 'main-road') return { width: grid.mainRoad.width, points: [grid.mainRoad.start, grid.mainRoad.end] };
  return grid.roads.find((road) => road.id === id);
}

/** Open ends with the outward direction taken from the end segment of each path. */
export function openRoadEnds() {
  return OPEN_ROAD_ENDS.map((end) => {
    if (end.dx !== undefined) return { ...end };
    const path = pathById(end.id);
    const last = path.points.at(end.atStart ? 0 : -1);
    const previous = path.points.at(end.atStart ? 1 : -2);
    const dx = last.x - previous.x;
    const dz = last.z - previous.z;
    const length = Math.hypot(dx, dz) || 1;
    return { ...end, x: last.x, z: last.z, dx: dx / length, dz: dz / length, width: path.width };
  });
}

function hash2(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function noise2(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0);
  const b = hash2(x0 + 1, y0);
  const c = hash2(x0, y0 + 1);
  const d = hash2(x0 + 1, y0 + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Fade amount at a world position for the open road ends.
 * 0 keeps the road. 1 replaces the road with the surrounding ground.
 */
export function roadEndFade(x, z, ends = openRoadEnds()) {
  let fade = 0;
  for (const end of ends) {
    const rx = x - end.x;
    const rz = z - end.z;
    const along = rx * end.dx + rz * end.dz;
    const across = -rx * end.dz + rz * end.dx;
    const halfWidth = end.width / 2 + 1.6;
    const beyondLength = end.beyond ?? 5;
    if (along < -end.length - 3 || along > beyondLength + 1 || Math.abs(across) > halfWidth + 2) continue;
    const irregularScale = end.irregular ?? 1;
    const irregular = ((noise2(x * 0.55 + 3.1, z * 0.55 + 7.7) - 0.5) * 3.2
      + (noise2(x * 1.7, z * 1.7) - 0.5) * 0.9) * irregularScale;
    const distanceFromTip = -along + irregular;
    // The road is fully removed near the tip, and it returns gradually along the fade length.
    const fullUntil = end.removeUntil ?? end.length * (end.start ?? 0.18);
    const alongProgress = THREE.MathUtils.clamp((distanceFromTip - fullUntil) / Math.max(end.length - fullUntil, 0.001), 0, 1);
    const alongFade = end.gradual ? 1 - alongProgress : 1 - smoothstep(fullUntil, end.length, distanceFromTip);
    const sideFade = 1 - smoothstep(halfWidth - 0.8, halfWidth + 1.2 + irregular * 0.4, Math.abs(across));
    // Round the end of the road, so that the end does not form a straight line across the road.
    let cornerFade = 0;
    if (end.rounded) {
      // The end has an elliptical shape. The road outside that shape fades into the ground.
      const capLength = end.length - fullUntil;
      const capProgress = THREE.MathUtils.clamp((distanceFromTip - fullUntil) / Math.max(capLength * 0.7, 0.001), 0, 1);
      const roundedWidth = halfWidth * Math.sqrt(Math.max(0, 1 - (1 - capProgress) ** 2)) + irregular * 0.35;
      cornerFade = smoothstep(roundedWidth - 0.9, roundedWidth + 0.9, Math.abs(across))
        * (1 - smoothstep(0.65, 0.7, (distanceFromTip - fullUntil) / Math.max(capLength, 0.001)))
        * sideFade;
      if (end.id === 'main-road-visible-start' && distanceFromTip > end.length - 1.2) cornerFade = 0;
    }
    const beyond = along > 0 ? 1 - smoothstep(0, beyondLength, along) : 1;
    fade = Math.max(fade, alongFade * sideFade * beyond, cornerFade * beyond);
  }
  return fade;
}

/**
 * The main road texture has no road surface between about z = -236 and z = -211.
 * The terrain colour map still contains the road in that gap, with straight sides.
 * Return the amount that blends that road colour into the surrounding ground.
 */
export function mainRoadGapBlend(x, z) {
  if (grid.mainRoad.start.x !== grid.mainRoad.end.x) return 0;
  const roadX = grid.mainRoad.start.x;
  const halfWidth = grid.mainRoad.width / 2 + 1.8;
  const irregular = (noise2(x * 0.45 + 1.3, z * 0.45 + 4.1) - 0.5) * 2.4;
  const across = Math.abs(x - roadX);
  const side = 1 - smoothstep(halfWidth - 1 + irregular * 0.5, halfWidth + 1.6 + irregular * 0.5, across);
  // Start at the boundary and end with a gradual transition before the visible road starts again.
  const along = smoothstep(-252, -249, z + irregular) * (1 - smoothstep(-216 + irregular, -210.5 + irregular, z));
  return side * along;
}

function imageCanvas(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return { canvas, context };
}

function blurredCopy(image, radius) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.filter = `blur(${radius}px)`;
  context.drawImage(image, 0, 0);
  context.filter = 'none';
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

function distanceToSegment(x, z, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = dx * dx + dz * dz;
  let t = length > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / length : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

const ROAD_PATHS = [
  { width: grid.mainRoad.width, points: [grid.mainRoad.start, grid.mainRoad.end] },
  ...grid.roads.map(({ width, points }) => ({ width, points })),
];

const DRIVEN_SHOULDERS = grid.roads
  .filter(({ id }) => id === 'southwest-tarmac' || id === 'east-tarmac' || id === 'maze-track' || id === 'desert-track')
  .map(({ id, width, points }) => ({ width: id === 'east-tarmac' ? width + 4.6 : width, points }));

function shoulderBlend(x, z) {
  let blend = 0;
  for (const path of DRIVEN_SHOULDERS) {
    const limit = path.width / 2 + 3.2;
    for (let i = 0; i < path.points.length - 1; i += 1) {
      const a = path.points[i];
      const b = path.points[i + 1];
      if (x < Math.min(a.x, b.x) - limit || x > Math.max(a.x, b.x) + limit) continue;
      if (z < Math.min(a.z, b.z) - limit || z > Math.max(a.z, b.z) + limit) continue;
      const distance = distanceToSegment(x, z, a, b);
      const irregular = (noise2(x * 0.42 + 2.2, z * 0.42 + 5.4) - 0.5) * 1.6;
      const inner = path.width / 2 - 0.15 + irregular * 0.25;
      const outer = path.width / 2 + 2.4 + irregular;
      const band = smoothstep(inner - 0.4, inner + 0.5, distance) * (1 - smoothstep(outer - 0.6, outer + 0.8, distance));
      blend = Math.max(blend, band);
    }
  }
  return blend;
}

function roadCoverage(x, z) {
  let coverage = 0;
  for (const path of ROAD_PATHS) {
    const limit = path.width / 2 + 2.5;
    for (let i = 0; i < path.points.length - 1; i += 1) {
      const a = path.points[i];
      const b = path.points[i + 1];
      if (x < Math.min(a.x, b.x) - limit || x > Math.max(a.x, b.x) + limit) continue;
      if (z < Math.min(a.z, b.z) - limit || z > Math.max(a.z, b.z) + limit) continue;
      const distance = distanceToSegment(x, z, a, b);
      coverage = Math.max(coverage, 1 - smoothstep(path.width / 2 + 0.6, limit, distance));
    }
  }
  return coverage;
}

function pixelSpan(minWorld, maxWorld, boundMin, span, size) {
  const start = Math.max(0, Math.floor(((minWorld - boundMin) / span) * size) - 1);
  const end = Math.min(size - 1, Math.ceil(((maxWorld - boundMin) / span) * size) + 1);
  return [start, end];
}

/** Stamp road coverage once per nearby pixel instead of testing every road at every pixel. */
function stampRoadCoverage(width, height, bounds) {
  const coverage = new Float32Array(width * height);
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  for (const path of ROAD_PATHS) {
    const limit = path.width / 2 + 2.5;
    for (let i = 0; i < path.points.length - 1; i += 1) {
      const a = path.points[i];
      const b = path.points[i + 1];
      const [px0, px1] = pixelSpan(Math.min(a.x, b.x) - limit, Math.max(a.x, b.x) + limit, bounds.minX, spanX, width);
      const [py0, py1] = pixelSpan(Math.min(a.z, b.z) - limit, Math.max(a.z, b.z) + limit, bounds.minZ, spanZ, height);
      for (let py = py0; py <= py1; py += 1) {
        const z = bounds.minZ + ((py + 0.5) / height) * spanZ;
        for (let px = px0; px <= px1; px += 1) {
          const x = bounds.minX + ((px + 0.5) / width) * spanX;
          const distance = distanceToSegment(x, z, a, b);
          const value = 1 - smoothstep(path.width / 2 + 0.6, limit, distance);
          const index = py * width + px;
          if (value > coverage[index]) coverage[index] = value;
        }
      }
    }
  }
  return coverage;
}

function stampShoulderBlend(width, height, bounds) {
  const blend = new Float32Array(width * height);
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  for (const path of DRIVEN_SHOULDERS) {
    const limit = path.width / 2 + 3.2;
    for (let i = 0; i < path.points.length - 1; i += 1) {
      const a = path.points[i];
      const b = path.points[i + 1];
      const [px0, px1] = pixelSpan(Math.min(a.x, b.x) - limit, Math.max(a.x, b.x) + limit, bounds.minX, spanX, width);
      const [py0, py1] = pixelSpan(Math.min(a.z, b.z) - limit, Math.max(a.z, b.z) + limit, bounds.minZ, spanZ, height);
      for (let py = py0; py <= py1; py += 1) {
        const z = bounds.minZ + ((py + 0.5) / height) * spanZ;
        for (let px = px0; px <= px1; px += 1) {
          const x = bounds.minX + ((px + 0.5) / width) * spanX;
          const distance = distanceToSegment(x, z, a, b);
          const irregular = (noise2(x * 0.42 + 2.2, z * 0.42 + 5.4) - 0.5) * 1.6;
          const inner = path.width / 2 - 0.15 + irregular * 0.25;
          const outer = path.width / 2 + 2.4 + irregular;
          const band = smoothstep(inner - 0.4, inner + 0.5, distance) * (1 - smoothstep(outer - 0.6, outer + 0.8, distance));
          const index = py * width + px;
          if (band > blend[index]) blend[index] = band;
        }
      }
    }
  }
  return blend;
}

/**
 * Build the terrain colour map used for rendering.
 * The map reduces the pale streaks on open ground, keeps the compound and the roads,
 * and fades the open road ends into the surrounding ground.
 * The fade mask is returned for the road meshes.
 */
export function createTerrainColorTextures(albedoImage, bounds) {
  const { canvas, context } = imageCanvas(albedoImage);
  const width = canvas.width;
  const height = canvas.height;
  const original = context.getImageData(0, 0, width, height);
  const source = original.data;
  // Blur by distance on the ground, whatever the map resolution is.
  const pixelsPerMetre = width / (bounds.maxX - bounds.minX);
  const blurred = blurredCopy(albedoImage, 3.4 * pixelsPerMetre);
  const broad = blurredCopy(albedoImage, 11.7 * pixelsPerMetre);
  const output = context.createImageData(width, height);
  const target = output.data;

  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const ends = openRoadEnds();
  const fadeSize = 2048;
  const fadeData = new Uint8Array(fadeSize * fadeSize * 4);
  const roadMap = stampRoadCoverage(width, height, bounds);
  const shoulderMap = stampShoulderBlend(width, height, bounds);

  const compoundEdge = 10;
  const centerX = (COMPOUND.minX + COMPOUND.maxX) / 2;
  const centerZ = (COMPOUND.minZ + COMPOUND.maxZ) / 2;
  const halfX = (COMPOUND.maxX - COMPOUND.minX) / 2;
  const halfZ = (COMPOUND.maxZ - COMPOUND.minZ) / 2;
  for (let py = 0; py < height; py += 1) {
    const z = bounds.minZ + ((py + 0.5) / height) * spanZ;
    for (let px = 0; px < width; px += 1) {
      const x = bounds.minX + ((px + 0.5) / width) * spanX;
      const index = (py * width + px) * 4;

      const insideX = 1 - smoothstep(halfX - compoundEdge, halfX + compoundEdge, Math.abs(x - centerX));
      const insideZ = 1 - smoothstep(halfZ - compoundEdge, halfZ + compoundEdge, Math.abs(z - centerZ));
      const compound = Math.min(insideX, insideZ);
      const road = roadMap[py * width + px];
      const keep = Math.max(compound, road);
      const shoulder = shoulderMap[py * width + px];

      // Open ground uses a smoothed colour. Broad colour regions stay in place.
      const smoothAmount = (1 - keep) * 0.82;
      for (let channel = 0; channel < 3; channel += 1) {
        const fine = source[index + channel];
        const medium = blurred[index + channel];
        const large = broad[index + channel];
        const smoothed = medium * 0.55 + large * 0.45;
        // Keep part of the broad variation from the original map.
        const base = fine + (smoothed - fine) * smoothAmount;
        target[index + channel] = base;
      }
      if (shoulder > 0.02) {
        const ground = [0, 0, 0];
        const reach = 7;
        const samples = [[x + reach, z], [x - reach, z], [x, z + reach], [x, z - reach]];
        for (const [sx, sz] of samples) {
          const ix = Math.min(width - 1, Math.max(0, Math.floor(((sx - bounds.minX) / spanX) * width)));
          const iy = Math.min(height - 1, Math.max(0, Math.floor(((sz - bounds.minZ) / spanZ) * height)));
          const sample = (iy * width + ix) * 4;
          for (let channel = 0; channel < 3; channel += 1) ground[channel] += blurred[sample + channel] / samples.length;
        }
        for (let channel = 0; channel < 3; channel += 1) {
          target[index + channel] += (ground[channel] - target[index + channel]) * shoulder * 0.55;
        }
      }
      target[index + 3] = 255;

      const gap = mainRoadGapBlend(x, z);
      const fade = Math.max(roadEndFade(x, z, ends), gap);
      if (fade <= 0) continue;

      // Ground colour beside and beyond the road end.
      const end = ends.reduce((best, candidate) => {
        const d = Math.hypot(candidate.x - x, candidate.z - z);
        return d < best.distance ? { distance: d, end: candidate } : best;
      }, { distance: Infinity, end: ends[0] }).end;
      const sideX = -end.dz;
      const sideZ = end.dx;
      const offset = end.width / 2 + 5;
      const samples = gap > 0 && gap >= roadEndFade(x, z, ends)
        ? [
          [grid.mainRoad.start.x + grid.mainRoad.width / 2 + 6, z],
          [grid.mainRoad.start.x - grid.mainRoad.width / 2 - 6, z],
        ]
        : [
          [x + sideX * offset, z + sideZ * offset],
          [x - sideX * offset, z - sideZ * offset],
          [end.x + end.dx * 7, end.z + end.dz * 7],
        ];
      const ground = [0, 0, 0];
      for (const [sx, sz] of samples) {
        const ix = Math.min(width - 1, Math.max(0, Math.floor(((sx - bounds.minX) / spanX) * width)));
        const iy = Math.min(height - 1, Math.max(0, Math.floor(((sz - bounds.minZ) / spanZ) * height)));
        const sample = (iy * width + ix) * 4;
        for (let channel = 0; channel < 3; channel += 1) ground[channel] += blurred[sample + channel] / samples.length;
      }
      for (let channel = 0; channel < 3; channel += 1) {
        target[index + channel] += (ground[channel] - target[index + channel]) * fade;
      }
    }
  }
  context.putImageData(output, 0, 0);

  for (let py = 0; py < fadeSize; py += 1) {
    const z = bounds.minZ + ((py + 0.5) / fadeSize) * spanZ;
    for (let px = 0; px < fadeSize; px += 1) {
      const x = bounds.minX + ((px + 0.5) / fadeSize) * spanX;
      const index = (py * fadeSize + px) * 4;
      const nearEnd = ends.some((end) => Math.abs(end.x - x) < end.length + end.width + 8
        && Math.abs(end.z - z) < end.length + end.width + 8);
      const fade = nearEnd ? roadEndFade(x, z, ends) : 0;
      const ix = Math.min(width - 1, Math.floor((px / fadeSize) * width));
      const iy = Math.min(height - 1, Math.floor((py / fadeSize) * height));
      const sample = (iy * width + ix) * 4;
      fadeData[index] = target[sample];
      fadeData[index + 1] = target[sample + 1];
      fadeData[index + 2] = target[sample + 2];
      fadeData[index + 3] = Math.round(fade * 255);
    }
  }

  const color = new THREE.CanvasTexture(canvas);
  color.flipY = false;
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = 8;
  color.wrapS = THREE.ClampToEdgeWrapping;
  color.wrapT = THREE.ClampToEdgeWrapping;
  color.needsUpdate = true;

  const fade = new THREE.DataTexture(fadeData, fadeSize, fadeSize, THREE.RGBAFormat, THREE.UnsignedByteType);
  fade.flipY = false;
  fade.colorSpace = THREE.SRGBColorSpace;
  fade.wrapS = THREE.ClampToEdgeWrapping;
  fade.wrapT = THREE.ClampToEdgeWrapping;
  fade.magFilter = THREE.LinearFilter;
  fade.minFilter = THREE.LinearFilter;
  fade.needsUpdate = true;

  return { color, fade };
}

/** Reduce the directional streaks in the original terrain normal map on open ground. */
export function softenTerrainNormal(normalImage, bounds) {
  const { canvas, context } = imageCanvas(normalImage);
  const width = canvas.width;
  const height = canvas.height;
  const original = context.getImageData(0, 0, width, height);
  const blurred = blurredCopy(normalImage, 2.4 * width / (bounds.maxX - bounds.minX));
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  for (let py = 0; py < height; py += 1) {
    const z = bounds.minZ + ((py + 0.5) / height) * spanZ;
    for (let px = 0; px < width; px += 1) {
      const x = bounds.minX + ((px + 0.5) / width) * spanX;
      const inside = x > COMPOUND.minX && x < COMPOUND.maxX && z > COMPOUND.minZ && z < COMPOUND.maxZ;
      const amount = inside ? 0.15 : 0.7;
      const index = (py * width + px) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        original.data[index + channel] += (blurred[index + channel] - original.data[index + channel]) * amount;
      }
    }
  }
  context.putImageData(original, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
