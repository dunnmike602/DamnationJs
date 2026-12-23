import * as THREE from 'three';
import { terrainHeight } from '../environment/terrainHeight.js';
import { REGIONS, regionCorners } from './regionCatalog.js';

const BORDER_COLOR = 0xffe14a;
const SAMPLE_METRES = 8;
const LIFT_METRES = 0.45;

/** @type {THREE.Scene | null} */
let scene = null;
/** @type {THREE.LineSegments | null} */
let lines = null;
let visible = false;

function sampleEdge(ax, az, bx, bz, positions) {
  const length = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(length / SAMPLE_METRES));
  for (let i = 0; i < steps; i += 1) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const x0 = ax + (bx - ax) * t0;
    const z0 = az + (bz - az) * t0;
    const x1 = ax + (bx - ax) * t1;
    const z1 = az + (bz - az) * t1;
    positions.push(
      x0, terrainHeight(x0, z0) + LIFT_METRES, z0,
      x1, terrainHeight(x1, z1) + LIFT_METRES, z1,
    );
  }
}

function buildLines() {
  const positions = [];
  for (const region of REGIONS) {
    const corners = regionCorners(region);
    for (let i = 0; i < corners.length; i += 1) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      sampleEdge(a.x, a.z, b.x, b.z, positions);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({
    color: BORDER_COLOR,
    depthTest: true,
    transparent: false,
  });
  const next = new THREE.LineSegments(geometry, material);
  next.name = 'region-borders';
  next.frustumCulled = false;
  next.renderOrder = 2;
  return next;
}

function clearLines() {
  if (!lines) return;
  lines.parent?.remove(lines);
  lines.geometry.dispose();
  lines.material.dispose();
  lines = null;
}

function sync() {
  if (!scene) return;
  if (!visible) {
    clearLines();
    return;
  }
  if (lines) return;
  lines = buildLines();
  scene.add(lines);
}

/**
 * Attach the debug border overlay to the live scene.
 * Borders stay absent until the Debug option is on.
 * @param {THREE.Scene} nextScene
 */
export function bindRegionBorders(nextScene) {
  clearLines();
  scene = nextScene ?? null;
  sync();
}

/**
 * @param {boolean} on
 */
export function setRegionBordersVisible(on) {
  visible = !!on;
  sync();
}

export function regionBordersVisible() {
  return visible && !!lines;
}

export function disposeRegionBorders() {
  clearLines();
  scene = null;
  visible = false;
}
