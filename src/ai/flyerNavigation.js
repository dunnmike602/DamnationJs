/**
 * 2.5D flyer navigation: occupancy grid at cruise altitude, A* paths, waypoint follow.
 * Shared by Fort Sable drones and later flying enemies.
 */

/** @typedef {{ x: number, z: number }} XZ */
/** @typedef {{ x: number, y: number, z: number }} XYZ */

const SQRT2 = Math.SQRT2;

/**
 * Axis-aligned occupancy grid in XZ at a fixed flight band.
 */
export class FlightNavGrid {
  /**
   * @param {{
   *   minX: number,
   *   maxX: number,
   *   minZ: number,
   *   maxZ: number,
   *   cellSize?: number,
   *   inflate?: number,
   * }} bounds
   */
  constructor(bounds) {
    this.minX = bounds.minX;
    this.maxX = bounds.maxX;
    this.minZ = bounds.minZ;
    this.maxZ = bounds.maxZ;
    this.cellSize = bounds.cellSize ?? 4;
    this.inflate = bounds.inflate ?? 1.2;
    this.cols = Math.max(1, Math.ceil((this.maxX - this.minX) / this.cellSize));
    this.rows = Math.max(1, Math.ceil((this.maxZ - this.minZ) / this.cellSize));
    /** @type {Uint8Array} 1 = blocked */
    this.blocked = new Uint8Array(this.cols * this.rows);
  }

  index(col, row) {
    return row * this.cols + col;
  }

  inBounds(col, row) {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows;
  }

  worldToCell(x, z) {
    const col = Math.floor((x - this.minX) / this.cellSize);
    const row = Math.floor((z - this.minZ) / this.cellSize);
    return {
      col: Math.min(this.cols - 1, Math.max(0, col)),
      row: Math.min(this.rows - 1, Math.max(0, row)),
    };
  }

  cellToWorld(col, row) {
    return {
      x: this.minX + (col + 0.5) * this.cellSize,
      z: this.minZ + (row + 0.5) * this.cellSize,
    };
  }

  isBlockedCell(col, row) {
    if (!this.inBounds(col, row)) return true;
    return this.blocked[this.index(col, row)] === 1;
  }

  isBlockedWorld(x, z) {
    const { col, row } = this.worldToCell(x, z);
    return this.isBlockedCell(col, row);
  }

  clear() {
    this.blocked.fill(0);
  }

  /**
   * Mark cells overlapping an axis-aligned footprint (already in world metres).
   * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} box
   */
  markBox(box) {
    const pad = this.inflate;
    const minCol = Math.floor((box.minX - pad - this.minX) / this.cellSize);
    const maxCol = Math.floor((box.maxX + pad - this.minX) / this.cellSize);
    const minRow = Math.floor((box.minZ - pad - this.minZ) / this.cellSize);
    const maxRow = Math.floor((box.maxZ + pad - this.minZ) / this.cellSize);
    for (let row = minRow; row <= maxRow; row += 1) {
      for (let col = minCol; col <= maxCol; col += 1) {
        if (!this.inBounds(col, row)) continue;
        this.blocked[this.index(col, row)] = 1;
      }
    }
  }

  /**
   * Bake blocked cells from Fort-style placements (`solid` records with position/size).
   * @param {Array<{ solid?: boolean, position?: {x:number,z:number}, size?: {x:number,z:number}, rotationY?: number }>} placements
   */
  rebuildFromPlacements(placements = []) {
    this.clear();
    for (const record of placements) {
      if (!record?.solid || !record.position || !record.size) continue;
      // Skip flat slabs / roads — flyers pass over them.
      if ((record.size.y ?? 0) < 2.5) continue;
      const yaw = record.rotationY ?? 0;
      const c = Math.abs(Math.cos(yaw));
      const s = Math.abs(Math.sin(yaw));
      const halfX = (record.size.x * c + record.size.z * s) * 0.5;
      const halfZ = (record.size.x * s + record.size.z * c) * 0.5;
      // Hangar shells get a wider keep-out — open doors have no Rapier face to crash against.
      const prevInflate = this.inflate;
      this.inflate = prevInflate + (record.hangarShell ? 4 : 0);
      this.markBox({
        minX: record.position.x - halfX,
        maxX: record.position.x + halfX,
        minZ: record.position.z - halfZ,
        maxZ: record.position.z + halfZ,
      });
      this.inflate = prevInflate;
    }
  }

