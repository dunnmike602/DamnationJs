// Shared by the Node generator and the browser. Samples are Float32 little-endian.
export const PREVIEW_FORMAT = 1;
export const SAMPLE_STRIDE = 5; // Elevation, dirt, rock, sediment, variation.

export const SURFACE_MAPS = {
  albedo: { file: 'textures/terrain_albedo.png', channels: 3, colorSpace: 'srgb' },
  normal: { file: 'textures/terrain_normal.png', channels: 3, colorSpace: 'linear' },
  roughness: { file: 'textures/terrain_roughness.png', channels: 1, colorSpace: 'linear' },
  ao: { file: 'textures/terrain_ao.png', channels: 1, colorSpace: 'linear' },
  sand: { file: 'masks/sand_mask.png', channels: 1, colorSpace: 'linear' },
  rock: { file: 'masks/rock_mask.png', channels: 1, colorSpace: 'linear' },
  dirt: { file: 'masks/dirt_mask.png', channels: 1, colorSpace: 'linear' },
  gully: { file: 'masks/gully_mask.png', channels: 1, colorSpace: 'linear' },
};

export const MAIN_ROAD_FILES = {
  model: 'roads/main_roads.glb',
  config: 'roads/road_config.json',
  mask: 'masks/road_mask.png',
};

export function samplePreviewHeight({ x, z }, samples, worldX, worldZ) {
  const cell = (axis, coordinate) => {
    let low = 0, high = axis.length - 1;
    while (high - low > 1) {
      const mid = (low + high) >>> 1;
      if (coordinate < axis[mid]) high = mid;
      else low = mid;
    }
    return low;
  };
  const unit = (value) => Math.min(1, Math.max(0, value));
  const i = cell(x, worldX), j = cell(z, worldZ);
  const u = unit((worldX - x[i]) / (x[i + 1] - x[i]));
  const v = unit((worldZ - z[j]) / (z[j + 1] - z[j]));
  const y = (col, row) => samples[(row * x.length + col) * SAMPLE_STRIDE];
  return u + v <= 1
    ? y(i, j) * (1 - u - v) + y(i + 1, j) * u + y(i, j + 1) * v
    : y(i + 1, j + 1) * (u + v - 1) + y(i + 1, j) * (1 - v) + y(i, j + 1) * (1 - u);
}
