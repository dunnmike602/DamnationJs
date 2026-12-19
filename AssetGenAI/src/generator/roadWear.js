import { createNoise2D } from 'simplex-noise';
import { PNG } from 'pngjs';
import { smoothstep } from './roadProfile.js';
import { randomFromSeed } from './terrain.js';

export const ROAD_TEXTURE_SIZE = [256, 8192];
const mix = (a, b, t) => a + (b - a) * t;
const byte = (value) => Math.round(Math.max(0, Math.min(255, value)));
const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

function hash(x, y, seed) {
  let k = (Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ seed) >>> 0;
  k = Math.imul(k ^ (k >>> 16), 0x45d9f3b);
  return (k ^ (k >>> 16)) >>> 0;
}

// Find irregular cell boundaries in metres. Only some of them become cracks,
// so large intact plates remain between the alligator-cracked areas.
function crackDistance(x, y, seed) {
  const cx = Math.floor(x), cy = Math.floor(y);
  let near = Infinity, next = Infinity;
  for (let j = cy - 1; j <= cy + 1; j++) {
    for (let i = cx - 1; i <= cx + 1; i++) {
      const k = hash(i, j, seed);
      const u = x - i - (0.13 + (k & 255) * 0.74 / 255);
      const v = y - j - (0.13 + ((k >>> 8) & 255) * 0.74 / 255);
      const d = u * u + v * v;
      if (d < near) { next = near; near = d; }
      else if (d < next) next = d;
    }
  }
  return (next - near) * 0.5;
}

