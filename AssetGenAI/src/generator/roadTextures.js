import { PNG } from 'pngjs';

export const ROAD_TEXTURE_SIZE = 2048;

export const ROAD_MATERIALS = [
  { id: 'asphalt', repeatMetres: 4, repeatAcrossMetres: 4, seed: 0x51a5c001 },
  { id: 'gravel', repeatMetres: 2, repeatAcrossMetres: 2, seed: 0x51a5c002 },
  { id: 'earth', repeatMetres: 3, repeatAcrossMetres: 3, seed: 0x51a5c003 },
  { id: 'sand', repeatMetres: 3, repeatAcrossMetres: 3, seed: 0x51a5c004 },
  { id: 'track', repeatMetres: 4, repeatAcrossMetres: 3.4, seed: 0x51a5c005 },
];

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

function hash(x, y, seed) {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function valueNoise(x, y, periodX, periodY, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const tx = fade(x - x0), ty = fade(y - y0);
  const wrap = (value, period) => ((value % period) + period) % period;
  const ix0 = wrap(x0, periodX), iy0 = wrap(y0, periodY);
  const ix1 = wrap(x0 + 1, periodX), iy1 = wrap(y0 + 1, periodY);
  const a = hash(ix0, iy0, seed), b = hash(ix1, iy0, seed);
  const c = hash(ix0, iy1, seed), d = hash(ix1, iy1, seed);
  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}

function fbm(x, y, periodX, periodY, seed, octaves = 4) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq, periodX * freq, periodY * freq, seed + i * 19);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function worley(x, y, cellsX, cellsY, seed) {
  const cellX = Math.floor(x), cellY = Math.floor(y);
  let nearest = 8, second = 8, id = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = cellX + ox, cy = cellY + oy;
      const wx = ((cx % cellsX) + cellsX) % cellsX;
      const wy = ((cy % cellsY) + cellsY) % cellsY;
      const px = cx + hash(wx, wy, seed);
      const py = cy + hash(wx, wy, seed ^ 0x9e3779b9);
      const dx = px - x, dy = py - y;
      const d = dx * dx + dy * dy;
      if (d < nearest) {
        second = nearest;
        nearest = d;
        id = hash(wx, wy, seed ^ 0x85ebca6b);
      } else if (d < second) second = d;
    }
  }
  return { nearest: Math.sqrt(nearest), second: Math.sqrt(second), id };
}

function pngFrom(width, height, fill) {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) fill(png.data, (y * width + x) * 4, x, y);
  }
  return PNG.sync.write(png);
}

function encodeMaps(size, height, albedoAt, roughnessAt, normalStrength) {
  for (let i = 0; i < height.length; i++) height[i] = clamp(height[i]);
  const albedo = pngFrom(size, size, (data, i, x, y) => {
    const [r, g, b] = albedoAt(x, y, height[y * size + x]);
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  });
  const roughness = pngFrom(size, size, (data, i, x, y) => {
    const value = Math.round(clamp(roughnessAt(x, y, height[y * size + x])) * 255);
    data[i] = value; data[i + 1] = value; data[i + 2] = value; data[i + 3] = 255;
  });
  const heightMap = pngFrom(size, size, (data, i, x, y) => {
    const value = Math.round(clamp(height[y * size + x]) * 255);
    data[i] = value; data[i + 1] = value; data[i + 2] = value; data[i + 3] = 255;
  });
  const normal = pngFrom(size, size, (data, i, x, y) => {
    const left = height[y * size + ((x - 1 + size) % size)];
    const right = height[y * size + ((x + 1) % size)];
    const down = height[((y - 1 + size) % size) * size + x];
    const up = height[((y + 1) % size) * size + x];
    let nx = (left - right) * normalStrength;
    let ny = (down - up) * normalStrength;
    let nz = 1;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length; ny /= length; nz /= length;
    data[i] = Math.round((nx * 0.5 + 0.5) * 255);
    data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    data[i + 3] = 255;
  });
  return { albedo, normal, roughness, height: heightMap };
}

function wrap(value, size) {
  return ((value % size) + size) % size;
}

