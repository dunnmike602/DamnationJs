import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlightNavGrid } from '../flyerNavigation.js';
import {
  bindNavGridDebug,
  buildNavGridGroup,
  disposeNavGridDebug,
  isNavGridDebugVisible,
  navGridDebugState,
  setNavGridDebugVisible,
  setNavGridPathProvider,
  updateNavGridDebug,
} from '../navGridDebug.js';

function stubLabelCanvas() {
  vi.stubGlobal('document', {
    createElement: (tag) => {
      if (tag !== 'canvas') return {};
      const ctx = {
        clearRect: vi.fn(),
        strokeText: vi.fn(),
        fillText: vi.fn(),
        font: '',
        fillStyle: '',
        strokeStyle: '',
        textAlign: '',
        textBaseline: '',
        lineJoin: '',
        lineWidth: 0,
      };
      return {
        width: 0,
        height: 0,
        getContext: () => ctx,
      };
    },
  });
}

describe('navGridDebug', () => {
  beforeEach(() => {
    disposeNavGridDebug();
    setNavGridPathProvider(null);
    setNavGridDebugVisible(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds lattice, blocked fills, and a border for the flight area', () => {
    const grid = new FlightNavGrid({
      minX: -20,
      maxX: 20,
      minZ: -20,
      maxZ: 20,
      cellSize: 4,
      inflate: 0.5,
    });
    grid.markBox({ minX: -4, maxX: 4, minZ: -4, maxZ: 4 });
    const group = buildNavGridGroup(grid, 10);
    expect(group.children.length).toBeGreaterThanOrEqual(2);
    expect(group.children.some((child) => child.isLineSegments)).toBe(true);
    expect(group.children.some((child) => child.isMesh)).toBe(true);
  });

  it('paints small col,row numbers only on blocked cells', () => {
    stubLabelCanvas();
    const grid = new FlightNavGrid({
      minX: -8,
      maxX: 8,
      minZ: -8,
      maxZ: 8,
      cellSize: 4,
      inflate: 0.5,
    });
    grid.markBox({ minX: -2, maxX: 2, minZ: -2, maxZ: 2 });
    const group = buildNavGridGroup(grid, 10);
    const labels = group.getObjectByName('nav-grid-cell-labels');
    expect(labels).toBeTruthy();
    expect(labels.isMesh).toBe(true);
    expect(labels.material.map).toBeTruthy();
    const ctx = labels.material.map.image.getContext('2d');
    let blocked = 0;
    for (let row = 0; row < grid.rows; row += 1) {
      for (let col = 0; col < grid.cols; col += 1) {
        if (grid.isBlockedCell(col, row)) blocked += 1;
      }
    }
    expect(blocked).toBeGreaterThan(0);
    expect(blocked).toBeLessThan(grid.cols * grid.rows);
    expect(ctx.fillText).toHaveBeenCalledTimes(blocked);
    expect(ctx.fillText).not.toHaveBeenCalledWith('0,0', expect.any(Number), expect.any(Number));
    const centre = grid.worldToCell(0, 0);
    expect(ctx.fillText).toHaveBeenCalledWith(
      `${centre.col},${centre.row}`,
      expect.any(Number),
      expect.any(Number),
    );
  });

  it('toggles visibility after binding under a parent', () => {
    const parent = new THREE.Group();
    const grid = new FlightNavGrid({
      minX: -8, maxX: 8, minZ: -8, maxZ: 8, cellSize: 4, inflate: 0.5,
    });
    bindNavGridDebug(parent, grid, { altitude: 10 });
    expect(navGridDebugState()).toEqual({ attached: true, visible: false });
    expect(parent.getObjectByName('nav-grid-debug')?.visible).toBe(false);

    setNavGridDebugVisible(true);
    expect(isNavGridDebugVisible()).toBe(true);
    expect(parent.getObjectByName('nav-grid-debug')?.visible).toBe(true);

    setNavGridPathProvider(() => [[
      { x: 0, y: 10, z: 0 },
      { x: 4, y: 10, z: 4 },
    ]]);
    updateNavGridDebug();
    const path = parent.getObjectByName('nav-grid-debug')?.getObjectByName('nav-grid-path-track');
    expect(path?.visible).toBe(true);
    expect(path.geometry.getAttribute('position').count).toBeGreaterThanOrEqual(2);
  });
});
