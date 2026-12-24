import { describe, expect, it } from 'vitest';
import {
  FlightNavGrid,
  FlyerPathFollower,
  FREE_FLIGHT_CLEARANCE,
  computeFreeFlightCeiling,
  createFortSableFlightGrid,
  findFlyerPath,
} from '../flyerNavigation.js';

describe('FlightNavGrid', () => {
  it('marks solid footprints and finds nearest free cells', () => {
    const grid = new FlightNavGrid({
      minX: -20,
      maxX: 20,
      minZ: -20,
      maxZ: 20,
      cellSize: 4,
      inflate: 1,
    });
    grid.markBox({ minX: -4, maxX: 4, minZ: -4, maxZ: 4 });
    expect(grid.isBlockedWorld(0, 0)).toBe(true);
    expect(grid.isBlockedWorld(18, 18)).toBe(false);
    const free = grid.nearestFree(0, 0);
    expect(free).not.toBeNull();
    expect(grid.isBlockedCell(free.col, free.row)).toBe(false);
  });
});

describe('findFlyerPath', () => {
  it('routes around a blocked rectangle instead of cutting through', () => {
    const grid = new FlightNavGrid({
      minX: -40,
      maxX: 40,
      minZ: -40,
      maxZ: 40,
      cellSize: 4,
      inflate: 0.5,
    });
    // Wall across the middle with a gap on the +Z side.
    grid.markBox({ minX: -2, maxX: 2, minZ: -30, maxZ: 10 });

    const path = findFlyerPath(grid, { x: -20, z: 0 }, { x: 20, z: 0 });
    expect(path.length).toBeGreaterThan(2);
    // Path should go around the wall (through the open north side).
    const maxZ = Math.max(...path.map((p) => p.z));
    expect(maxZ).toBeGreaterThan(8);
    for (const point of path) {
      const throughWall = Math.abs(point.x) < 1.5 && point.z > -28 && point.z < 8;
      expect(throughWall).toBe(false);
    }
  });
});