function stampChip(height, tone, size, cx, cy, radius, angle, toneValue, lift, seed) {
  const reach = Math.ceil(radius * 1.35);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      const lx = x * cos + y * sin;
      const ly = -x * sin + y * cos;
      const ang = Math.atan2(ly, lx);
      const wobble = 0.72 + 0.38 * hash(Math.round(cx + Math.cos(ang) * 8), Math.round(cy + Math.sin(ang) * 8), seed);
      const rx = radius * wobble;
      const ry = radius * (0.62 + 0.28 * hash(Math.round(cx), Math.round(cy), seed ^ 17));
      const d = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry);
      if (d >= 1) continue;
      const px = wrap(Math.round(cx + x), size);
      const py = wrap(Math.round(cy + y), size);
      if (d > 0.62 && hash(px, py, seed ^ 5) < (d - 0.62) * 1.8) continue;
      const i = py * size + px;
      const dome = 1 - d;
      if (tone[i] > toneValue && dome < 0.45) continue;
      height[i] = Math.max(height[i], 0.34 + lift * (0.25 + 0.75 * dome));
      tone[i] = Math.max(tone[i], toneValue * (0.78 + 0.22 * dome));
    }
  }
}

function stampDisk(field, size, cx, cy, radius, amount, mode = 'max') {
  const reach = Math.ceil(radius);
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      const d = Math.hypot(x, y) / radius;
      if (d >= 1) continue;
      const px = wrap(Math.round(cx + x), size);
      const py = wrap(Math.round(cy + y), size);
      const i = py * size + px;
      const value = amount * (1 - d * d);
      field[i] = mode === 'add' ? field[i] + value : Math.max(field[i], value);
    }
  }
}

function drawCracks(crack, height, size, seed, count) {
  for (let n = 0; n < count; n++) {
    let x = hash(n, 3, seed) * size;
    let y = hash(n, 9, seed) * size;
    let angle = hash(n, 15, seed) * Math.PI * 2;
    const steps = 28 + Math.floor(hash(n, 21, seed) * 46);
    for (let step = 0; step < steps; step++) {
      angle += (hash(n, step + 30, seed) - 0.5) * 0.55;
      x += Math.cos(angle);
      y += Math.sin(angle);
      const px = wrap(Math.round(x), size);
      const py = wrap(Math.round(y), size);
      const i = py * size + px;
      crack[i] = Math.max(crack[i], 0.85);
      height[i] = clamp(height[i] - 0.08);
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = wrap(py + oy, size) * size + wrap(px + ox, size);
        crack[ni] = Math.max(crack[ni], 0.4);
      }
    }
  }
}

