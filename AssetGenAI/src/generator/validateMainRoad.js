import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PNG } from 'pngjs';
import { samplePreviewHeight } from '../format.js';
import { ROAD_CLEARANCE } from './mainRoad.js';

export async function validateMainRoad({ road, terrain, resolution, grid, samples, glb, mask, combinedMask = false }) {
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, '');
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
    };
  } finally {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
}