  /**
   * Nearest free cell to (x,z), or null if the grid is fully blocked.
   * @returns {{ col: number, row: number, x: number, z: number } | null}
   */
  nearestFree(x, z) {
    const start = this.worldToCell(x, z);
    if (!this.isBlockedCell(start.col, start.row)) {
      const w = this.cellToWorld(start.col, start.row);
      return { ...start, ...w };
    }
    const maxR = Math.max(this.cols, this.rows);
    for (let radius = 1; radius <= maxR; radius += 1) {
      for (let dcol = -radius; dcol <= radius; dcol += 1) {
        for (let drow = -radius; drow <= radius; drow += 1) {
          if (Math.max(Math.abs(dcol), Math.abs(drow)) !== radius) continue;
          const col = start.col + dcol;
          const row = start.row + drow;
          if (this.isBlockedCell(col, row)) continue;
          const w = this.cellToWorld(col, row);
          return { col, row, ...w };
        }
      }
    }
    return null;
  }
}

/**
 * A* on an 8-connected free grid. Returns world XZ waypoints (cell centres).
 * @param {FlightNavGrid} grid
 * @param {XZ} from
 * @param {XZ} to
 * @returns {XZ[]}
 */
export function findFlyerPath(grid, from, to) {
  const startFree = grid.nearestFree(from.x, from.z);
  const goalFree = grid.nearestFree(to.x, to.z);
  if (!startFree || !goalFree) return [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];

  const startKey = grid.index(startFree.col, startFree.row);
  const goalKey = grid.index(goalFree.col, goalFree.row);
  if (startKey === goalKey) {
    return [{ x: startFree.x, z: startFree.z }, { x: to.x, z: to.z }];
  }

  const open = new MinHeap();
  /** @type {Map<number, number>} */
  const gScore = new Map();
  /** @type {Map<number, number>} */
  const cameFrom = new Map();
  const heuristic = (col, row) => {
    const dx = Math.abs(col - goalFree.col);
    const dz = Math.abs(row - goalFree.row);
    return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
  };

  gScore.set(startKey, 0);
  open.push(startKey, heuristic(startFree.col, startFree.row));

  const neighbors = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2],
  ];

  while (!open.empty()) {
    const current = open.pop();
    if (current === goalKey) break;
    const col = current % grid.cols;
    const row = Math.floor(current / grid.cols);
    const gHere = gScore.get(current) ?? Infinity;

    for (const [dc, dr, cost] of neighbors) {
      const nc = col + dc;
      const nr = row + dr;
      if (grid.isBlockedCell(nc, nr)) continue;
      // Corner cut: both orthogonal neighbours must be free.
      if (dc !== 0 && dr !== 0) {
        if (grid.isBlockedCell(col + dc, row) || grid.isBlockedCell(col, row + dr)) continue;
      }
      const key = grid.index(nc, nr);
      const tentative = gHere + cost;
      if (tentative >= (gScore.get(key) ?? Infinity)) continue;
      cameFrom.set(key, current);
      gScore.set(key, tentative);
      open.push(key, tentative + heuristic(nc, nr));
    }
  }

  if (!cameFrom.has(goalKey) && startKey !== goalKey) {
    // No route through free cells — stop at the nearest free approach, never cut a wall.
    return [{ x: from.x, z: from.z }, { x: goalFree.x, z: goalFree.z }];
  }

  const cells = [];
  let cursor = goalKey;
  cells.push(cursor);
  while (cursor !== startKey && cameFrom.has(cursor)) {
    cursor = /** @type {number} */ (cameFrom.get(cursor));
    cells.push(cursor);
  }
  cells.reverse();

  const path = cells.map((key) => {
    const col = key % grid.cols;
    const row = Math.floor(key / grid.cols);
    return grid.cellToWorld(col, row);
  });
  // Keep endpoints in free space. Using the raw `to` when it sits inside a building
  // (e.g. hangar bay) made flyers steer straight into open hangar doors.
  if (path.length) {
    path[0] = { x: from.x, z: from.z };
    path[path.length - 1] = { x: goalFree.x, z: goalFree.z };
  }
  return simplifyPath(grid, path);
}