function asphaltMaps(size, seed) {
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  const crack = new Float32Array(size * size);
  const fade = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const grain = hash(x, y, seed ^ 29);
      const sun = fbm(u * 2.2, v * 2.2, 3, 3, seed ^ 71, 3);
      const i = y * size + x;
      fade[i] = sun;
      height[i] = 0.3 + grain * 0.02;
    }
  }
  const passes = [
    [4200, 6.2, 10.5, 0.3, 0.82, 0.18],
    [22000, 3.6, 6.4, 0.24, 0.88, 0.13],
    [64000, 2.0, 3.8, 0.18, 0.82, 0.09],
    [90000, 1.15, 2.2, 0.14, 0.72, 0.05],
  ];
  let chipIndex = 0;
  for (const [count, minR, maxR, minTone, maxTone, lift] of passes) {
    for (let n = 0; n < count; n++, chipIndex++) {
      const radius = minR + hash(chipIndex, 3, seed) * (maxR - minR);
      const toneValue = minTone + hash(chipIndex, 5, seed) * (maxTone - minTone);
      stampChip(
        height, tone, size,
        hash(chipIndex, 1, seed) * size,
        hash(chipIndex, 2, seed) * size,
        radius,
        hash(chipIndex, 6, seed) * Math.PI,
        toneValue,
        lift,
        seed ^ chipIndex,
      );
    }
  }
  const dust = new Float32Array(size * size);
  const pit = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const cell = worley(u * 26 + fbm(u * 4, v * 4, 4, 4, seed ^ 55, 2), v * 26, 26, 26, seed ^ 57);
      const region = smooth(0.42, 0.68, fbm(u * 3.2, v * 3.2, 4, 4, seed ^ 61, 3));
      const edge = 1 - smooth(0.012, 0.055, cell.second - cell.nearest);
      const i = y * size + x;
      crack[i] = Math.max(crack[i], edge * region * 0.9);
      if (crack[i] > 0.2) height[i] = clamp(height[i] - crack[i] * 0.07);
      dust[i] = clamp((1 - height[i]) * 0.35 + fbm(u * 9, v * 9, 9, 9, seed ^ 67, 3) * 0.45 + crack[i] * 0.25);
    }
  }
  drawCracks(crack, height, size, seed ^ 41, 11);
  for (let n = 0; n < 18; n++) {
    const cx = hash(n, 1, seed ^ 73) * size;
    const cy = hash(n, 2, seed ^ 73) * size;
    const radius = 18 + hash(n, 3, seed ^ 73) * 34;
    stampDisk(pit, size, cx, cy, radius, 0.55 + hash(n, 4, seed ^ 73) * 0.4);
    const reach = Math.ceil(radius);
    for (let y = -reach; y <= reach; y++) {
      for (let x = -reach; x <= reach; x++) {
        if (Math.hypot(x, y) > radius * 0.78) continue;
        const i = wrap(Math.round(cy + y), size) * size + wrap(Math.round(cx + x), size);
        height[i] = clamp(height[i] - 0.1);
        dust[i] = Math.max(dust[i], 0.45);
      }
    }
  }
  return encodeMaps(size, height, (x, y) => {
    const i = y * size + x;
    const grain = hash(x, y, seed ^ 91);
    const stone = tone[i];
    let r = 22 + grain * 8, g = 20 + grain * 7, b = 17 + grain * 6;
    if (stone > 0.04) {
      const face = 42 + stone * 96 + grain * 8;
      r = face; g = face - 2; b = face - 5;
      if (stone > 0.78) {
        r = mix(r, 154, 0.28); g = mix(g, 148, 0.28); b = mix(b, 132, 0.24);
      } else if (stone < 0.28) {
        r = mix(r, 32, 0.35); g = mix(g, 30, 0.35); b = mix(b, 26, 0.35);
      }
    }
    const sun = smooth(0.4, 0.82, fade[i]);
    r = mix(r, r * 1.16 + 10, sun * 0.45);
    g = mix(g, g * 1.1 + 7, sun * 0.4);
    b = mix(b, b * 1.02 + 3, sun * 0.32);
    const settled = dust[i] * (stone > 0.2 ? 0.38 : 0.72);
    r = mix(r, 132 + grain * 16, settled);
    g = mix(g, 110 + grain * 12, settled);
    b = mix(b, 78 + grain * 8, settled);
    if (pit[i] > 0.12) {
      r = mix(r, 70 + grain * 16, pit[i] * 0.7);
      g = mix(g, 58 + grain * 12, pit[i] * 0.7);
      b = mix(b, 42 + grain * 8, pit[i] * 0.65);
    }
    const dark = crack[i] * 0.72;
    const shade = 0.9 + height[i] * 0.14;
    return [r * (1 - dark) * shade, g * (1 - dark) * shade, b * (1 - dark * 0.92) * shade].map((v) => Math.round(clamp(v, 0, 255)));
  }, (x, y) => {
    const i = y * size + x;
    return clamp(0.93 - tone[i] * 0.07 + crack[i] * 0.04 + dust[i] * 0.03 + pit[i] * 0.02);
  }, 9.2);
}

