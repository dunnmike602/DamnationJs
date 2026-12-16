import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PART_CULL_RATIO, PartCuller } from '../partCulling.js';

/** Sphere mesh of the given radius at x. */
function ball(radius, x) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 6, 4), new THREE.MeshBasicMaterial());
  mesh.position.set(x, 0, 0);
  return mesh;
}

const at = (x) => ({ x, y: 0, z: 0 });

describe('PartCuller', () => {
  it('hides a small mesh beyond radius times ratio and keeps a large one', () => {
    const root = new THREE.Group();
    const small = ball(0.1, 0);
    const large = ball(2, 0);
    root.add(small, large);
    const culler = new PartCuller();
    expect(culler.add(root)).toBe(2);

    // Small hides beyond 0.1 * 400 = 40 m. Large hides beyond 800 m.
    culler.update(at(-30));
    expect(small.visible).toBe(true);
    culler.update(at(-60));
    expect(small.visible).toBe(false);
    expect(large.visible).toBe(true);
    expect(culler.hiddenCount).toBe(1);
  });

  it('shows the mesh again when the camera comes back', () => {
    const root = new THREE.Group();
    const small = ball(0.1, 0);
    root.add(small);
    const culler = new PartCuller();
    culler.add(root);
    culler.update(at(-60));
    expect(small.visible).toBe(false);
    culler.update(at(-10));
    expect(small.visible).toBe(true);
    expect(culler.hiddenCount).toBe(0);
  });

  it('does not test again until the camera has moved', () => {
    const root = new THREE.Group();
    root.add(ball(0.1, 0));
    const culler = new PartCuller();
    culler.add(root);
    expect(culler.update(at(-10))).toBe(true);
    expect(culler.update(at(-10.2))).toBe(false);
    expect(culler.update(at(-12))).toBe(true);
  });

  it('uses a shorter distance on the low tier', () => {
    const root = new THREE.Group();
    const small = ball(0.1, 0);
    root.add(small);
    const culler = new PartCuller();
    culler.add(root);
    culler.update(at(-30));
    expect(small.visible).toBe(true);
    culler.setTier('low');
    culler.update(at(-30));
    // 0.1 * 150 = 15 m.
    expect(small.visible).toBe(false);
    expect(PART_CULL_RATIO.low).toBeLessThan(PART_CULL_RATIO.normal);
  });

  it('skips meshes that the filter rejects', () => {
    const root = new THREE.Group();
    const kept = ball(0.1, 0);
    const skipped = ball(0.1, 0);
    skipped.name = 'switch';
    root.add(kept, skipped);
    const culler = new PartCuller();
    expect(culler.add(root, (mesh) => mesh.name !== 'switch')).toBe(1);
    culler.update(at(-100));
    expect(kept.visible).toBe(false);
    expect(skipped.visible).toBe(true);
  });

  it('shows every hidden mesh when it is turned off', () => {
    const root = new THREE.Group();
    const small = ball(0.1, 0);
    root.add(small);
    const culler = new PartCuller();
    culler.add(root);
    culler.update(at(-100));
    culler.setEnabled(false);
    expect(small.visible).toBe(true);
    expect(culler.update(at(-100))).toBe(false);
  });

  it('does not show a mesh that another system hid', () => {
    const root = new THREE.Group();
    const small = ball(0.1, 0);
    root.add(small);
    const culler = new PartCuller();
    culler.add(root);
    small.visible = false;
    culler.update(at(-10));
    expect(small.visible).toBe(false);
  });
});