/** Drop intermediate points that stay in free space on the straight segment. */
function simplifyPath(grid, path) {
  if (path.length <= 2) return path;
  const out = [path[0]];
  let anchor = 0;
  for (let i = 2; i < path.length; i += 1) {
    if (!segmentFree(grid, path[anchor], path[i])) {
      out.push(path[i - 1]);
      anchor = i - 1;
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

function segmentFree(grid, a, b) {
  const start = grid.worldToCell(a.x, a.z);
  const end = grid.worldToCell(b.x, b.z);
  if (grid.isBlockedCell(start.col, start.row) || grid.isBlockedCell(end.col, end.row)) {
    return false;
  }

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (Math.hypot(dx, dz) < 1e-6) return true;

  // Walk every cell the segment crosses so a corner nick cannot slip between samples.
  let col = start.col;
  let row = start.row;
  const stepCol = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepRow = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaCol = stepCol !== 0 ? grid.cellSize / Math.abs(dx) : Infinity;
  const tDeltaRow = stepRow !== 0 ? grid.cellSize / Math.abs(dz) : Infinity;
  const nextColBoundary = stepCol > 0
    ? grid.minX + (col + 1) * grid.cellSize
    : grid.minX + col * grid.cellSize;
  const nextRowBoundary = stepRow > 0
    ? grid.minZ + (row + 1) * grid.cellSize
    : grid.minZ + row * grid.cellSize;
  let tMaxCol = stepCol !== 0 ? (nextColBoundary - a.x) / dx : Infinity;
  let tMaxRow = stepRow !== 0 ? (nextRowBoundary - a.z) / dz : Infinity;

  let guard = grid.cols + grid.rows + 4;
  while ((col !== end.col || row !== end.row) && guard > 0) {
    guard -= 1;
    if (tMaxCol < tMaxRow - 1e-9) {
      col += stepCol;
      tMaxCol += tDeltaCol;
    } else if (tMaxRow < tMaxCol - 1e-9) {
      row += stepRow;
      tMaxRow += tDeltaRow;
    } else {
      // Exact corner: both side cells must be free.
      if (grid.isBlockedCell(col + stepCol, row) || grid.isBlockedCell(col, row + stepRow)) {
        return false;
      }
      col += stepCol;
      row += stepRow;
      tMaxCol += tDeltaCol;
      tMaxRow += tDeltaRow;
    }
    if (!grid.inBounds(col, row) || grid.isBlockedCell(col, row)) return false;
  }
  return col === end.col && row === end.row;
}

class MinHeap {
  constructor() {
    /** @type {{ key: number, pri: number }[]} */
    this.data = [];
  }

  empty() {
    return this.data.length === 0;
  }

  push(key, pri) {
    this.data.push({ key, pri });
    let i = this.data.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p].pri <= this.data[i].pri) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }

  pop() {
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length && last) {
      this.data[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < this.data.length && this.data[l].pri < this.data[smallest].pri) smallest = l;
        if (r < this.data.length && this.data[r].pri < this.data[smallest].pri) smallest = r;
        if (smallest === i) break;
        [this.data[i], this.data[smallest]] = [this.data[smallest], this.data[i]];
        i = smallest;
      }
    }
    return top.key;
  }
}

/** Extra metres above the tallest solid roof before free flight starts. */
export const FREE_FLIGHT_CLEARANCE = 1;

/**
 * World Y of free flight: at/above this, flyers ignore the occupancy grid.
 * @param {Array<{ solid?: boolean, position?: { y?: number }, size?: { y?: number } }>} placements
 * @param {number} [fallbackTop]
 */
export function computeFreeFlightCeiling(placements = [], fallbackTop = 0) {
  let top = fallbackTop;
  for (const record of placements) {
    if (!record?.solid || !record.position || !record.size) continue;
    if ((record.size.y ?? 0) < 2.5) continue;
    const roof = (record.position.y ?? 0) + (record.size.y ?? 0) * 0.5;
    if (roof > top) top = roof;
  }
  return top + FREE_FLIGHT_CLEARANCE;
}

/**
 * Follows A* waypoints at a constant speed with stuck recovery.
 * Below `freeFlightCeiling` the occupancy grid applies; at/above it the flyer
 * may travel in a straight line over blocked cells.
 */