export function generateRoadWear(terrain, seed, [width, height] = ROAD_TEXTURE_SIZE) {
  const { road, crossing } = terrain;
  const { wornTarmac: material } = road.spec.material;
  const asphalt = rgb(material.asphalt), dust = rgb(material.dust);
  const stone = [119, 108, 92], pitStone = [91, 77, 62];
  const stripe = material.centreLine, paint = stripe && rgb(stripe.paint);
  const aged = material.agedAggregate;
  const baseColor = Buffer.alloc(width * height * 4);
  const normal = Buffer.alloc(width * height * 3);
  const microHeight = new Float32Array(width * height);
  const noise = createNoise2D(randomFromSeed((seed ^ 0x671cedb9) >>> 0));
  const dx = road.spec.width / width, dy = road.length / height;

  for (let row = 0, i = 0; row < height; row++) {
    const along = (row + 0.5) * dy;
    for (let col = 0; col < width; col++, i++) {
      const across = (col + 0.5) * dx - road.half;
      const n = (u, v, offset) => noise(across * u + offset, along * v);
      const wind = n(0.65, 0.13, 61), age = n(0.26, 0.18, 19);
      const grain = n(27, 24, 2), chips = n(9.3, 8.7, 85);
      const local = n(1.7, 1.5, 37), abrasion = n(0.9, 0.56, 103);
      const rut = (1 - smoothstep(0.12, 0.48, Math.abs(Math.abs(across) - 0.91 + 0.12 * wind))) *
        (0.6 + 0.4 * wind);
      const edgeLoss = Math.max(0.018, 0.10 + 0.22 * wind + 0.14 * local + 0.14 * abrasion);
      const edgeDist = road.half - Math.abs(across) - edgeLoss;
      const shoulder = 1 - smoothstep(0.02, 0.42, edgeDist);
      const land = smoothstep(-0.035, 0.035, edgeDist + 0.043 * chips);

      let cut = 0;
      if (crossing && Math.abs(along - crossing.spec.station) < crossing.spec.width + crossing.spec.meander) {
        const { x, z } = road.pointAt(along, across);
        cut = crossing.cut(x, z, terrain.baseDistance(x, z));
      }
      // Remove the tarmac at the wash. Its visible bed is the actual terrain,
      // with the same height and stony ground material as the rest of the wash.
      const threshold = 1.03 + 0.29 * wind + 0.19 * local + 0.11 * chips;
      const wash = 1 - smoothstep(threshold - 0.12, threshold + 0.12, cut);
      const bank = smoothstep(0.12, 0.93, cut);
      const fracture = crackDistance(across * 1.20 + 0.33 * local + 0.09 * chips + (aged ? 0.17 * wind : 0),
        along * 0.93 + 0.26 * abrasion + 0.07 * grain + (aged ? 0.28 * wind : 0), seed);
      const damage = 0.42 * age + 0.29 * abrasion + 0.17 * local + 0.32 * shoulder + 0.35 * bank;
      const crack = (1 - smoothstep(aged ? 0.007 : 0.012, (aged ? 0.039 : 0.057) + 0.055 * Math.max(0, damage), fracture)) *
        smoothstep(aged ? -0.07 : -0.21, 0.32, damage);
      const spall = (1 - smoothstep(0.025, aged ? 0.12 : 0.17, fracture)) * smoothstep(0.10, 0.56, damage);
      const knot = n(0.80, 0.73, 124) + 0.25 * local + 0.09 * chips + 0.16 * damage;
      const pit = smoothstep(0.44, 0.82, knot) * smoothstep(-0.18, 0.30, damage + 0.26 * bank);
      const exposed = smoothstep(0.57, 0.91, chips + grain * 0.22) *
        (0.19 + 0.62 * pit + 0.34 * spall + 0.24 * shoulder);
      const dusty = Math.max(0, 0.04 + 0.15 * age + 0.09 * wind + 0.17 * shoulder + 0.14 * bank + 0.10 * rut);
      const aggregate = aged ? smoothstep(0.25, 0.88, 0.67 * grain + 0.42 * chips) : 0;
      const blendPaint = stripe ? (1 - smoothstep(stripe.width / 2 - 0.017, stripe.width / 2 + 0.012,
        Math.abs(across) + 0.011 * chips)) * smoothstep(0, 0.5, Math.min(along, road.length - along)) *
        smoothstep(0.51, 0.95, wash) *
        Math.max(0, 0.87 + 0.10 * local + 0.08 * grain - 0.50 * crack - 0.58 * pit - 0.22 * bank) : 0;

      for (let c = 0; c < 3; c++) {
        const stoneTone = aged ? 15 * aggregate - 5 * rut : 0;
        let value = mix(asphalt[c] + 8 * age + 9 * grain + 5 * chips + 3 * rut + stoneTone, dust[c], dusty);
        value = mix(value, pitStone[c] + 13 * chips - 14 * pit, pit);
        value = mix(value, stone[c] + 20 * grain, Math.min(0.88, 0.42 * spall + exposed));
        value = mix(value, 16 + 7 * pit + 3 * grain, crack * (0.83 - 0.52 * pit));
        if (stripe) value = mix(value, paint[c] - 14 * dusty, blendPaint);
        baseColor[4 * i + c] = byte(value);
      }
      baseColor[4 * i + 3] = byte(255 * wash * land);
      microHeight[i] = 0.0015 * grain + 0.003 * chips + 0.009 * exposed - 0.024 * pit - 0.011 * crack + 0.0026 * aggregate;
    }
  }

  for (let row = 0, i = 0; row < height; row++) {
    for (let col = 0; col < width; col++, i++) {
      const x = (microHeight[i - Number(col > 0)] - microHeight[i + Number(col + 1 < width)]) / (2 * dx);
      const y = (microHeight[i - width * Number(row > 0)] - microHeight[i + width * Number(row + 1 < height)]) / (2 * dy);
      const scale = 127.5 / Math.hypot(x, y, 1);
      normal[3 * i] = byte(127.5 + x * scale);
      normal[3 * i + 1] = byte(127.5 + y * scale);
      normal[3 * i + 2] = byte(127.5 + scale);
    }
  }
  const png = (data, colorType) => PNG.sync.write({ width, height, data }, {
    colorType, inputColorType: colorType, inputHasAlpha: colorType === 6, deflateLevel: 5,
  });
  return { albedo: png(baseColor, 6), normal: png(normal, 2) };
}