describe('FlyerPathFollower', () => {
  it('advances along waypoints and reports arrival', () => {
    const grid = new FlightNavGrid({
      minX: -50,
      maxX: 50,
      minZ: -50,
      maxZ: 50,
      cellSize: 5,
      inflate: 0.5,
    });
    const follower = new FlyerPathFollower(grid, {
      arriveDist: 2,
      cruiseY: () => 30,
    });
    const start = { x: -20, y: 30, z: 0 };
    follower.setGoal(20, 30, 0, { force: true, from: start });
    expect(follower.waypoints.length).toBeGreaterThan(1);

    let pos = { ...start };
    let arrived = false;
    for (let i = 0; i < 80; i += 1) {
      const step = follower.update(pos, 8, 0.25);
      pos = { x: step.x, y: step.y, z: step.z };
      if (step.arrived) {
        arrived = true;
        break;
      }
    }
    expect(arrived).toBe(true);
    expect(Math.abs(pos.x - 20)).toBeLessThanOrEqual(2.5);
  });

  it('does not treat normal cruise steps as stuck', () => {
    const grid = new FlightNavGrid({
      minX: -50,
      maxX: 50,
      minZ: -50,
      maxZ: 50,
      cellSize: 5,
      inflate: 0.5,
    });
    const follower = new FlyerPathFollower(grid, {
      stuckTime: 0.4,
      stuckMove: 0.35,
      cruiseY: () => 30,
    });
    const start = { x: -20, y: 30, z: 0 };
    follower.setGoal(20, 30, 0, { force: true, from: start });
    const firstPath = follower.waypoints.slice();
    let pos = { ...start };
    for (let i = 0; i < 12; i += 1) {
      const step = follower.update(pos, 4, 1 / 60);
      pos = { x: step.x, y: step.y, z: step.z };
    }
    expect(follower.stuckTimer).toBeLessThan(0.4);
    expect(follower.waypoints).toEqual(firstPath);
  });

  it('climbs toward goal altitude instead of snapping', () => {
    const grid = new FlightNavGrid({
      minX: -50, maxX: 50, minZ: -50, maxZ: 50, cellSize: 5, inflate: 0.5,
    });
    const follower = new FlyerPathFollower(grid, {
      arriveDist: 2,
      verticalSpeed: 10,
      cruiseY: () => 30,
    });
    follower.setGoal(0, 5, 0, { force: true, from: { x: 0, y: 30, z: 0 } });
    const step = follower.update({ x: 0, y: 30, z: 0 }, 4, 0.2);
    expect(step.y).toBeCloseTo(28, 5);
    expect(step.y).toBeGreaterThan(5);
  });

  it('uses the grid below the free-flight ceiling and flies straight above it', () => {
    const grid = new FlightNavGrid({
      minX: -40, maxX: 40, minZ: -40, maxZ: 40, cellSize: 4, inflate: 0.5,
    });
    grid.markBox({ minX: -6, maxX: 6, minZ: -20, maxZ: 20 });
    const ceiling = 20;
    const follower = new FlyerPathFollower(grid, {
      arriveDist: 2,
      freeFlightCeiling: ceiling,
      cruiseY: () => 10,
    });

    // Below the ceiling: path must go around the wall.
    follower.setGoal(20, 10, 0, { force: true, from: { x: -20, y: 10, z: 0 } });
    expect(follower.waypoints.length).toBeGreaterThan(2);
    expect(follower.waypoints.some((point) => Math.abs(point.z) > 8)).toBe(true);

    // Above the ceiling: one straight hop over blocked cells.
    follower.setGoal(20, 25, 0, { force: true, from: { x: -20, y: 25, z: 0 } });
    expect(follower.waypoints).toEqual([{ x: 20, z: 0 }]);
    const step = follower.update({ x: 0, y: 25, z: 0 }, 8, 0.25);
    expect(step.x).toBeGreaterThan(0);
    expect(Math.abs(step.z)).toBeLessThan(0.05);
  });

  it('does not freeze when a corner cut would clip a blocked cell', () => {
    const grid = new FlightNavGrid({
      minX: -20,
      maxX: 20,
      minZ: -20,
      maxZ: 20,
      cellSize: 4,
      inflate: 0.2,
    });
    // Block the inside of an L so a shortcut from the south approach clips the corner.
    grid.markBox({ minX: 0, maxX: 8, minZ: 0, maxZ: 8 });
    const follower = new FlyerPathFollower(grid, {
      arriveDist: 2.4,
      stuckTime: 0.6,
      cruiseY: () => 10,
    });
    const start = { x: -6, y: 10, z: -6 };
    const goal = { x: 12, z: 12 };
    follower.setGoal(goal.x, 10, goal.z, { force: true, from: start });
    let pos = { ...start };
    let frozen = 0;
    let maxFrozen = 0;
    for (let i = 0; i < 300; i += 1) {
      const step = follower.update(pos, 4, 1 / 30);
      const moved = Math.hypot(step.x - pos.x, step.z - pos.z);
      frozen = moved < 0.01 ? frozen + 1 / 30 : 0;
      maxFrozen = Math.max(maxFrozen, frozen);
      pos = { x: step.x, y: step.y, z: step.z };
      expect(grid.isBlockedWorld(pos.x, pos.z)).toBe(false);
      if (step.arrived) break;
    }
    expect(maxFrozen).toBeLessThan(0.6);
    expect(Math.hypot(pos.x - goal.x, pos.z - goal.z)).toBeLessThan(3);
  });

  it('reparses when stuck', () => {
    const grid = new FlightNavGrid({
      minX: -30,
      maxX: 30,
      minZ: -30,
      maxZ: 30,
      cellSize: 4,
      inflate: 0.5,
    });
    const follower = new FlyerPathFollower(grid, {
      stuckTime: 0.5,
      stuckMove: 0.5,
      cruiseY: () => 30,
    });
    follower.setGoal(10, 30, 0, { force: true, from: { x: 0, y: 30, z: 0 } });
    expect(follower.waypoints.length).toBeGreaterThan(0);
    // Stay put long enough to trigger stuck recovery (repath resets the timer).
    for (let i = 0; i < 5; i += 1) {
      follower.update({ x: 0, y: 30, z: 0 }, 4, 0.2);
    }
    expect(follower.waypoints.length).toBeGreaterThan(0);
    // Still stationary after recovery, so the timer is climbing again.
    expect(follower.stuckTimer).toBeGreaterThan(0);
  });
});

describe('computeFreeFlightCeiling', () => {
  it('uses the tallest solid roof plus clearance', () => {
    const ceiling = computeFreeFlightCeiling([
      { solid: true, position: { y: 6 }, size: { y: 8 } },
      { solid: true, position: { y: 10 }, size: { y: 15 } },
      { solid: true, position: { y: 4 }, size: { y: 1 } },
      { solid: false, position: { y: 50 }, size: { y: 40 } },
    ], 0);
    // Tallest roof = 10 + 15/2 = 17.5
    expect(ceiling).toBeCloseTo(17.5 + FREE_FLIGHT_CLEARANCE, 5);
  });
});

