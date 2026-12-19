import { Box3, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PNG } from 'pngjs';
import { samplePreviewHeight } from '../format.js';
import { ROAD_CLEARANCE } from './mainRoad.js';
import { readGlb } from './glbMaterial.js';
import { ROAD_TEXTURE_SIZE } from './roadWear.js';

function validateWear(glb, road, terrain, geometry) {
  const { document, binary } = readGlb(glb);
  const material = document.materials[0];
  const readImage = (index, colorType) => {
    const texture = document.textures?.[index];
    const image = document.images?.[texture?.source];
    const view = document.bufferViews[image?.bufferView];
    if (image?.mimeType !== 'image/png' || view?.buffer !== 0 || view.byteOffset + view.byteLength > binary.length) {
      throw new Error('The main-road material must contain its own PNG textures.');
    }
    const png = PNG.sync.read(binary.subarray(view.byteOffset, view.byteOffset + view.byteLength), { checkCRC: true });
    if (png.width !== ROAD_TEXTURE_SIZE[0] || png.height !== ROAD_TEXTURE_SIZE[1] || png.colorType !== colorType || png.depth !== 8) {
      throw new Error('Unexpected worn tarmac texture dimensions or format.');
    }
    return png;
  };
  if (material.alphaMode !== 'MASK' || material.alphaCutoff !== 0.5) throw new Error('The wash must cut out the tarmac material.');
  const image = readImage(material.pbrMetallicRoughness.baseColorTexture?.index, 6);
  const normal = readImage(material.normalTexture?.index, 2);
  const { width, height } = image;
  const pixel = (col, row) => (row * width + col) * 4;
  const uv = geometry.getAttribute('uv'), position = geometry.getAttribute('position');
  if (!uv || uv.count !== position.count) throw new Error('The tarmac is missing road-relative UVs.');
  for (let i = 0; i < uv.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    if (Math.abs(uv.getX(i) - (0.5 + road.acrossAt(x, z) / road.spec.width)) > 1e-5 ||
        Math.abs(uv.getY(i) - road.alongAt(x, z) / road.length) > 1e-5) {
      throw new Error('The tarmac UVs do not match the main-road alignment.');
    }
  }
  const stripe = road.spec.material.wornTarmac.centreLine;
  let low = 255, high = 0, relief = 0, luma = 0, count = 0, bareRows = 0;
  let paintRows = 0, paintEligible = 0;
  for (let row = 0; row < height; row++) {
    const along = (row + 0.5) * road.length / height;
    const { x, z } = road.pointAt(along);
    const cut = terrain.crossing?.cut(x, z, terrain.baseDistance(x, z)) ?? 0;
    if (cut < 0.3) {
      if (stripe && along > 1 && along < road.length - 1) {
        const centre = pixel(Math.floor(width / 2), row);
        const verge = pixel(Math.floor(width * 0.59), row);
        paintEligible++;
        if (image.data[centre] > 145 && image.data[centre] - image.data[verge] > 55) paintRows++;
      }
      for (let col = Math.ceil(0.25 * width); col < 0.75 * width; col += 4) {
        const i = pixel(col, row);
        if (image.data[i + 3] < 128) throw new Error('The paved road must remain continuous outside the wash, up to its junction.');
        if (stripe && Math.abs((col + 0.5) / width - 0.5) * road.spec.width < stripe.width) continue;
        const value = (image.data[i] + image.data[i + 1] + image.data[i + 2]) / 3;
        low = Math.min(low, value); high = Math.max(high, value);
        relief = Math.max(relief, Math.abs(normal.data[i] - 128), Math.abs(normal.data[i + 1] - 128));
        luma += value; count++;
      }
    }
    if (terrain.crossing && Math.abs(along - terrain.crossing.spec.station) <= 4) {
      for (let col = 0; col < width; col++) {
        if (image.data[pixel(col, row) + 3] >= 128) throw new Error('The wash must expose terrain across the full width of the road.');
      }
      bareRows++;
    }
  }
  const mean = luma / count;
  if (!count || mean < 26 || mean > 84 || high - low < 30 || relief < 8) {
    throw new Error('The road texture needs dark tarmac with measurable wear and relief.');
  }
  if (terrain.crossing && !bareRows) throw new Error('No wash bed was measured in the road material.');
  const centreLineCoverage = paintRows / paintEligible;
  if (stripe && (!paintEligible || centreLineCoverage < 0.83)) throw new Error('The road needs a visible weathered centre line.');
  return { width, height, meanPavementTone: mean, verifiedBareWashLength: bareRows * road.length / height,
    ...(stripe ? { centreLineCoverage } : {}) };
}

