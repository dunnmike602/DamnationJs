import { createNoise2D } from 'simplex-noise';
import { PNG } from 'pngjs';
import { SURFACE_MAPS } from '../format.js';
import { randomFromSeed } from './terrain.js';

const clamp = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const unitByte = (a) => Math.round(clamp(a) * 255);
const toLinear = (a) => a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4;
const toSrgb = (a) => a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055;
const color = (hex) => [1, 3, 5].map((i) => toLinear(Number.parseInt(hex.slice(i, i + 2), 16) / 255));

function readSettings(materials) {
  const { resolution } = materials;
  if (!Number.isInteger(resolution) || resolution < 16 || resolution > 4096) {
    throw new Error('Material map resolution must be an integer between 16 and 4096.');
  }
  const palette = ['sand', 'rock', 'dirt', 'sediment'].map((key) => {
    const { dark, light, roughness, relief } = materials[key] ?? {};
    if (![dark, light].every((v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v)) ||
        !Number.isFinite(roughness) || roughness < 0 || roughness > 1 ||
        !Number.isFinite(relief) || relief < 0 || relief > 1) {
      throw new Error(`Use two hex colours, roughness 0–1, and relief 0–1 m for ${key}.`);
    }
    return { dark: color(dark), light: color(light), roughness, relief };
  });
  return { resolution, palette };
}

function resampleHeightfield(heights, sourceSize, resolution) {
  const grid = new Float32Array(resolution ** 2);
  const scale = (sourceSize - 1) / resolution;
  for (let row = 0, index = 0; row < resolution; row++) {
    const rz = (row + 0.5) * scale, z = Math.floor(rz);
    for (let col = 0; col < resolution; col++, index++) {
      const rx = (col + 0.5) * scale, x = Math.floor(rx);
      const a = z * sourceSize + x;
      grid[index] = lerp(lerp(heights[a], heights[a + 1], rx - x),
        lerp(heights[a + sourceSize], heights[a + sourceSize + 1], rx - x), rz - z);
    }
  }
  return grid;
}

