import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataUtils } from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'textures', 'Dense Sand');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, crc]);
}

function writePng(path, width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(path, png);
}

function channelCount(format) {
  if (format === 1028) return 1; // RedFormat
  if (format === 1030) return 2; // RGFormat
  if (format === 1023) return 4; // RGBAFormat
  return 3;
}

function sample(data, index, half) {
  return half ? DataUtils.fromHalfFloat(data[index]) : data[index];
}

function toByte(value) {
  return Math.max(0, Math.min(255, Math.round(value * 255)));
}

function convert(sourceName, targetName) {
  const loader = new EXRLoader();
  const parsed = loader.parse(readFileSync(join(root, sourceName)).buffer);
  const { width, height, data } = parsed;
  const channels = channelCount(parsed.format);
  const half = data instanceof Uint16Array;
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    const base = i * channels;
    const r = sample(data, base, half);
    const g = channels > 1 ? sample(data, base + 1, half) : r;
    const b = channels > 2 ? sample(data, base + 2, half) : r;
    rgb[i * 3] = toByte(r);
    rgb[i * 3 + 1] = toByte(g);
    rgb[i * 3 + 2] = toByte(b);
  }
  writePng(join(root, targetName), width, height, rgb);
  console.log(`${sourceName} -> ${targetName} ${width}x${height} channels=${channels} half=${half}`);
}

convert('dense_sand_nor_gl_2k.exr', 'dense_sand_nor_gl_2k.png');
convert('dense_sand_rough_2k.exr', 'dense_sand_rough_2k.png');
