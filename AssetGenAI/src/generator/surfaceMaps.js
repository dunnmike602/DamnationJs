import { createNoise2D } from 'simplex-noise';
import { PNG } from 'pngjs';
import { SURFACE_MAPS } from '../format.js';
import { rasterSoilRoads } from './surfaceRoads.js';
import { randomFromSeed } from './terrain.js';

const clamp = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (lo, hi, value) => {
  const t = clamp((value - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};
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

function drivenShoulders(network, size, minX, minZ, dx, dz, noise) {
  const cover = new Float32Array(size * size);
  const roads = (network ?? []).filter(({ spec }) => !spec.allowCompound && !spec.surfaceOnly);
  for (const { spec, rows, order } of roads) {
    const half = spec.width / 2;
    const reach = half + 2.8;
    for (let j = 1; j < rows.length; j++) {
      const a = rows[j - 1], b = rows[j];
      const vx = b.x - a.x, vz = b.z - a.z;
      const squared = vx * vx + vz * vz;
      if (!squared) continue;
      const col = (x) => Math.floor((x - minX) / dx);
      const row = (z) => Math.floor((z - minZ) / dz);
      for (let iz = Math.max(0, row(Math.min(a.z, b.z) - reach));
        iz <= Math.min(size - 1, row(Math.max(a.z, b.z) + reach)); iz++) {
        const z = minZ + (iz + 0.5) * dz;
        for (let ix = Math.max(0, col(Math.min(a.x, b.x) - reach));
          ix <= Math.min(size - 1, col(Math.max(a.x, b.x) + reach)); ix++) {
          const x = minX + (ix + 0.5) * dx;
          const u = x - a.x, v = z - a.z;
          const t = Math.min(1, Math.max(0, (u * vx + v * vz) / squared));
          const lateral = Math.hypot(u - t * vx, v - t * vz);
          if (lateral > reach) continue;
          const edge = 0.55 * noise(x * 0.48 + order, z * 0.51) + 0.28 * noise(x * 1.3, z * 1.2 + 8);
          const band = smoothstep(half * 0.58, half + 0.15, lateral + edge * 0.35) *
            (1 - smoothstep(half + 0.7, reach + edge * 0.4, lateral));
          const index = iz * size + ix;
          if (band > cover[index]) cover[index] = band;
        }
      }
    }
  }
  return cover;
}

export function generateSurfaceMaps(preset, terrain, heights, compoundFinish = null, network = null) {
  const { resolution: size, palette } = readSettings(preset.materials);
  const { minX, minZ } = terrain.bounds;
  const dx = preset.terrain.width / size, dz = preset.terrain.depth / size;
  const grid = resampleHeightfield(heights, preset.terrain.resolution, size);
  const texture = Object.fromEntries(Object.entries(SURFACE_MAPS)
    .map(([key, { channels }]) => [key, Buffer.alloc(size ** 2 * channels)]));
  const textureRelief = new Float32Array(size ** 2);
  const noise = createNoise2D(randomFromSeed((preset.seed ^ 0xa53c6e19) >>> 0));
  const paint = compoundFinish ? [...compoundFinish.surfaceRoads, ...compoundFinish.junctionPaint] : [];
  const soilRoads = paint.length ? rasterSoilRoads(paint, size, minX, minZ, dx, dz, noise) : null;
  const shoulders = network ? drivenShoulders(network, size, minX, minZ, dx, dz, noise) : null;
  const graniteDark = color('#4e4b48'), graniteLight = color('#7a746c');
  const angle = preset.terrain.duneDirection * Math.PI / 180;
  const nx = Math.cos(angle), nz = Math.sin(angle);
  const angleRock = preset.terrain.rockGrainDirection * Math.PI / 180;
  const rx = Math.cos(angleRock), rz = Math.sin(angleRock);
  const at = (data, x, z) => data[Math.max(0, Math.min(size - 1, z)) * size + Math.max(0, Math.min(size - 1, x))];
  const slopeStepX = Math.max(1, Math.round(1 / dx)), slopeStepZ = Math.max(1, Math.round(1 / dz));
  const { albedo, normal, roughness, ao } = texture;
  const weights = [0, 0, 0, 0];
  const tones = [0, 0, 0, 0];
  const weathered = preset.materials.weatheredGround;
  const coolStone = color('#827971'), ochreStone = color('#a18c6f');
  const lightStone = color('#c2b9a5'), darkSoil = color('#75604c');
  const packedSoil = color('#907b63'), paradeSoil = color('#c1af94');
  const roadDark = color('#80694e'), roadLight = color('#b39b78');
  const hardstandDark = color('#93887a'), hardstandLight = color('#b4a896');
  const roadAppearance = compoundFinish?.roadAppearance;
  const campRoadDark = roadAppearance ? color(roadAppearance.dark) : roadDark;
  const campRoadLight = roadAppearance ? color(roadAppearance.light) : roadLight;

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
      tones[0] = clamp(0.58 + 0.26 * broad + 0.14 * mottling + 0.1 * ripple + 0.08 * grit);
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
      let micro = detail * (0.50 * grit + 0.28 * mottling + 0.39 * veins * rock + 0.32 * ripple * sand);
      if (weathered) {
        const chip = noise(x * 1.53 + 83, z * 1.69);
        const pebble = noise(x * 0.92 - 29, z * 1.21) + 0.16 * chip;
        const field = noise(x / 8.6 + 91, z / 7.4) + 0.34 * mottling;
        const gravelBed = clamp((field + 0.37 * rock + 0.47 * silt + 0.13 * dirt + 0.19) * 1.08);
        const runoff = clamp((veins * 0.52 + mottling * 0.32 + 0.06) * (0.14 + silt + 0.37 * rock));
        const slabs = clamp((grit + 0.45 * veins + 0.27 * field - 0.27) * 1.15) * gravelBed;
        const stones = clamp((pebble + 0.24 * gravelBed - 0.40) * 1.92) * (0.20 + 0.80 * gravelBed);
        const fines = clamp((chip + 0.21 * gravelBed - 0.36) * 1.05) * (0.10 + 0.51 * gravelBed);
        const exposed = Math.min(0.90, 0.30 * gravelBed + 0.39 * slabs + 0.40 * stones);
        const blend = clamp(0.48 + 0.44 * broad + 0.22 * veins);
        r = lerp(lerp(lerp(r, darkSoil[0], runoff), lerp(coolStone[0], ochreStone[0], blend), exposed), lightStone[0], 0.50 * stones + 0.29 * fines);
        g = lerp(lerp(lerp(g, darkSoil[1], runoff), lerp(coolStone[1], ochreStone[1], blend), exposed), lightStone[1], 0.50 * stones + 0.29 * fines);
        b = lerp(lerp(lerp(b, darkSoil[2], runoff), lerp(coolStone[2], ochreStone[2], blend), exposed), lightStone[2], 0.50 * stones + 0.29 * fines);
        micro = micro * (1 - 0.34 * gravelBed) + 0.067 * slabs + 0.077 * stones + 0.041 * fines - 0.044 * runoff;
        rough += 0.048 * gravelBed + 0.026 * fines - 0.084 * stones - 0.067 * slabs;
        const west = clamp((-x - 8) / 70);
        const north = clamp((z - 140) / 50);
        const granite = rock * west * (1 - north);
        if (granite > 0.02) {
          const tone = clamp(0.42 + 0.28 * veins + 0.16 * grit);
          r = lerp(r, lerp(graniteDark[0], graniteLight[0], tone), granite * 0.82);
          g = lerp(g, lerp(graniteDark[1], graniteLight[1], tone), granite * 0.82);
          b = lerp(b, lerp(graniteDark[2], graniteLight[2], tone), granite * 0.82);
        }
      } else if (preset.materials.dirt.stones && dirt > 0) {
        const embedded = clamp((noise(x * 2.4, z * 2.4 + 135) - 0.54) * 2.1) * dirt *
          (0.36 + 0.64 * clamp(0.5 + mottling));
        r = lerp(r, 0.42, embedded); g = lerp(g, 0.36, embedded); b = lerp(b, 0.29, embedded);
        micro += 0.012 * embedded;
      }
      if (compoundFinish && Math.max(Math.abs(x - (preset.base.centerX ?? 0)), Math.abs(z - (preset.base.centerZ ?? 0))) < preset.base.size / 2) {
        const parade = compoundFinish.paradeAt(x, z);
        const compact = compoundFinish.compactedAt(x, z, 0.25 * broad + 0.55 * mottling + 0.20 * grit) * (1 - parade);
        const shade = 1 + 0.09 * mottling + 0.11 * grit;
        const pressed = compact * (0.64 + 0.09 * mottling);
        const swept = parade * (0.50 + 0.06 * mottling);
        r = lerp(lerp(r, packedSoil[0] * shade, pressed), paradeSoil[0] * shade, swept);
        g = lerp(lerp(g, packedSoil[1] * shade, pressed), paradeSoil[1] * shade, swept);
        b = lerp(lerp(b, packedSoil[2] * shade, pressed), paradeSoil[2] * shade, swept);
        micro *= 1 - 0.35 * compact - 0.52 * parade;
        rough = lerp(lerp(rough, 0.88, compact * 0.54), 0.9, swept);
      }
      if (compoundFinish) {
        const drift = compoundFinish.sandAt(x, z, 0.58 * broad + 0.32 * mottling + 0.10 * grit) *
          (0.36 + 0.28 * clamp(0.5 + 0.65 * mottling));
        if (drift > 0) {
          r = lerp(r, lerp(palette[0].dark[0], palette[0].light[0], tones[0]), drift);
          g = lerp(g, lerp(palette[0].dark[1], palette[0].light[1], tones[0]), drift);
          b = lerp(b, lerp(palette[0].dark[2], palette[0].light[2], tones[0]), drift);
          micro += drift * 0.016 * ripple;
        }
        const pad = compoundFinish.hardstandAt(x, z, 0.62 * mottling + 0.38 * grit);
        if (pad > 0) {
          const tone = clamp(0.55 + 0.21 * mottling + 0.25 * grit);
          const blend = pad * 0.89;
          r = lerp(r, lerp(hardstandDark[0], hardstandLight[0], tone), blend);
          g = lerp(g, lerp(hardstandDark[1], hardstandLight[1], tone), blend);
          b = lerp(b, lerp(hardstandDark[2], hardstandLight[2], tone), blend);
          rough = lerp(rough, 0.89, blend);
          micro = lerp(micro, 0.018 * grit + 0.008 * mottling, blend);
        }
      }
      const shoulder = shoulders?.[i] ?? 0;
      if (shoulder > 0) {
        const tone = clamp(0.5 + 0.22 * mottling + 0.2 * grit);
        const gravel = [
          lerp(0.34, 0.52, tone), lerp(0.28, 0.42, tone), lerp(0.2, 0.3, tone),
        ];
        const sandTone = [
          lerp(palette[0].dark[0], palette[0].light[0], tones[0]),
          lerp(palette[0].dark[1], palette[0].light[1], tones[0]),
          lerp(palette[0].dark[2], palette[0].light[2], tones[0]),
        ];
        const blend = shoulder * 0.72;
        r = lerp(r, lerp(gravel[0], sandTone[0], 0.45 + 0.25 * Math.max(0, broad)), blend);
        g = lerp(g, lerp(gravel[1], sandTone[1], 0.45 + 0.25 * Math.max(0, broad)), blend);
        b = lerp(b, lerp(gravel[2], sandTone[2], 0.45 + 0.25 * Math.max(0, broad)), blend);
        rough = lerp(rough, 0.93, blend);
        micro = lerp(micro, 0.02 * grit + 0.03 * Math.max(0, mottling), blend * 0.6);
      }
      const tracked = soilRoads?.coverage[i] ?? 0;
      if (tracked > 0) {
        const tyre = soilRoads.tyres[i];
        const tone = clamp(0.57 + 0.18 * mottling + 0.24 * grit - 0.12 * tyre);
        const internal = soilRoads.internal[i];
        const lo = internal ? campRoadDark : roadDark;
        const hi = internal ? campRoadLight : roadLight;
        const opacity = internal ? (roadAppearance?.opacity ?? 0.71) : 0.71;
        const blend = tracked * clamp(opacity + 0.13 * tyre);
        r = lerp(r, lerp(lo[0], hi[0], tone), blend);
        g = lerp(g, lerp(lo[1], hi[1], tone), blend);
        b = lerp(b, lerp(lo[2], hi[2], tone), blend);
        rough = lerp(rough, 0.95 - 0.07 * tyre, blend);
        micro = lerp(micro, 0.012 * grit + 0.008 * mottling - 0.004 * tyre, blend);
      }
      const offset = i * 3;
      albedo[offset] = unitByte(toSrgb(r));
      albedo[offset + 1] = unitByte(toSrgb(g));
      albedo[offset + 2] = unitByte(toSrgb(b));
      roughness[i] = unitByte(rough + 0.028 * grit + 0.024 * mottling);
      textureRelief[i] = micro;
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
