import { samplePreviewHeight } from '../format.js';

function cell(axis, value) {
  let low = 0, high = axis.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (value < axis[mid]) high = mid;
    else low = mid;
  }
  return low;
}

function clip(polygon, signedDistance) {
  const result = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = signedDistance(a), db = signedDistance(b);
    if (da >= 0) result.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      result.push(a.map((value, k) => value + t * (b[k] - value)));
    }
  }
  return result;
}

// Split the overlay at the exported ground triangle edges. The road and ground
// then stay parallel throughout every face, even where a road crosses a sharp ridge.
export function conformSurface(vertices, indices, grid, samples, offset) {
  const positions = [], colors = [], uvs = [], faces = [], seen = new Map();
  const { x, z } = grid;
  const textured = vertices[0]?.length >= 7;
  function index(vertex) {
    const px = vertex[0], pz = vertex[1];
    const key = vertex.map((v) => Math.round(v * 1e6)).join(',');
    let i = seen.get(key);
    if (i === undefined) {
      i = positions.length / 3;
      seen.set(key, i);
      positions.push(px, samplePreviewHeight(grid, samples, px, pz) + offset, pz);
      colors.push(vertex[2], vertex[3], vertex[4]);
      if (textured) uvs.push(vertex[5], vertex[6]);
    }
    return i;
  }
  function emit(polygon) {
    for (let k = 1; k < polygon.length - 1; k++) {
      const [a, b, c] = [polygon[0], polygon[k], polygon[k + 1]];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-10) continue;
      const ids = (area < 0 ? [a, b, c] : [a, c, b]).map(index);
      if (new Set(ids).size === 3) faces.push(...ids);
    }
  }
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = indices.slice(i, i + 3).map((id) => vertices[id]);
    const tx = triangle.map((p) => p[0]), tz = triangle.map((p) => p[1]);
    for (let r = cell(z, Math.min(...tz)); r <= cell(z, Math.max(...tz)); r++) {
      for (let c = cell(x, Math.min(...tx)); c <= cell(x, Math.max(...tx)); c++) {
        let p = clip(triangle, ([px]) => px - x[c]);
        p = clip(p, ([px]) => x[c + 1] - px);
        p = clip(p, ([, pz]) => pz - z[r]);
        p = clip(p, ([, pz]) => z[r + 1] - pz);
        if (p.length < 3) continue;
        const diagonal = ([px, pz]) => 1 - (px - x[c]) / (x[c + 1] - x[c]) - (pz - z[r]) / (z[r + 1] - z[r]);
        emit(clip(p, diagonal));
        emit(clip(p, (v) => -diagonal(v)));
      }
    }
  }
  return { positions, colors, uvs, indices: faces };
}
