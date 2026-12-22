import * as THREE from 'three';

/** @typedef {import('./flyerNavigation.js').FlightNavGrid} FlightNavGrid */

let visible = false;
/** @type {THREE.Group | null} */
let root = null;
/** @type {THREE.Line | null} */
let pathLine = null;
/** @type {(() => Array<{ x: number, y: number, z: number }[]>) | null} */
let pathProvider = null;
const _up = new THREE.Vector3(0, 1, 0);

/**
 * @param {boolean} on
 */
export function setNavGridDebugVisible(on) {
  visible = !!on;
  if (root) root.visible = visible;
}

export function isNavGridDebugVisible() {
  return visible;
}

/**
 * @returns {{ attached: boolean, visible: boolean }}
 */
export function navGridDebugState() {
  return { attached: !!root, visible };
}

/**
 * Supply live A* polylines (world metres) for path tracking.
 * @param {(() => Array<{ x: number, y: number, z: number }[]>) | null} provider
 */
export function setNavGridPathProvider(provider) {
  pathProvider = typeof provider === 'function' ? provider : null;
}

/**
 * Build or replace the Fort flyer nav overlay under `parent`.
 * @param {THREE.Object3D} parent
 * @param {FlightNavGrid} grid
 * @param {{ altitude?: number }} [opts]
 */
export function bindNavGridDebug(parent, grid, opts = {}) {
  disposeNavGridDebug();
  if (!parent || !grid) return null;
  const altitude = Number.isFinite(opts.altitude) ? opts.altitude : 10;
  root = buildNavGridGroup(grid, altitude);
  root.name = 'nav-grid-debug';
  root.visible = visible;
  pathLine = buildPathLine();
  root.add(pathLine);
  parent.add(root);
  return root;
}

/** Refresh tracked flyer paths while the overlay is on. */
export function updateNavGridDebug() {
  if (!visible || !root || !pathLine || !pathProvider) return;
  const paths = pathProvider() ?? [];
  const points = [];
  for (const path of paths) {
    if (!path?.length) continue;
    for (let i = 0; i < path.length; i += 1) {
      const p = path[i];
      points.push(p.x, p.y, p.z);
      // Break strips between separate flyers with a degenerate segment.
      if (i === path.length - 1 && paths.length > 1) {
        points.push(p.x, p.y, p.z);
      }
    }
  }
  const geometry = pathLine.geometry;
  if (!points.length) {
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
    geometry.computeBoundingSphere();
    pathLine.visible = false;
    return;
  }
  pathLine.visible = true;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.computeBoundingSphere();
}

export function disposeNavGridDebug() {
  if (!root) {
    pathLine = null;
    return;
  }
  root.parent?.remove(root);
  root.traverse((object) => {
    object.geometry?.dispose?.();
    const material = object.material;
    const disposeMaterial = (entry) => {
      entry?.map?.dispose?.();
      entry?.dispose?.();
    };
    if (Array.isArray(material)) material.forEach(disposeMaterial);
    else disposeMaterial(material);
  });
  root = null;
  pathLine = null;
}

/**
 * @param {FlightNavGrid} grid
 * @param {number} altitude
 */