function gravelMaps(size, seed) {
  const height = new Float32Array(size * size);
  const stoneId = new Float32Array(size * size);
  const cover = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const stone = worley(u * 78, v * 78, 78, 78, seed);
      const grit = worley(u * 160, v * 160, 160, 160, seed ^ 17);
      const dome = smooth(0.34, 0.02, stone.nearest);
      const pebble = smooth(0.28, 0.03, grit.nearest) * 0.45;
      const dust = fbm(u * 36, v * 36, 36, 36, seed ^ 29, 3);
      const i = y * size + x;
      stoneId[i] = stone.id * 0.7 + grit.id * 0.3;
      cover[i] = Math.max(dome, pebble);
      height[i] = clamp(0.34 + dome * 0.42 + pebble * 0.16 + dust * 0.04);
    }
  }
  for (let n = 0; n < 2800; n++) {
    const cx = hash(n, 1, seed) * size;
    const cy = hash(n, 2, seed) * size;
    const radius = 7 + hash(n, 3, seed) * 11;
    stampDisk(cover, size, cx, cy, radius, 0.7 + hash(n, 4, seed) * 0.3);
    stampDisk(height, size, cx, cy, radius, 0.18 + hash(n, 5, seed) * 0.12, 'add');
    const id = hash(n, 6, seed);
    const reach = Math.ceil(radius);
    for (let y = -reach; y <= reach; y++) {
      for (let x = -reach; x <= reach; x++) {
        if (Math.hypot(x, y) > radius) continue;
        const i = wrap(Math.round(cy + y), size) * size + wrap(Math.round(cx + x), size);
        stoneId[i] = id;
      }
    }
  }
  return encodeMaps(size, height, (x, y) => {
    const i = y * size + x;
    const id = stoneId[i];
    const beige = [176, 156, 126], grey = [138, 134, 126], warm = [162, 138, 108], pale = [188, 174, 148];
    const base = id < 0.25 ? grey : id < 0.5 ? beige : id < 0.75 ? warm : pale;
    const gap = [128, 110, 86];
    const dust = [156, 132, 98];
    const t = cover[i];
    const shade = 0.8 + height[i] * 0.24;
    const worn = base.map((channel, k) => mix(gap[k], channel, 0.25 + t * 0.75));
    return worn.map((channel, k) => Math.round(clamp(mix(channel, dust[k], 0.18 + (1 - t) * 0.16) * shade, 0, 255)));
  }, (x, y) => clamp(0.96 - cover[y * size + x] * 0.04), 8.4);
}

function earthMaps(size, seed) {
  const height = new Float32Array(size * size);
  const stone = new Float32Array(size * size);
  const gritField = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = hash(x, y, seed ^ 4);
      const speck = hash(x, y, seed ^ 14);
      const clod = fbm(x / size * 36, y / size * 36, 36, 36, seed ^ 13, 3);
      const chip = worley(x / size * 210, y / size * 210, 210, 210, seed ^ 21);
      const pebble = smooth(0.16, 0.03, chip.nearest) * (chip.id > 0.45 ? 1 : 0.35);
      const i = y * size + x;
      gritField[i] = grain;
      stone[i] = Math.max(pebble, speck > 0.9 ? 0.55 : 0);
      height[i] = clamp(0.4 + grain * 0.08 + clod * 0.05 + pebble * 0.12);
    }
  }
  return encodeMaps(size, height, (x, y) => {
    const i = y * size + x;
    const grit = gritField[i];
    const speck = hash(x, y, seed ^ 51);
    let r = 124 + grit * 34 + speck * 10, g = 90 + grit * 26 + speck * 8, b = 56 + grit * 16 + speck * 5;
    if (stone[i] > 0.2) {
      const rock = 96 + grit * 40;
      r = mix(r, rock + 8, stone[i] * 0.75); g = mix(g, rock, stone[i] * 0.75); b = mix(b, rock - 10, stone[i] * 0.7);
    }
    const shade = 0.82 + height[i] * 0.26;
    return [r * shade, g * shade, b * shade].map((v) => Math.round(clamp(v, 0, 255)));
  }, (x, y) => clamp(0.96 - stone[y * size + x] * 0.05), 7.5);
}

