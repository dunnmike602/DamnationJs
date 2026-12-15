/** @typedef {0 | 1 | 2} ExplorationState — 0 unexplored, 1 explored, 2 currently visible */

/**
 * Shared world-coordinate exploration grid for Global and Local maps.
 * Persists explored bits only; currently-visible is recomputed at runtime.
 */
export class ExplorationGrid {
  /**
   * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} bounds
   * @param {number} cellSize
   */
  constructor(bounds, cellSize) {
    this.cellSize = Math.max(1, cellSize || 8);
    this.minX = bounds.minX;
    this.minZ = bounds.minZ;
    this.maxX = bounds.maxX;
    this.maxZ = bounds.maxZ;
    this.cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / this.cellSize));
    this.rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / this.cellSize));
    this.explored = new Uint8Array(this.cols * this.rows);
    this.visible = new Uint8Array(this.cols * this.rows);
    this.dirty = true;
    this.version = 0;
  }

  clear() {
    this.explored.fill(0);
    this.visible.fill(0);
    this.dirty = true;
    this.version += 1;
  }

  /**
   * @param {number} x
   * @param {number} z
   */
  worldToCell(x, z) {
    const col = Math.floor((x - this.minX) / this.cellSize);
    const row = Math.floor((z - this.minZ) / this.cellSize);
    return { col, row };
  }

  /**
   * @param {number} col
   * @param {number} row
   */
  indexOf(col, row) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return -1;
    return row * this.cols + col;
  }

  /**
   * @param {number} x
   * @param {number} z
   * @returns {ExplorationState}
   */
  stateAt(x, z) {
    const { col, row } = this.worldToCell(x, z);
    const index = this.indexOf(col, row);
    if (index < 0) return 0;
    if (this.visible[index]) return 2;
    if (this.explored[index]) return 1;
    return 0;
  }

  /**
   * True when any explored/visible cell covers the point.
   * @param {number} x
   * @param {number} z
   */
  isRevealed(x, z) {
    return this.stateAt(x, z) > 0;
  }

  /**
   * Mark cells inside radius as explored.
   * @param {number} x
   * @param {number} z
   * @param {number} radius
   * @returns {boolean} true when any new cell was explored
   */
  revealAt(x, z, radius) {
    const r = Math.max(0, radius);
    const r2 = r * r;
    const { col: c0, row: r0 } = this.worldToCell(x, z);
    const span = Math.ceil(r / this.cellSize) + 1;
    let changed = false;
    for (let row = r0 - span; row <= r0 + span; row += 1) {
      for (let col = c0 - span; col <= c0 + span; col += 1) {
        const index = this.indexOf(col, row);
        if (index < 0 || this.explored[index]) continue;
        const cx = this.minX + (col + 0.5) * this.cellSize;
        const cz = this.minZ + (row + 0.5) * this.cellSize;
        const dx = cx - x;
        const dz = cz - z;
        if (dx * dx + dz * dz > r2) continue;
        this.explored[index] = 1;
        changed = true;
      }
    }
    if (changed) {
      this.dirty = true;
      this.version += 1;
    }
    return changed;
  }

  /**
   * Rebuild currently-visible mask from observer position.
   * @param {number} x
   * @param {number} z
   * @param {number} radius
   */
  refreshVisible(x, z, radius) {
    this.visible.fill(0);
    const r = Math.max(0, radius);
    const r2 = r * r;
    const { col: c0, row: r0 } = this.worldToCell(x, z);
    const span = Math.ceil(r / this.cellSize) + 1;
    for (let row = r0 - span; row <= r0 + span; row += 1) {
      for (let col = c0 - span; col <= c0 + span; col += 1) {
        const index = this.indexOf(col, row);
        if (index < 0) continue;
        const cx = this.minX + (col + 0.5) * this.cellSize;
        const cz = this.minZ + (row + 0.5) * this.cellSize;
        const dx = cx - x;
        const dz = cz - z;
        if (dx * dx + dz * dz > r2) continue;
        this.visible[index] = 1;
        if (!this.explored[index]) {
          this.explored[index] = 1;
          this.dirty = true;
          this.version += 1;
        }
      }
    }
  }

  toJSON() {
    return {
      cellSize: this.cellSize,
      minX: this.minX,
      minZ: this.minZ,
      cols: this.cols,
      rows: this.rows,
      explored: uint8ToBase64(this.explored),
    };
  }

  /**
   * @param {unknown} data
   */
  fromJSON(data) {
    if (!data || typeof data !== 'object') {
      this.clear();
      return false;
    }
    const blob = /** @type {Record<string, unknown>} */ (data);
    const bytes = base64ToUint8(blob.explored);
    if (
      typeof blob.cellSize !== 'number'
      || typeof blob.minX !== 'number'
      || typeof blob.minZ !== 'number'
      || typeof blob.cols !== 'number'
      || typeof blob.rows !== 'number'
      || !bytes
      || bytes.length !== blob.cols * blob.rows
    ) {
      this.clear();
      return false;
    }
    // Accept saves whose grid matches this layout; otherwise start fresh.
    if (
      blob.cellSize !== this.cellSize
      || blob.minX !== this.minX
      || blob.minZ !== this.minZ
      || blob.cols !== this.cols
      || blob.rows !== this.rows
    ) {
      this.clear();
      return false;
    }
    this.explored.set(bytes);
    this.visible.fill(0);
    this.dirty = true;
    this.version += 1;
    return true;
  }
}

/**
 * @param {Uint8Array} bytes
 */
function uint8ToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * @param {unknown} value
 * @returns {Uint8Array | null}
 */
function base64ToUint8(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(value, 'base64'));
    }
    const binary = atob(value);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
