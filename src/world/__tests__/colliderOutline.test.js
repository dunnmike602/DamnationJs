import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addColliderOutline,
  colliderOutlineCounts,
  setColliderOutlinesVisible,
  updateColliderOutline,
} from '../colliderOutline.js';

const record = () => ({
  position: { x: 1, y: 2, z: 3 },
  size: { x: 1, y: 1, z: 1 },
  rotationY: 0,
});

describe('collider outlines', () => {
  beforeEach(() => setColliderOutlinesVisible(false));

  it('builds nothing while Show colliders is off', () => {
    const group = new THREE.Group();
    const before = colliderOutlineCounts().built;
    addColliderOutline(group, record());
    addColliderOutline(group, record());
    expect(group.children).toHaveLength(0);
    expect(colliderOutlineCounts().built).toBe(before);
    expect(colliderOutlineCounts().waiting).toBeGreaterThanOrEqual(2);
  });

  it('builds the waiting outlines when the option turns on', () => {
    const group = new THREE.Group();
    addColliderOutline(group, record());
    setColliderOutlinesVisible(true);
    expect(group.children).toHaveLength(1);
    expect(group.children[0].visible).toBe(true);
    expect(group.children[0].position.toArray()).toEqual([1, 2, 3]);
    setColliderOutlinesVisible(false);
    expect(group.children[0].visible).toBe(false);
  });

  it('builds at once while the option is on', () => {
    setColliderOutlinesVisible(true);
    const group = new THREE.Group();
    addColliderOutline(group, record());
    expect(group.children).toHaveLength(1);
  });

  it('moves a waiting outline after it is built', () => {
    const group = new THREE.Group();
    const handle = addColliderOutline(group, record());
    updateColliderOutline(handle, { x: 9, y: 9, z: 9 });
    setColliderOutlinesVisible(true);
    updateColliderOutline(handle, { x: 5, y: 6, z: 7 });
    expect(group.children[0].position.toArray()).toEqual([5, 6, 7]);
  });

  it('ignores an invalid record', () => {
    const group = new THREE.Group();
    expect(addColliderOutline(group, { position: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 1, z: 1 } })).toBeNull();
  });
});