export class FlyerPathFollower {
  /**
   * @param {FlightNavGrid} grid
   * @param {{
   *   arriveDist?: number,
   *   stuckTime?: number,
   *   stuckMove?: number,
   *   repathGoalMove?: number,
   *   verticalSpeed?: number,
   *   freeFlightCeiling?: number,
   *   cruiseY?: (x: number, z: number) => number,
   * }} [opts]
   */
  constructor(grid, opts = {}) {
    this.grid = grid;
    this.arriveDist = opts.arriveDist ?? 2.2;
    this.stuckTime = opts.stuckTime ?? 1.5;
    /** Minimum horizontal speed (m/s) before the flyer is treated as stuck. */
    this.stuckMove = opts.stuckMove ?? 0.35;
    this.repathGoalMove = opts.repathGoalMove ?? 6;
    /** Max climb / dive rate toward the goal altitude (m/s). */
    this.verticalSpeed = opts.verticalSpeed ?? 8;
    /**
     * World Y at/above which grid keep-out is ignored.
     * Non-finite = always use the grid.
     */
    this.freeFlightCeiling = Number.isFinite(opts.freeFlightCeiling)
      ? opts.freeFlightCeiling
      : Number.POSITIVE_INFINITY;
    this.cruiseY = opts.cruiseY ?? ((x, z) => 30);
    /** @type {XZ[]} */
    this.waypoints = [];
    this.index = 0;
    /** @type {XYZ | null} */
    this.goal = null;
    this.stuckTimer = 0;
    this.lastX = 0;
    this.lastZ = 0;
    this.hasLast = false;
    this.complete = true;
  }

  clear() {
    this.waypoints = [];
    this.index = 0;
    this.goal = null;
    this.stuckTimer = 0;
    this.complete = true;
  }

  /** True when this world Y is clear of building keep-out. */
  isFreeFlight(y) {
    return Number.isFinite(y) && y >= this.freeFlightCeiling;
  }

