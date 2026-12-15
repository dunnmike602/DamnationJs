import * as THREE from 'three';
import { paintGround } from '../../environment/groundColor.js';
import { BLOCK_COLORS } from '../../world/fortSableLayout.js';

const _ground = new THREE.Color();

/**
 * @param {number | string | null | undefined} value
 * @returns {string | null}
 */
export function cssColor(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `#${(value >>> 0).toString(16).padStart(6, '0')}`;
  }
  if (typeof value === 'string' && value) return value;
  return null;
}

/** Sand / gravel sampled from the live ground painter. */
export function groundCssAt(x, z) {
  paintGround(x, z, _ground);
  return `#${_ground.getHexString()}`;
}

/** Feature fills that match Fort Sable blockout / road materials. */
export const TERRAIN_FEATURE = Object.freeze({
  pad: '#c4a06a',
  road: cssColor(BLOCK_COLORS.road) || '#4a4742',
  building: cssColor(BLOCK_COLORS.building) || '#8a8680',
  ground: '#9a8a72',
  compound: 'rgba(196, 160, 106, 0.65)',
});

/**
 * Fill colour for a layout placement (world material colour when present).
 * @param {{ type?: string, color?: number | string } | null | undefined} record
 */
export function featureFill(record) {
  const fromRecord = cssColor(record?.color);
  if (fromRecord) return fromRecord;
  if (record?.type === 'road') return TERRAIN_FEATURE.road;
  if (record?.type === 'ground') return TERRAIN_FEATURE.ground;
  return TERRAIN_FEATURE.building;
}

/**
 * Paint a sampled terrain ground under the local map view.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   width: number,
 *   height: number,
 *   metresPerPixel: number,
 *   worldToPixel: (x: number, z: number) => { x: number, y: number },
 *   camX: number,
 *   camZ: number,
 *   stepMetres?: number,
 * }} opts
 */
export function fillTerrainGround(ctx, opts) {
  const {
    width,
    height,
    metresPerPixel,
    worldToPixel,
    camX,
    camZ,
    stepMetres = 6,
  } = opts;
  if (!(width > 0) || !(height > 0) || !(metresPerPixel > 0)) return;

  const halfW = width * 0.5 * metresPerPixel;
  const halfH = height * 0.5 * metresPerPixel;
  const minX = camX - halfW;
  const maxX = camX + halfW;
  const minZ = camZ - halfH;
  const maxZ = camZ + halfH;
  const step = Math.max(stepMetres, metresPerPixel * 3);

  for (let z = Math.floor(minZ / step) * step; z <= maxZ + step; z += step) {
    for (let x = Math.floor(minX / step) * step; x <= maxX + step; x += step) {
      const a = worldToPixel(x, z);
      const b = worldToPixel(x + step, z + step);
      const left = Math.min(a.x, b.x);
      const top = Math.min(a.y, b.y);
      const w = Math.max(1, Math.abs(b.x - a.x) + 1);
      const h = Math.max(1, Math.abs(b.y - a.y) + 1);
      ctx.fillStyle = groundCssAt(x + step * 0.5, z + step * 0.5);
      ctx.fillRect(left, top, w, h);
    }
  }
}