describe('createFortSableFlightGrid', () => {
  it('builds a grid from compound bounds and solid placements', () => {
    const grid = createFortSableFlightGrid(
      { minX: -20, maxX: 20, minZ: -20, maxZ: 20 },
      [
        {
          solid: true,
          position: { x: 0, z: 0 },
          size: { x: 8, y: 10, z: 8 },
          rotationY: 0,
        },
        {
          solid: true,
          position: { x: 15, z: 15 },
          size: { x: 4, y: 0.2, z: 4 },
          rotationY: 0,
        },
      ],
      { margin: 4, cellSize: 4, inflate: 1 },
    );
    expect(grid.isBlockedWorld(0, 0)).toBe(true);
    // Thin slab under 2.5 m is ignored for flyers.
    expect(grid.isBlockedWorld(15, 15)).toBe(false);
  });

  it('does not aim the final waypoint inside a hangar bay', () => {
    const grid = createFortSableFlightGrid(
      { minX: -80, maxX: 20, minZ: -40, maxZ: 40 },
      [
        {
          id: 'hangar',
          solid: true,
          hangarShell: true,
          position: { x: -40, z: 0 },
          size: { x: 20, y: 11, z: 14 },
          rotationY: Math.PI / 2,
        },
      ],
      {
        margin: 10,
        cellSize: 4,
        inflate: 1.4,
        hangarBays: [{ id: 'hangar', minX: -50, maxX: -30, minZ: -10, maxZ: 10 }],
      },
    );
    expect(grid.isBlockedWorld(-40, 0)).toBe(true);
    const path = findFlyerPath(grid, { x: 0, z: 0 }, { x: -40, z: 0 });
    const end = path.at(-1);
    expect(grid.isBlockedWorld(end.x, end.z)).toBe(false);
  });

  it('keeps a Fort Sable patrol follower moving instead of freezing on keep-out', async () => {
    const { patrolPose } = await import('../../world/fortSableDrones.js');
    const { BASE_OFFSET, COMPOUND, HANGAR_BAYS, PLACEMENTS } = await import('../../world/fortSableLayout.js');
    const { terrainHeight } = await import('../../environment/terrainHeight.js');
    const grid = createFortSableFlightGrid(COMPOUND, PLACEMENTS, {
      margin: 40,
      cellSize: 4,
      inflate: 1.4,
      hangarBays: HANGAR_BAYS,
    });
    const ceiling = computeFreeFlightCeiling(PLACEMENTS, COMPOUND.elevation);
    const follower = new FlyerPathFollower(grid, {
      arriveDist: 2.4,
      verticalSpeed: 8,
      freeFlightCeiling: ceiling,
      cruiseY: (x, z) => terrainHeight(x, z) + 10,
    });
    const startX = 60 + BASE_OFFSET.x;
    const startZ = 96 + BASE_OFFSET.z;
    let pos = { x: startX, y: terrainHeight(startX, startZ) + 10, z: startZ };
    let progress = 0;
    let frozen = 0;
    let maxFrozen = 0;
    const dt = 1 / 30;
    for (let i = 0; i < 2700; i += 1) {
      const pose = patrolPose(progress, 0);
      follower.setGoal(pose.x, pose.y, pose.z, { from: pos });
      const step = follower.update(pos, 4, dt);
      const moved = Math.hypot(step.x - pos.x, step.z - pos.z);
      frozen = moved < 0.01 ? frozen + dt : 0;
      maxFrozen = Math.max(maxFrozen, frozen);
      pos = { x: step.x, y: step.y, z: step.z };
      expect(grid.isBlockedWorld(pos.x, pos.z)).toBe(false);
      if (Math.hypot(pos.x - pose.x, pos.z - pose.z) < 3.5 || step.arrived) {
        progress = (progress + 0.02) % 1;
      }
    }
    expect(maxFrozen).toBeLessThan(2);
    expect(progress).toBeGreaterThan(0.2);
  });

  it('does not fly into blocked medical-corner cell 21,26', async () => {
    const { COMPOUND, HANGAR_BAYS, PLACEMENTS } = await import('../../world/fortSableLayout.js');
    const grid = createFortSableFlightGrid(COMPOUND, PLACEMENTS, {
      margin: 40,
      cellSize: 4,
      inflate: 1.4,
      hangarBays: HANGAR_BAYS,
    });
    expect(grid.isBlockedCell(21, 26)).toBe(true);
    const startCell = grid.cellToWorld(21, 23);
    const goalCell = grid.cellToWorld(24, 26);
    expect(grid.isBlockedWorld(startCell.x, startCell.z)).toBe(false);
    expect(grid.isBlockedWorld(goalCell.x, goalCell.z)).toBe(false);
    const follower = new FlyerPathFollower(grid, {
      arriveDist: 2.4,
      cruiseY: () => 14,
    });
    const start = { x: startCell.x, y: 14, z: startCell.z };
    follower.setGoal(goalCell.x, 14, goalCell.z, { force: true, from: start });
    let pos = { ...start };
    let frozen = 0;
    for (let i = 0; i < 240; i += 1) {
      const step = follower.update(pos, 4, 1 / 30);
      frozen = Math.hypot(step.x - pos.x, step.z - pos.z) < 0.01 ? frozen + 1 / 30 : 0;
      pos = { x: step.x, y: step.y, z: step.z };
      expect(grid.isBlockedWorld(pos.x, pos.z)).toBe(false);
      if (step.arrived) break;
    }
    expect(frozen).toBeLessThan(0.6);
    expect(Math.hypot(pos.x - goalCell.x, pos.z - goalCell.z)).toBeLessThan(3);
  });
});
