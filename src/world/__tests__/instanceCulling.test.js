import { BoxGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { InstanceCuller } from '../instanceCulling.js';

function setup() {
  const group = new Group();
  const mesh = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial(), 3);
  [0, 60, 500].forEach((x, i) => mesh.setMatrixAt(i, new Matrix4().makeTranslation(x, 0, 0)));
  mesh.computeBoundingSphere();
  group.add(mesh);
  const culler = new InstanceCuller();
  culler.add(mesh, { ratio: 300, farGeometry: new BoxGeometry(), farRatio: 40 });
  return { culler, mesh, far: group.children[1] };
}

const xOf = (mesh, i) => mesh.instanceMatrix.array[i * 16 + 12];

describe('instance culling', () => {
  it('draws near instances in full, farther ones simply, and leaves out the rest', () => {
    const { culler, mesh, far } = setup();
    culler.update({ x: 0, y: 0, z: 0 });
    expect([mesh.count, xOf(mesh, 0)]).toEqual([1, 0]);
    expect([far.count, xOf(far, 0)]).toEqual([1, 60]);
    culler.update({ x: 500, y: 0, z: 0 });
    expect([mesh.count, xOf(mesh, 0)]).toEqual([1, 500]);
    expect(far.visible).toBe(false);
  });

  it('gives Design Mode the full list in its first order and keeps its edits', () => {
    const { culler, mesh, far } = setup();
    culler.update({ x: 500, y: 0, z: 0 });
    culler.setSuspended(true);
    expect(mesh.count).toBe(3);
    expect(far.visible).toBe(false);
    expect([0, 1, 2].map((i) => xOf(mesh, i))).toEqual([0, 60, 500]);
    mesh.setMatrixAt(1, new Matrix4().makeTranslation(10, 0, 0));
    culler.setSuspended(false);
    culler.update({ x: 0, y: 0, z: 0 });
    expect(mesh.count).toBe(2);
    expect(xOf(mesh, 1)).toBe(10);
  });
});