export function generateSurfaceMaps(preset, terrain, heights) {
  const { resolution: size, palette } = readSettings(preset.materials);
  const { minX, minZ } = terrain.bounds;
  const dx = preset.terrain.width / size, dz = preset.terrain.depth / size;
  const grid = resampleHeightfield(heights, preset.terrain.resolution, size);
  const texture = Object.fromEntries(Object.entries(SURFACE_MAPS)
    .map(([key, { channels }]) => [key, Buffer.alloc(size ** 2 * channels)]));
  const textureRelief = new Float32Array(size ** 2);
  const noise = createNoise2D(randomFromSeed((preset.seed ^ 0xa53c6e19) >>> 0));
  const angle = preset.terrain.duneDirection * Math.PI / 180;
  const nx = Math.cos(angle), nz = Math.sin(angle);
  const angleRock = preset.terrain.rockGrainDirection * Math.PI / 180;
  const rx = Math.cos(angleRock), rz = Math.sin(angleRock);
  const at = (data, x, z) => data[Math.max(0, Math.min(size - 1, z)) * size + Math.max(0, Math.min(size - 1, x))];
  const slopeStepX = Math.max(1, Math.round(1 / dx)), slopeStepZ = Math.max(1, Math.round(1 / dz));
  const { albedo, normal, roughness, ao } = texture;
  const weights = [0, 0, 0, 0];
  const tones = [0, 0, 0, 0];

  for (let row = 0, i = 0; row < size; row++) {
    const z = minZ + (row + 0.5) * dz;
    for (let col = 0; col < size; col++, i++) {
      const x = minX + (col + 0.5) * dx;
      const slope = Math.hypot(
        (at(grid, col + slopeStepX, row) - at(grid, col - slopeStepX, row)) / (2 * slopeStepX * dx),
        (at(grid, col, row + slopeStepZ) - at(grid, col, row - slopeStepZ)) / (2 * slopeStepZ * dz),
      );
      const [dirt, rock, silt] = terrain.surfaceAt(x, z, grid[i], slope);
      const sand = clamp(1 - dirt - rock - silt);
      weights[0] = sand; weights[1] = rock; weights[2] = dirt; weights[3] = silt;
      texture.sand[i] = unitByte(sand);
      texture.rock[i] = unitByte(rock);
      texture.dirt[i] = unitByte(dirt);
      texture.gully[i] = unitByte(silt);

      const broad = noise(x / 32, z / 32 + 47);
      const mottling = noise(x / 5.2 + 56, z / 5.2);
      const grit = noise(x / 1.06, z / 0.94 + 28);
      const ripple = Math.sin((x * nx + z * nz) * 4.7 + 1.8 * mottling);
      const veins = noise((x * rx + z * rz) / 6.7, (-x * rz + z * rx) / 1.75 + 31);
      tones[0] = clamp(0.65 + 0.22 * broad + 0.12 * mottling + 0.09 * ripple + 0.07 * grit);
      tones[1] = clamp(0.44 + 0.18 * broad + 0.25 * veins + 0.15 * grit + 0.10 * mottling);
      tones[2] = clamp(0.58 + 0.12 * broad + 0.13 * mottling + 0.12 * grit);
      tones[3] = clamp(0.53 + 0.16 * broad + 0.23 * mottling + 0.15 * grit);
      let r = 0, g = 0, b = 0, rough = 0, detail = 0;
      for (let m = 0; m < palette.length; m++) {
        const material = palette[m], weight = weights[m], tone = tones[m];
        r += weight * lerp(material.dark[0], material.light[0], tone);
        g += weight * lerp(material.dark[1], material.light[1], tone);
        b += weight * lerp(material.dark[2], material.light[2], tone);
        rough += weight * material.roughness;
        detail += weight * material.relief;
      }
      const offset = i * 3;
      albedo[offset] = unitByte(toSrgb(r));
      albedo[offset + 1] = unitByte(toSrgb(g));
      albedo[offset + 2] = unitByte(toSrgb(b));
      roughness[i] = unitByte(rough + 0.028 * grit + 0.024 * mottling);
      let embedded = 0;
      if (preset.materials.dirt.stones && dirt > 0) {
        embedded = clamp((noise(x * 2.4, z * 2.4 + 135) - 0.54) * 2.1) * dirt *
          (0.36 + 0.64 * clamp(0.5 + mottling));
        albedo[offset] = unitByte(toSrgb(lerp(r, 0.42, embedded)));
        albedo[offset + 1] = unitByte(toSrgb(lerp(g, 0.36, embedded)));
        albedo[offset + 2] = unitByte(toSrgb(lerp(b, 0.29, embedded)));
      }
      textureRelief[i] = detail * (0.50 * grit + 0.28 * mottling + 0.39 * veins * rock + 0.32 * ripple * sand) + 0.012 * embedded;
    }
  }

  const radii = [2.4, 8.5].map((m) => ({
    x: Math.max(1, Math.round(m / dx)), z: Math.max(1, Math.round(m / dz)), m,
  }));
  for (let row = 0, i = 0; row < size; row++) {
    for (let col = 0; col < size; col++, i++) {
      // Only micro-relief enters this tangent-space normal. The mesh already represents dune slopes.
      const nx = -(at(textureRelief, col + 1, row) - at(textureRelief, col - 1, row)) / (2 * dx);
      const nz = -(at(textureRelief, col, row + 1) - at(textureRelief, col, row - 1)) / (2 * dz);
      const inverse = 1 / Math.hypot(nx, nz, 1);
      normal[i * 3] = unitByte(0.5 + 0.5 * nx * inverse);
      normal[i * 3 + 1] = unitByte(0.5 + 0.5 * nz * inverse);
      normal[i * 3 + 2] = unitByte(0.5 + 0.5 * inverse);

      // Compare opposite samples so a uniform slope does not darken.
      let cavity = 0;
      for (const { x, z, m } of radii) {
        const center = 2 * grid[i];
        cavity += (
          Math.max(0, at(grid, col - x, row) + at(grid, col + x, row) - center) +
          Math.max(0, at(grid, col, row - z) + at(grid, col, row + z) - center) +
          0.7 * Math.max(0, at(grid, col - x, row - z) + at(grid, col + x, row + z) - center) +
          0.7 * Math.max(0, at(grid, col + x, row - z) + at(grid, col - x, row + z) - center)
        ) / (m * 8);
      }
      ao[i] = unitByte(1 - 0.45 * clamp(cavity));
    }
  }

  return Object.fromEntries(Object.entries(SURFACE_MAPS).map(([name, spec]) => {
    const colorType = spec.channels === 1 ? 0 : 2;
    const png = PNG.sync.write({ width: size, height: size, data: texture[name] }, {
      inputColorType: colorType, colorType, inputHasAlpha: false, deflateLevel: 5,
    });
    return [name, { ...spec, width: size, height: size, png }];
  }));
}
