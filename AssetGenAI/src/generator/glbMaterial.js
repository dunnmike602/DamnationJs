// GLTFExporter requires a canvas to encode textures. The generator already
// encodes its PNGs in Node, so append them directly to its standard GLB.
export function readGlb(bytes) {
  const jsonLength = bytes.readUInt32LE(12);
  const binStart = 20 + jsonLength;
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
      bytes.readUInt32LE(8) !== bytes.length || bytes.toString('ascii', 16, 20) !== 'JSON' ||
      bytes.toString('ascii', binStart + 4, binStart + 8) !== 'BIN\0' ||
      bytes.readUInt32LE(binStart) !== bytes.length - binStart - 8) {
    throw new Error('Expected a GLB 2.0 with JSON and binary chunks.');
  }
  return {
    document: JSON.parse(bytes.toString('utf8', 20, binStart)),
    binary: bytes.subarray(binStart + 8),
  };
}

function padded(bytes, fill = 0) {
  return Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4, fill)]);
}

function packGlb(document, binary) {
  const json = padded(Buffer.from(JSON.stringify(document)), 32);
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + json.length + 8 + binary.length, 8);
  header.writeUInt32LE(json.length, 12);
  header.write('JSON', 16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(binary.length);
  bin.write('BIN\0', 4);
  return Buffer.concat([header, json, bin, binary]);
}

export function embedRoadMaterial(glb, albedo, normal) {
  const { document, binary } = readGlb(glb);
  const material = document.materials[0];
  if (document.materials.length !== 1 || document.images) throw new Error('Expected one untextured road material.');
  document.images = [];
  document.textures = [];
  document.samplers = [{ wrapS: 33071, wrapT: 33071, minFilter: 9987, magFilter: 9729 }];
  const chunks = [binary];
  let byteOffset = binary.length;
  for (const [name, png] of [['road_albedo', albedo], ['road_normal', normal]]) {
    const index = document.images.length;
    document.images.push({ name, mimeType: 'image/png', bufferView: document.bufferViews.length });
    document.bufferViews.push({ buffer: 0, byteOffset, byteLength: png.length });
    document.textures.push({ source: index, sampler: 0 });
    const chunk = padded(png);
    chunks.push(chunk);
    byteOffset += chunk.length;
  }
  document.buffers[0].byteLength = byteOffset;
  material.name = 'Weathered charcoal tarmac';
  material.pbrMetallicRoughness.baseColorTexture = { index: 0 };
  material.normalTexture = { index: 1 };
  material.alphaMode = 'MASK';
  material.alphaCutoff = 0.5;
  return packGlb(document, Buffer.concat(chunks));
}

export function roadGeometryBytes(glb) {
  const { document, binary } = readGlb(glb);
  const { attributes, indices } = document.meshes[0].primitives[0];
  return ['POSITION', 'NORMAL', 'indices'].map((key) => {
    const accessor = document.accessors[key === 'indices' ? indices : attributes[key]];
    const { byteOffset = 0, byteLength, byteStride, buffer } = document.bufferViews[accessor.bufferView];
    const components = { SCALAR: 1, VEC3: 3 }[accessor.type];
    const size = components * { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
    const offset = accessor.byteOffset ?? 0;
    const length = size * accessor.count;
    if (!size || buffer !== 0 || (byteStride && byteStride !== size) || offset + length > byteLength) {
      throw new Error('Expected packed road geometry.');
    }
    return binary.subarray(byteOffset + offset, byteOffset + offset + length);
  });
}
