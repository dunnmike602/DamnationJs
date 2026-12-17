import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { showBothSides } from '../fortSableBlockout.js';

describe('showBothSides', () => {
  it('draws both faces of the material of every mesh in the model', () => {
    const shared = new THREE.MeshStandardMaterial();
    const first = new THREE.Mesh(new THREE.BufferGeometry(), shared);
    const second = new THREE.Mesh(new THREE.BufferGeometry(), [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]);
    const root = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(second);
    root.add(first, inner);

    showBothSides(root);

    expect(shared.side).toBe(THREE.DoubleSide);
    for (const material of second.material) expect(material.side).toBe(THREE.DoubleSide);
  });

  it('leaves objects without a mesh alone', () => {
    expect(() => showBothSides(new THREE.Group())).not.toThrow();
  });
});
