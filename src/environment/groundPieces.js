import * as THREE from 'three';

/** Depth of the vertical flaps that hide thin gaps between ground of different detail. */
const SKIRT_METRES = 4;

/**
 * Split an axis into `count` runs that share their end coordinates.
 * @param {number[]} axis
 * @param {number} count
 * @returns {{ from: number, to: number }[]} Inclusive index ranges.
 */
export function splitAxis(axis, count) {
  const cells = axis.length - 1;
  return Array.from({ length: count }, (_, i) => ({
    from: Math.round((cells * i) / count),
    to: Math.round((cells * (i + 1)) / count),
  }));
}

/** Coordinate before or after the axis, at the spacing of its end cell. */
function coordinate(axis, index) {
  if (index < 0) return axis[0] - (axis[1] - axis[0]);
  const last = axis.length - 1;
  if (index > last) return axis[last] + (axis[last] - axis[last - 1]);
  return axis[index];
}

/** Two triangles per cell, with the diagonal that the authored height samples use. */
function gridIndices(cols, rows, out, at, first) {
  for (let col = 0; col < cols - 1; col += 1) {
    for (let row = 0; row < rows - 1; row += 1) {
      const a = first + col * rows + row;
      const b = a + rows;
      out[at] = a;
      out[at + 1] = a + 1;
      out[at + 2] = b;
      out[at + 3] = a + 1;
      out[at + 4] = b + 1;
      out[at + 5] = b;
      at += 6;
    }
  }
  return at;
}

/**
 * Vertices and triangles of one piece of ground, for collision.
 * @param {number[]} xs
 * @param {number[]} zs
 * @param {{ from: number, to: number }} colRange
 * @param {{ from: number, to: number }} rowRange
 * @param {(x: number, z: number) => number} heightAt
 */
export function pieceCollision(xs, zs, colRange, rowRange, heightAt) {
  const cols = colRange.to - colRange.from + 1;
  const rows = rowRange.to - rowRange.from + 1;
  const positions = new Float32Array(cols * rows * 3);
  let at = 0;
  for (let col = colRange.from; col <= colRange.to; col += 1) {
    for (let row = rowRange.from; row <= rowRange.to; row += 1) {
      positions[at] = xs[col];
      positions[at + 1] = heightAt(xs[col], zs[row]);
      positions[at + 2] = zs[row];
      at += 3;
    }
  }
  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  gridIndices(cols, rows, indices, 0, 0);
  return { positions, indices };
}

/**
 * Edge of a piece as vertex numbers, in the order that makes its skirt face outward.
 * @param {'west' | 'east' | 'south' | 'north'} side
 */
function edgeVertices(side, cols, rows) {
  const along = (count, pick) => Array.from({ length: count }, (_, i) => pick(i));
  if (side === 'west') return along(rows, (row) => row);
  if (side === 'east') return along(rows, (row) => (cols - 1) * rows + (rows - 1 - row));
  if (side === 'south') return along(cols, (col) => (cols - 1 - col) * rows);
  return along(cols, (col) => col * rows + rows - 1);
}

/**
 * Write one piece of ground into shared vertex and index arrays.
 * Normals use the true ground on both sides of every vertex, so no lighting seam shows
 * where two pieces meet.
 */
function writePiece({ xs, zs, colRange, rowRange, heightAt, uvBounds, sides, positions, normals, uvs, indices, vertex, index }) {
  const cols = colRange.to - colRange.from + 1;
  const rows = rowRange.to - rowRange.from + 1;
  const padRows = rows + 2;
  const heights = new Float32Array((cols + 2) * padRows);
  for (let col = -1; col <= cols; col += 1) {
    const x = coordinate(xs, colRange.from + col);
    for (let row = -1; row <= rows; row += 1) {
      heights[(col + 1) * padRows + row + 1] = heightAt(x, coordinate(zs, rowRange.from + row));
    }
  }

  const spanX = uvBounds.maxX - uvBounds.minX;
  const spanZ = uvBounds.maxZ - uvBounds.minZ;
  const first = vertex;
  for (let col = 0; col < cols; col += 1) {
    const x = xs[colRange.from + col];
    const runX = coordinate(xs, colRange.from + col + 1) - coordinate(xs, colRange.from + col - 1);
    for (let row = 0; row < rows; row += 1) {
      const z = zs[rowRange.from + row];
      const runZ = coordinate(zs, rowRange.from + row + 1) - coordinate(zs, rowRange.from + row - 1);
      const middle = (col + 1) * padRows + row + 1;
      const nx = (heights[middle - padRows] - heights[middle + padRows]) / runX;
      const nz = (heights[middle - 1] - heights[middle + 1]) / runZ;
      const length = Math.hypot(nx, 1, nz);
      positions[vertex * 3] = x;
      positions[vertex * 3 + 1] = heights[middle];
      positions[vertex * 3 + 2] = z;
      normals[vertex * 3] = nx / length;
      normals[vertex * 3 + 1] = 1 / length;
      normals[vertex * 3 + 2] = nz / length;
      uvs[vertex * 2] = (x - uvBounds.minX) / spanX;
      uvs[vertex * 2 + 1] = (z - uvBounds.minZ) / spanZ;
      vertex += 1;
    }
  }
  index = gridIndices(cols, rows, indices, index, first);

  for (const side of sides) {
    const edge = edgeVertices(side, cols, rows);
    const lower = vertex;
    for (const offset of edge) {
      const source = first + offset;
      for (let i = 0; i < 3; i += 1) {
        positions[vertex * 3 + i] = positions[source * 3 + i];
        normals[vertex * 3 + i] = normals[source * 3 + i];
      }
      positions[vertex * 3 + 1] -= SKIRT_METRES;
      uvs[vertex * 2] = uvs[source * 2];
      uvs[vertex * 2 + 1] = uvs[source * 2 + 1];
      vertex += 1;
    }
    for (let i = 0; i < edge.length - 1; i += 1) {
      const a = first + edge[i];
      const b = first + edge[i + 1];
      indices[index] = a;
      indices[index + 1] = lower + i;
      indices[index + 2] = b;
      indices[index + 3] = b;
      indices[index + 4] = lower + i;
      indices[index + 5] = lower + i + 1;
      index += 6;
    }
  }
  return { vertex, index };
}