export function buildNavGridGroup(grid, altitude) {
  const group = new THREE.Group();
  group.name = 'nav-grid-debug';
  group.userData.mapHide = true;
  group.userData.designIgnore = true;

  const y = altitude;
  const { minX, minZ, cellSize, cols, rows } = grid;
  const maxX = minX + cols * cellSize;
  const maxZ = minZ + rows * cellSize;

  // Cell lattice at cruise height.
  const lattice = [];
  for (let col = 0; col <= cols; col += 1) {
    const x = minX + col * cellSize;
    lattice.push(x, y, minZ, x, y, maxZ);
  }
  for (let row = 0; row <= rows; row += 1) {
    const z = minZ + row * cellSize;
    lattice.push(minX, y, z, maxX, y, z);
  }
  const latticeGeom = new THREE.BufferGeometry();
  latticeGeom.setAttribute('position', new THREE.Float32BufferAttribute(lattice, 3));
  const latticeLine = new THREE.LineSegments(
    latticeGeom,
    new THREE.LineBasicMaterial({
      color: 0x5ec8ff,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  latticeLine.frustumCulled = false;
  latticeLine.userData.mapHide = true;
  group.add(latticeLine);

  // Blocked cells as translucent red quads.
  const blockedPositions = [];
  const blockedNormals = [];
  const blockedIndices = [];
  let vertex = 0;
  const half = cellSize * 0.5;
  const pad = cellSize * 0.06;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (!grid.isBlockedCell(col, row)) continue;
      const { x, z } = grid.cellToWorld(col, row);
      const x0 = x - half + pad;
      const x1 = x + half - pad;
      const z0 = z - half + pad;
      const z1 = z + half - pad;
      blockedPositions.push(
        x0, y, z0,
        x1, y, z0,
        x1, y, z1,
        x0, y, z1,
      );
      for (let i = 0; i < 4; i += 1) blockedNormals.push(_up.x, _up.y, _up.z);
      blockedIndices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
      vertex += 4;
    }
  }
  if (blockedPositions.length) {
    const blockedGeom = new THREE.BufferGeometry();
    blockedGeom.setAttribute('position', new THREE.Float32BufferAttribute(blockedPositions, 3));
    blockedGeom.setAttribute('normal', new THREE.Float32BufferAttribute(blockedNormals, 3));
    blockedGeom.setIndex(blockedIndices);
    const blockedMesh = new THREE.Mesh(
      blockedGeom,
      new THREE.MeshBasicMaterial({
        color: 0xff4a3a,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    blockedMesh.frustumCulled = false;
    blockedMesh.userData.mapHide = true;
    group.add(blockedMesh);
  }

  // Outer bounds in brighter cyan.
  const borderGeom = new THREE.BufferGeometry();
  borderGeom.setAttribute('position', new THREE.Float32BufferAttribute([
    minX, y, minZ, maxX, y, minZ,
    maxX, y, minZ, maxX, y, maxZ,
    maxX, y, maxZ, minX, y, maxZ,
    minX, y, maxZ, minX, y, minZ,
  ], 3));
  const border = new THREE.LineSegments(
    borderGeom,
    new THREE.LineBasicMaterial({ color: 0x9ef0ff, transparent: true, opacity: 0.85, depthWrite: false }),
  );
  border.frustumCulled = false;
  border.userData.mapHide = true;
  group.add(border);

  const labels = buildCellLabels(grid, y);
  if (labels) group.add(labels);

  return group;
}

/**
 * Paint small `col,row` labels in the centre of blocked cells only.
 * @param {FlightNavGrid} grid
 * @param {number} altitude
 * @returns {THREE.Mesh | null}
 */
function buildCellLabels(grid, altitude) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const { minX, minZ, cellSize, cols, rows } = grid;
  const maxTex = 4096;
  const px = Math.max(12, Math.min(28, Math.floor(maxTex / Math.max(cols, rows, 1))));
  const canvas = document.createElement('canvas');
  canvas.width = cols * px;
  canvas.height = rows * px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const fontPx = Math.max(6, Math.floor(px * 0.22));
  ctx.font = `600 ${fontPx}px "Courier New", Courier, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, fontPx * 0.22);

  let labelled = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (!grid.isBlockedCell(col, row)) continue;
      const cx = (col + 0.5) * px;
      // Front of the plane faces down so labels read from the ground.
      // After that rotation, canvas top maps to maxZ.
      const cy = (rows - 1 - row + 0.5) * px;
      const label = `${col},${row}`;
      ctx.strokeStyle = 'rgba(6, 10, 16, 0.8)';
      ctx.strokeText(label, cx, cy);
      ctx.fillStyle = '#ffe8e4';
      ctx.fillText(label, cx, cy);
      labelled += 1;
    }
  }
  if (!labelled) return null;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const width = cols * cellSize;
  const depth = rows * cellSize;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  mesh.name = 'nav-grid-cell-labels';
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(minX + width * 0.5, altitude + 0.04, minZ + depth * 0.5);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.userData.mapHide = true;
  mesh.userData.designIgnore = true;
  return mesh;
}

function buildPathLine() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  const line = new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.95, depthWrite: false }),
  );
  line.name = 'nav-grid-path-track';
  line.frustumCulled = false;
  line.visible = false;
  line.userData.mapHide = true;
  return line;
}