  /**
   * @param {XYZ} from
   * @param {XYZ} to
   */
  planPath(from, to) {
    if (this.isFreeFlight(from.y) || this.isFreeFlight(to.y)) {
      return [{ x: to.x, z: to.z }];
    }
    return findFlyerPath(this.grid, from, to);
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @param {{ force?: boolean, from?: XYZ }} [opts]
   */
  setGoal(x, y, z, opts = {}) {
    const force = !!opts.force;
    if (
      !force
      && this.goal
      && Math.hypot(this.goal.x - x, this.goal.z - z) < this.repathGoalMove
      && this.waypoints.length
      && !this.complete
    ) {
      this.goal = { x, y, z };
      return;
    }
    const from = opts.from ?? { x: this.lastX, y: y, z: this.lastZ };
    this.goal = { x, y, z };
    this.waypoints = this.planPath(from, { x, y, z });
    this.index = 0;
    this.complete = this.waypoints.length === 0;
    this.stuckTimer = 0;
  }

  repathFrom(from) {
    if (!this.goal) return;
    this.waypoints = this.planPath(from, this.goal);
    this.index = 0;
    this.complete = this.waypoints.length === 0;
    this.stuckTimer = 0;
  }

  /**
   * Advance along the path.
   * @param {XYZ} position current flyer position
   * @param {number} speedMps
   * @param {number} dt
   * @returns {{ x: number, y: number, z: number, faceX: number, faceZ: number, arrived: boolean }}
   */
  update(position, speedMps, dt) {
    if (!this.hasLast) {
      this.lastX = position.x;
      this.lastZ = position.z;
      this.hasLast = true;
    }

    const moved = Math.hypot(position.x - this.lastX, position.z - this.lastZ);
    // stuckMove is m/s — comparing to per-frame metres was repathing every stuckTime in flight.
    const speedNow = dt > 1e-8 ? moved / dt : 0;
    if (speedNow < this.stuckMove) this.stuckTimer += dt;
    else this.stuckTimer = 0;
    this.lastX = position.x;
    this.lastZ = position.z;

    if (this.stuckTimer >= this.stuckTime && this.goal) {
      this.repathFrom(position);
    }

    const climb = (targetY) => {
      const maxDy = Math.max(this.verticalSpeed, 0) * Math.max(dt, 0);
      const dy = targetY - position.y;
      if (Math.abs(dy) <= maxDy) return targetY;
      return position.y + Math.sign(dy) * maxDy;
    };

    if (!this.waypoints.length || !this.goal) {
      const y = climb(this.cruiseY(position.x, position.z));
      return {
        x: position.x,
        y,
        z: position.z,
        faceX: 0,
        faceZ: 1,
        arrived: true,
      };
    }

    const freeFlight = this.isFreeFlight(position.y) || this.isFreeFlight(this.goal.y);

    // A flyer that clipped into keep-out cannot leave while every blocked step is refused.
    if (!freeFlight && this.grid.isBlockedWorld(position.x, position.z)) {
      const free = this.grid.nearestFree(position.x, position.z);
      if (free) {
        const edx = free.x - position.x;
        const edz = free.z - position.z;
        const escape = Math.hypot(edx, edz) || 1;
        const move = Math.min(escape, Math.max(0, speedMps) * dt);
        return {
          x: position.x + (edx / escape) * move,
          y: climb(this.goal?.y ?? this.cruiseY(position.x, position.z)),
          z: position.z + (edz / escape) * move,
          faceX: edx / escape,
          faceZ: edz / escape,
          arrived: false,
        };
      }
    }

    // Cut corners early so cell-centre zigzags are less visible at range.
    // Only skip a waypoint when the shortcut stays in free cells.
    const cornerCut = this.arriveDist * 1.75;
    while (this.index < this.waypoints.length - 1) {
      const wp = this.waypoints[this.index];
      if (Math.hypot(position.x - wp.x, position.z - wp.z) > cornerCut) break;
      const nextWp = this.waypoints[this.index + 1];
      if (!freeFlight && nextWp && !segmentFree(this.grid, position, nextWp)) break;
      this.index += 1;
    }

    const target = freeFlight
      ? { x: this.goal.x, z: this.goal.z }
      : this.waypoints[Math.min(this.index, this.waypoints.length - 1)];
    const dx = target.x - position.x;
    const dz = target.z - position.z;
    const horiz = Math.hypot(dx, dz);
    const step = Math.max(0, speedMps) * dt;

    let nextX = position.x;
    let nextZ = position.z;
    let faceX = dx;
    let faceZ = dz;

    if (horiz > 1e-5) {
      const move = Math.min(horiz, step);
      nextX = position.x + (dx / horiz) * move;
      nextZ = position.z + (dz / horiz) * move;
      faceX = dx / horiz;
      faceZ = dz / horiz;
    }

    // Below the free-flight ceiling, refuse any step that enters or crosses keep-out.
    if (!freeFlight && !segmentFree(this.grid, position, { x: nextX, z: nextZ })) {
      nextX = position.x;
      nextZ = position.z;
      this.stuckTimer += dt;
      if (this.stuckTimer >= this.stuckTime && this.goal) this.repathFrom(position);
    }

    const safeGoal = (!freeFlight && this.grid.isBlockedWorld(this.goal.x, this.goal.z))
      ? this.grid.nearestFree(this.goal.x, this.goal.z)
      : this.goal;
    const safeGoalX = safeGoal?.x ?? this.goal.x;
    const safeGoalZ = safeGoal?.z ?? this.goal.z;
    const safeGoalDist = Math.hypot(safeGoalX - nextX, safeGoalZ - nextZ);

    const arrived = safeGoalDist <= this.arriveDist || (
      this.index >= this.waypoints.length - 1 && horiz <= this.arriveDist
    );
    if (arrived) {
      this.complete = true;
      // Only close the last few centimetres — never jump the full arriveDist.
      if (safeGoalDist <= Math.max(step, 0.2)) {
        nextX = safeGoalX;
        nextZ = safeGoalZ;
      }
    } else {
      this.complete = false;
    }

    const targetY = this.goal.y;
    const nextY = climb(targetY);

    return {
      x: nextX,
      y: nextY,
      z: nextZ,
      faceX,
      faceZ,
      arrived,
    };
  }
}

/**
 * Build a Fort Sable flight grid from layout placements.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} compound
 * @param {object[]} placements
 * @param {{ margin?: number, cellSize?: number, inflate?: number }} [opts]
 */
export function createFortSableFlightGrid(compound, placements, opts = {}) {
  const margin = opts.margin ?? 40;
  const grid = new FlightNavGrid({
    minX: compound.minX - margin,
    maxX: compound.maxX + margin,
    minZ: compound.minZ - margin,
    maxZ: compound.maxZ + margin,
    cellSize: opts.cellSize ?? 4,
    inflate: opts.inflate ?? 1.2,
  });
  grid.rebuildFromPlacements(placements);
  // Explicit bay volumes (includes the open-door apron throat).
  const bays = opts.hangarBays ?? [];
  for (const bay of bays) {
    grid.markBox({
      minX: bay.minX,
      maxX: bay.maxX,
      minZ: bay.minZ,
      maxZ: bay.maxZ,
    });
  }
  return grid;
}