function sandMaps(size, seed) {
  const height = new Float32Array(size * size);
  const stone = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wind = Math.sin((y / size) * Math.PI * 28 + fbm(x / size * 5, y / size * 5, 5, 5, seed, 3) * 5);
      const grain = fbm(x / size * 72, y / size * 72, 72, 72, seed ^ 7, 4);
      const grit = worley(x / size * 70, y / size * 70, 70, 70, seed ^ 19);
      const pebble = grit.id > 0.8 ? smooth(0.2, 0.03, grit.nearest) : 0;
      const i = y * size + x;
      stone[i] = pebble;
      height[i] = clamp(0.5 + wind * 0.03 + grain * 0.045 + pebble * 0.12);
    }
  }
  for (let n = 0; n < 700; n++) {
    const cx = hash(n, 4, seed ^ 5) * size, cy = hash(n, 5, seed ^ 5) * size;
    const radius = 3.2 + hash(n, 6, seed) * 3.2;
    stampDisk(stone, size, cx, cy, radius, 0.75);
    stampDisk(height, size, cx, cy, radius, 0.07, 'add');
  }
  return encodeMaps(size, height, (x, y) => {
    const i = y * size + x;
    const drift = fbm(x / size * 8, y / size * 8, 8, 8, seed ^ 43, 3);
    const grain = hash(x, y, seed ^ 61);
    let r = 184 + drift * 22 + grain * 12, g = 150 + drift * 18 + grain * 9, b = 98 + drift * 12 + grain * 6;
    if (stone[i] > 0.1) {
      r = mix(r, 136, stone[i]); g = mix(g, 124, stone[i]); b = mix(b, 104, stone[i]);
    }
    const shade = 0.84 + height[i] * 0.22;
    return [r * shade, g * shade, b * shade].map((v) => Math.round(clamp(v, 0, 255)));
  }, () => 0.96, 4.2);
}

