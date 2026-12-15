/**
 * Shared fog-of-war overlay for Canvas2D map views.
 * Uses the authoritative ExplorationGrid (unexplored / explored / visible).
 * Unexplored fully conceals terrain; explored stays visible but faded.
 * Raster results are cached until the grid or view changes.
 */
export class MapFogOfWar {
  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {import('../ExplorationGrid.js').ExplorationGrid} grid
   * @param {{
   *   width: number,
   *   height: number,
   *   worldToPixel: (x: number, z: number) => { x: number, y: number },
   *   pixelToWorld: (px: number, py: number) => { x: number, z: number },
   * }} view
   */
  static draw(ctx, grid, view) {
    MapFogOfWar.drawCells(ctx, grid, view);
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {import('../ExplorationGrid.js').ExplorationGrid} grid
   * @param {{
   *   width: number,
   *   height: number,
   *   worldToPixel: (x: number, z: number) => { x: number, y: number },
   *   pixelToWorld: (px: number, py: number) => { x: number, z: number },
   *   centerX?: number,
   *   centerZ?: number,
   *   halfExtent?: number,
   * }} view
   */
  static drawCells(ctx, grid, view) {
    if (!ctx || !grid || !view) return;
    const cache = ensureFogCache();
    const key = fogCacheKey(grid, view);
    if (
      cache.key !== key
      || cache.canvas.width !== Math.max(1, Math.round(view.width))
      || cache.canvas.height !== Math.max(1, Math.round(view.height))
    ) {
      rebuildFogCache(cache, grid, view);
    }
    ctx.drawImage(cache.canvas, 0, 0);
  }
}

/** @type {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, key: string } | null} */
let fogCache = null;

function ensureFogCache() {
  if (fogCache) return fogCache;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Fog cache canvas is unavailable.');
  fogCache = { canvas, ctx, key: '' };
  return fogCache;
}

/**
 * @param {import('../ExplorationGrid.js').ExplorationGrid} grid
 * @param {{
 *   width: number,
 *   height: number,
 *   centerX?: number,
 *   centerZ?: number,
 *   halfExtent?: number,
 *   worldToPixel: (x: number, z: number) => { x: number, y: number },
 * }} view
 */
function fogCacheKey(grid, view) {
  const cam = view.worldToPixel(0, 0);
  const corner = view.worldToPixel(view.width, view.height);
  return [
    grid.version,
    Math.round(view.width),
    Math.round(view.height),
    Number.isFinite(view.centerX) ? view.centerX.toFixed(1) : cam.x.toFixed(1),
    Number.isFinite(view.centerZ) ? view.centerZ.toFixed(1) : cam.y.toFixed(1),
    Number.isFinite(view.halfExtent) ? view.halfExtent.toFixed(2) : corner.x.toFixed(1),
  ].join('|');
}

/**
 * @param {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, key: string }} cache
 * @param {import('../ExplorationGrid.js').ExplorationGrid} grid
 * @param {{
 *   width: number,
 *   height: number,
 *   worldToPixel: (x: number, z: number) => { x: number, y: number },
 *   pixelToWorld: (px: number, py: number) => { x: number, z: number },
 * }} view
 */
function rebuildFogCache(cache, grid, view) {
  const width = Math.max(1, Math.round(view.width));
  const height = Math.max(1, Math.round(view.height));
  if (cache.canvas.width !== width || cache.canvas.height !== height) {
    cache.canvas.width = width;
    cache.canvas.height = height;
  }
  const ctx = cache.ctx;
  ctx.clearRect(0, 0, width, height);

  const corners = [
    view.pixelToWorld(0, 0),
    view.pixelToWorld(width, 0),
    view.pixelToWorld(0, height),
    view.pixelToWorld(width, height),
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const c of corners) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minZ = Math.min(minZ, c.z);
    maxZ = Math.max(maxZ, c.z);
  }
  const pad = grid.cellSize;
  minX -= pad;
  maxX += pad;
  minZ -= pad;
  maxZ += pad;

  const a = grid.worldToCell(minX, minZ);
  const b = grid.worldToCell(maxX, maxZ);
  const col0 = Math.max(0, Math.min(a.col, b.col));
  const col1 = Math.min(grid.cols - 1, Math.max(a.col, b.col));
  const row0 = Math.max(0, Math.min(a.row, b.row));
  const row1 = Math.min(grid.rows - 1, Math.max(a.row, b.row));

  for (let row = row0; row <= row1; row += 1) {
    for (let col = col0; col <= col1; col += 1) {
      const index = grid.indexOf(col, row);
      if (index < 0) continue;
      if (grid.visible[index]) continue;
      const x0 = grid.minX + col * grid.cellSize;
      const z0 = grid.minZ + row * grid.cellSize;
      const x1 = x0 + grid.cellSize;
      const z1 = z0 + grid.cellSize;
      const p00 = view.worldToPixel(x0, z0);
      const p11 = view.worldToPixel(x1, z1);
      const left = Math.min(p00.x, p11.x);
      const right = Math.max(p00.x, p11.x);
      const top = Math.min(p00.y, p11.y);
      const bottom = Math.max(p00.y, p11.y);
      const w = Math.max(1, right - left);
      const h = Math.max(1, bottom - top);
      if (grid.explored[index]) {
        ctx.fillStyle = 'rgba(24, 22, 18, 0.55)';
        ctx.fillRect(left, top, w, h);
      } else {
        ctx.fillStyle = '#12110f';
        ctx.fillRect(left, top, w, h);
      }
    }
  }

  cache.key = fogCacheKey(grid, view);
}