function pieceSize(cols, rows, sides) {
  let vertices = cols * rows;
  let indices = (cols - 1) * (rows - 1) * 6;
  for (const side of sides) {
    const length = side === 'west' || side === 'east' ? rows : cols;
    vertices += length;
    indices += (length - 1) * 6;
  }
  return { vertices, indices };
}

function groundGeometry(positions, normals, uvs, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

/**
 * Full-detail geometry of one piece. Only the outer edges of the tile get skirts.
 */
export function pieceGeometry(xs, zs, colRange, rowRange, heightAt, uvBounds) {
  const cols = colRange.to - colRange.from + 1;
  const rows = rowRange.to - rowRange.from + 1;
  const sides = [];
  if (colRange.from === 0) sides.push('west');
  if (colRange.to === xs.length - 1) sides.push('east');
  if (rowRange.from === 0) sides.push('south');
  if (rowRange.to === zs.length - 1) sides.push('north');
  const size = pieceSize(cols, rows, sides);
  const positions = new Float32Array(size.vertices * 3);
  const normals = new Float32Array(size.vertices * 3);
  const uvs = new Float32Array(size.vertices * 2);
  const indices = new Uint16Array(size.indices);
  writePiece({
    xs, zs, colRange, rowRange, heightAt, uvBounds, sides, positions, normals, uvs, indices, vertex: 0, index: 0,
  });
  return groundGeometry(positions, normals, uvs, indices);
}

/** Coarse axis that passes through the end coordinates of every run of the full axis. */
function coarseAxis(axis, ranges, cells) {
  const out = [axis[0]];
  for (const { from, to } of ranges) {
    const start = axis[from];
    const span = axis[to] - start;
    for (let i = 1; i <= cells; i += 1) out.push(i === cells ? axis[to] : start + (span * i) / cells);
  }
  return out;
}

/**
 * Coarse ground of a whole tile in one mesh. Each piece has its own triangles, so it can be
 * switched off when the full piece is ready.
 * This is a generator: it yields after every piece, so the work can be spread over frames.
 * @param {number[]} xs
 * @param {number[]} zs
 * @param {{ from: number, to: number }[]} colRanges
 * @param {{ from: number, to: number }[]} rowRanges
 * @param {number} cellsX  Coarse cells along the x side of a piece.
 * @param {number} cellsZ
 * @param {(x: number, z: number) => number} heightAt
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} uvBounds
 * @returns {Generator<undefined, CoarseGround>}
 */
export function* coarseGround(xs, zs, colRanges, rowRanges, cellsX, cellsZ, heightAt, uvBounds) {
  const cx = coarseAxis(xs, colRanges, cellsX);
  const cz = coarseAxis(zs, rowRanges, cellsZ);
  const sides = ['west', 'east', 'south', 'north'];
  const count = colRanges.length * rowRanges.length;
  const size = pieceSize(cellsX + 1, cellsZ + 1, sides);
  const positions = new Float32Array(size.vertices * count * 3);
  const normals = new Float32Array(size.vertices * count * 3);
  const uvs = new Float32Array(size.vertices * count * 2);
  const IndexArray = size.vertices * count > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(size.indices * count);
  let vertex = 0;
  let index = 0;
  for (let col = 0; col < colRanges.length; col += 1) {
    for (let row = 0; row < rowRanges.length; row += 1) {
      ({ vertex, index } = writePiece({
        xs: cx,
        zs: cz,
        colRange: { from: col * cellsX, to: (col + 1) * cellsX },
        rowRange: { from: row * cellsZ, to: (row + 1) * cellsZ },
        heightAt, uvBounds, sides, positions, normals, uvs, indices, vertex, index,
      }));
      yield;
    }
  }
  return new CoarseGround(groundGeometry(positions, normals, uvs, indices), size.indices);
}

export class CoarseGround {
  /**
   * @param {THREE.BufferGeometry} geometry
   * @param {number} pieceIndices  Index count of one piece.
   */
  constructor(geometry, pieceIndices) {
    this.geometry = geometry;
    this.pieceIndices = pieceIndices;
    this.all = geometry.index.array.slice();
    this.shown = new Uint8Array(this.all.length / pieceIndices).fill(1);
  }

  /**
   * Show or remove the coarse triangles of one piece.
   * @param {number} piece
   * @param {boolean} on
   */
  setPiece(piece, on) {
    if (!!this.shown[piece] === on) return;
    this.shown[piece] = on ? 1 : 0;
    const { index } = this.geometry;
    const from = piece * this.pieceIndices;
    const to = from + this.pieceIndices;
    // Equal corners make empty triangles, which the graphics card skips.
    if (on) index.array.set(this.all.subarray(from, to), from);
    else index.array.fill(0, from, to);
    index.addUpdateRange(from, this.pieceIndices);
    index.needsUpdate = true;
  }

  get anyShown() {
    return this.shown.includes(1);
  }

  dispose() {
    this.geometry.dispose();
  }
}