function trackMaps(size, seed) {
  const height = new Float32Array(size * size);
  const rut = new Float32Array(size * size);
  const tread = new Float32Array(size * size);
  const lip = new Float32Array(size * size);
  const stone = new Float32Array(size * size);
  const gritField = new Float32Array(size * size);
  const acrossMetres = 3.4;
  const alongMetres = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const across = x / size;
      const along = y / size;
      const wander = (fbm(along * 4, 1.3, 4, 2, seed, 3) - 0.5) * 0.02;
      const left = (across - (0.31 + wander)) * acrossMetres;
      const right = (across - (0.69 - wander)) * acrossMetres;
      const useLeft = Math.abs(left) <= Math.abs(right);
      const signed = useLeft ? left : right;
      const wheelDistance = Math.abs(signed);
      const wear = smooth(0.22, 0.58, fbm(along * 5, 1.7, 5, 2, seed ^ 41, 3));
      const wheel = (1 - smooth(0.055, 0.13, wheelDistance)) * (0.18 + 0.82 * wear);
      const shoulder = smooth(0.08, 0.125, wheelDistance) * (1 - smooth(0.13, 0.21, wheelDistance)) * (0.4 + 0.6 * wear);
      const metres = along * alongMetres + (useLeft ? 0 : 0.07) + signed * 0.15;
      const pitch = 0.042 + 0.018 * fbm(along * 7, useLeft ? 1.2 : 3.4, 7, 4, seed ^ 8, 3);
      const phase = metres / pitch + signed * 1.8 + fbm(across * 10, along * 13, 10, 13, seed ^ 12, 2) * 0.22;
      const block = Math.floor(phase);
      const local = phase - block;
      const broken = hash(block, useLeft ? 3 : 9, seed ^ 18);
      const bite = broken > 0.18 ? smooth(0.16, 0.34, local) * (1 - smooth(0.5, 0.7, local)) : 0;
      const lug = wheel * bite * (0.55 + 0.45 * hash(block, Math.floor((signed + 0.2) * 11), seed ^ 27))
        * (0.65 + 0.35 * fbm(across * 26, along * 20, 26, 20, seed ^ 31, 2));
      const grain = hash(x, y, seed ^ 6);
      const speck = hash(x, y, seed ^ 14);
      const clod = fbm(across * 32, along * 28, 32, 28, seed ^ 19, 3);
      const chip = worley(across * 200, along * 220, 200, 220, seed ^ 27);
      const pebble = Math.max(smooth(0.15, 0.03, chip.nearest) * (chip.id > 0.42 ? 0.85 : 0.25), speck > 0.88 ? 0.55 : 0);
      const drift = smooth(0.52, 0.78, fbm(across * 3.2, along * 2.4, 4, 3, seed ^ 53, 3));
      const dry = 1 - smooth(0.02, 0.08, Math.abs(fbm(across * 14, along * 11, 14, 11, seed ^ 59, 3) - 0.5));
      const i = y * size + x;
      rut[i] = wheel;
      tread[i] = lug * wear;
      lip[i] = shoulder;
      gritField[i] = grain;
      stone[i] = Math.max(pebble, drift * 0.15);
      height[i] = clamp(
        0.48
        + grain * 0.07
        + clod * 0.05
        + pebble * 0.08
        - wheel * 0.15
        + lug * wear * 0.13
        + shoulder * 0.11
        + drift * 0.04
        - dry * 0.03,
      );
    }
  }
  return encodeMaps(size, height, (x, y) => {
    const i = y * size + x;
    const grain = gritField[i];
    const speck = hash(x, y, seed ^ 47);
    let r = 112 + grain * 46 + speck * 18, g = 80 + grain * 34 + speck * 13, b = 48 + grain * 20 + speck * 8;
    if (stone[i] > 0.18) {
      const rock = 100 + grain * 36;
      r = mix(r, rock + 6, stone[i] * 0.7); g = mix(g, rock, stone[i] * 0.7); b = mix(b, rock - 12, stone[i] * 0.65);
    }
    r = mix(r, r + 16, lip[i] * 0.45); g = mix(g, g + 10, lip[i] * 0.4); b = mix(b, b + 4, lip[i] * 0.3);
    const compress = rut[i] * (0.16 + (1 - tread[i]) * 0.12);
    r *= 1 - compress; g *= 1 - compress; b *= 1 - compress * 0.93;
    r *= 1 + tread[i] * 0.07; g *= 1 + tread[i] * 0.05; b *= 1 + tread[i] * 0.03;
    const drift = smooth(0.52, 0.78, fbm(x / size * 3.2, y / size * 2.4, 4, 3, seed ^ 53, 3));
    r = mix(r, 172 + speck * 12, drift * 0.52); g = mix(g, 140 + speck * 9, drift * 0.52); b = mix(b, 90 + speck * 6, drift * 0.46);
    const dry = 1 - smooth(0.02, 0.08, Math.abs(fbm(x / size * 14, y / size * 11, 14, 11, seed ^ 59, 3) - 0.5));
    r *= 1 - dry * 0.045; g *= 1 - dry * 0.04; b *= 1 - dry * 0.03;
    const shade = 0.8 + height[i] * 0.3;
    return [r * shade, g * shade, b * shade].map((v) => Math.round(clamp(v, 0, 255)));
  }, (x, y) => {
    const i = y * size + x;
    return clamp(0.96 - rut[i] * 0.05 - tread[i] * 0.03 - stone[i] * 0.02);
  }, 11);
}

const BUILDERS = { asphalt: asphaltMaps, gravel: gravelMaps, earth: earthMaps, sand: sandMaps, track: trackMaps };

export function generateRoadMaterial(id, size = ROAD_TEXTURE_SIZE) {
  const spec = ROAD_MATERIALS.find((material) => material.id === id);
  if (!spec) throw new Error(`Unknown road material: ${id}.`);
  return { ...spec, maps: BUILDERS[id](size, spec.seed) };
}

export function roadMaterialScaleNote() {
  return [
    '# Fort Sable road material scale',
    '',
    'Each map is 2048 x 2048 and tiles at the repeat below. Albedo is unlit sRGB. Normal, roughness, and height are linear.',
    '',
    '| Material | Along repeat | Across repeat |',
    '| --- | --- | --- |',
    ...ROAD_MATERIALS.map((material) =>
      `| ${material.id} | ${material.repeatMetres} m | ${material.repeatAcrossMetres} m |`),
    '',
    'The vehicle-worn track maps one full 3.4 m desert-track width across the texture. The other materials tile equally in both directions.',
    '',
  ].join('\n');
}
