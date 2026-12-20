import { smoothstep } from './roadProfile.js';

// Signed distance: positive inside. The curve at each corner stays inside the
// surveyed rectangle, so the pad or road keeps its original limits.
export function roundedInset(side, end, radius) {
  const u = radius - side, v = radius - end;
  return radius - Math.hypot(Math.max(0, u), Math.max(0, v)) - Math.min(Math.max(u, v), 0);
}

// Bake the soil finish onto the terrain itself. No separate ribbon, hard edge
// or transparency sorting can show through at a junction.
export function rasterSoilRoads(roads, size, minX, minZ, dx, dz, noise) {
  const coverage = new Float32Array(size ** 2);
  const tyres = new Float32Array(size ** 2);
  const internal = new Uint8Array(size ** 2);
  for (const { spec, rows, length, order } of roads) {
    const half = spec.width / 2;
    const corner = Math.min(half * 0.53, length * 0.23, 1.15);
    const soft = Math.min(half * 0.51, 1.05);
    const reach = half + 0.63;
    for (let j = 1; j < rows.length; j++) {
      const a = rows[j - 1], b = rows[j];
      const vx = b.x - a.x, vz = b.z - a.z;
      const squared = vx * vx + vz * vz, metres = Math.sqrt(squared);
      if (!metres) continue;
      const col = (x) => Math.floor((x - minX) / dx);
      const row = (z) => Math.floor((z - minZ) / dz);
      for (let iz = Math.max(0, row(Math.min(a.z, b.z) - reach));
        iz <= Math.min(size - 1, row(Math.max(a.z, b.z) + reach)); iz++) {
        const z = minZ + (iz + 0.5) * dz;
        for (let ix = Math.max(0, col(Math.min(a.x, b.x) - reach));
          ix <= Math.min(size - 1, col(Math.max(a.x, b.x) + reach)); ix++) {
          const x = minX + (ix + 0.5) * dx;
          const u = x - a.x, v = z - a.z;
          const t = (u * vx + v * vz) / squared;
          const nearest = Math.min(1, Math.max(0, t));
          if (Math.hypot(u - nearest * vx, v - nearest * vz) > reach) continue;
          const endExtension = (j === 1 && t < 0) || (j === rows.length - 1 && t > 1);
          const station = a.along + t * (b.along - a.along);
          const end = Math.min(station + (spec.surfaceOnly && spec.join ? half : 0), length - station);
          const lateral = endExtension ? Math.abs((u * vz - v * vx) / metres)
            : Math.hypot(u - nearest * vx, v - nearest * vz);
          const inset = roundedInset(half - lateral, end, corner);
          if (inset < -0.65) continue;
          const edge = 0.36 * noise(x * 0.57 + 17 + order, z * 0.61) +
            0.21 * noise(x * 1.48 - 61, z * 1.56 + order);
          const broken = edge * (1 - smoothstep(0.25, 1.03, inset));
          const blend = smoothstep(-0.15, soft, inset + broken);
          const index = iz * size + ix;
          if (blend <= coverage[index]) continue;
          coverage[index] = blend;
          tyres[index] = 1 - smoothstep(0.07, 0.39, Math.abs(lateral - half * 0.45));
          internal[index] = spec.allowCompound ? 1 : 0;
        }
      }
    }
  }
  return { coverage, tyres, internal };
}