export async function validateMainRoad({ road, terrain, resolution, grid, samples, glb, mask, combinedMask = false }) {
  const loader = new GLTFLoader();
  // Node has no image decoder for GLTFLoader. Validate the real PNGs and UVs
  // independently; the standalone preview also renders the original material.
  if (road.spec.material.wornTarmac) loader.register(() => ({
    name: 'assetgen-node-geometry-validation', loadTexture: () => Promise.resolve(new Texture()),
  }));
  const { scene } = await loader.parseAsync(Uint8Array.from(glb).buffer, '');
  const mesh = scene.getObjectByName('main-road');
  if (!mesh?.geometry || !mesh.geometry.index || !mesh.geometry.getAttribute('color')) {
    throw new Error('Main road GLB has no indexed coloured road surface.');
  }
  try {
    const footprint = new Box3();
    for (const distance of [0, road.length]) {
      for (const side of [-road.half, road.half]) {
        const { x, z } = road.pointAt(distance, side);
        footprint.expandByPoint(new Vector3(x, 0, z));
      }
    }
    const bounds = new Box3().setFromObject(mesh);
    for (const axis of ['x', 'z']) {
      if (Math.abs(bounds.min[axis] - footprint.min[axis]) > 0.0001 ||
          Math.abs(bounds.max[axis] - footprint.max[axis]) > 0.0001) {
        throw new Error('Main road GLB does not match the configured footprint.');
      }
    }
    const pos = mesh.geometry.getAttribute('position');
    let minGap = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const height = terrain.elevationAt(x, z);
      const gap = y - samplePreviewHeight(grid, samples, x, z);
      minGap = Math.min(minGap, gap);
      const onSurface = terrain.crossing
        ? Math.abs(gap - ROAD_CLEARANCE) < 0.001 && Math.abs(y - height - ROAD_CLEARANCE) < 0.06
        : Math.abs(y - height - ROAD_CLEARANCE) < 0.001 && gap >= 0.012;
      if (![x, y, z].every(Number.isFinite) || !onSurface) {
        throw new Error('Main road GLB does not clear both the heightfield and the preview ground.');
      }
    }
    const image = PNG.sync.read(mask, { checkCRC: true });
    if (image.width !== resolution || image.height !== resolution || image.depth !== 8 || image.colorType !== 0) {
      throw new Error('Main road mask has the wrong resolution or format.');
    }
    const sample = (point) => {
      const { minX, maxX, minZ, maxZ } = terrain.bounds;
      const col = Math.floor(resolution * (point.x - minX) / (maxX - minX));
      const row = Math.floor(resolution * (point.z - minZ) / (maxZ - minZ));
      if (col < 0 || col >= resolution || row < 0 || row >= resolution) return 0;
      return image.data[(row * resolution + col) * 4];
    };
    const midpoint = road.length / 2;
    // Narrow roads or low-resolution presets may legitimately occupy a fraction of a pixel.
    const pixel = Math.max(terrain.bounds.maxX - terrain.bounds.minX, terrain.bounds.maxZ - terrain.bounds.minZ) / resolution;
    if (road.half > pixel && (sample(road.pointAt(midpoint)) < 240 ||
        (!combinedMask && sample(road.pointAt(midpoint, road.half + 2 * pixel)) !== 0))) {
      throw new Error('Main road mask does not align with the configured road.');
    }
    let crossing;
    if (terrain.crossing) {
      const { spec, center, cut } = terrain.crossing;
      const at = (distance) => {
        const { x, z } = road.pointAt(distance);
        return samplePreviewHeight(grid, samples, x, z);
      };
      const banks = [spec.station - spec.width / 2, spec.station + spec.width / 2]
        .map((d) => Math.min(road.length, Math.max(0, d)));
      const bed = at(spec.station);
      const drop = Math.min(...banks.map(at)) - bed;
      let maxGrade = 0;
      for (let d = banks[0]; d + 0.25 <= banks[1]; d += 0.25) {
        maxGrade = Math.max(maxGrade, Math.abs(at(d + 0.25) - at(d)) / 0.25);
      }
      const flanks = [-1, 1].map((side) => {
        let depth = 0;
        for (let delta = -12; delta <= 12; delta += 1) {
          const { x, z } = road.pointAt(spec.station + delta, side * spec.length / 5);
          depth = Math.max(depth, cut(x, z, terrain.baseDistance(x, z)));
        }
        return depth;
      });
      if (drop < 1.2 || maxGrade > 0.24 || Math.min(...flanks) < 1.1) {
        throw new Error(`The road crossing must continue on both sides and have a usable dip (drop ${drop.toFixed(2)} m, grade ${maxGrade.toFixed(3)}).`);
      }
      crossing = { center, bed, bankElevations: banks.map(at), drop, maxGrade, flankDepths: flanks };
    }
    return {
      start: road.spec.start, end: road.spec.end,
      width: road.spec.width, length: road.length, minGap, vertices: pos.count,
      crossing,
      ...(road.spec.material.wornTarmac ? { surface: validateWear(glb, road, terrain, mesh.geometry) } : {}),
    };
  } finally {
    mesh.geometry.dispose();
    mesh.material.map?.dispose();
    mesh.material.normalMap?.dispose();
    mesh.material.dispose();
  }
}
