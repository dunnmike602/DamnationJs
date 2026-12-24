import {
  BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, SphereGeometry,
} from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { FortStandIn, STAND_IN_HIDE_METRES, STAND_IN_SHOW_METRES } from '../fortStandIn.js';

describe('distant version of the fort', () => {
  let standIn;
  let hall;
  let light;
  let triangles;
  const camera = new PerspectiveCamera(58);
  const at = (distance, fov = 58) => {
    camera.fov = fov;
    camera.position.set(10 + distance, 0, 0);
    standIn.update(camera);
    return standIn.far;
  };

  beforeAll(async () => {
    await MeshoptSimplifier.ready;
    const root = new Group();
    hall = new Mesh(new SphereGeometry(10, 96, 64), new MeshStandardMaterial({ color: 0xff0000 }));
    triangles = hall.geometry.index.count / 3;
    const bolt = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshStandardMaterial());
    bolt.position.set(0, 90, 0);
    const glass = new Mesh(new BoxGeometry(5, 5, 5), new MeshStandardMaterial({ transparent: true }));
    glass.position.set(0, 90, 0);
    light = new PointLight();
    root.add(hall, bolt, glass, light);
    standIn = new FortStandIn(new Group());
    standIn.start(root, MeshoptSimplifier);
    while (!standIn.work());
  });

  it('is one simple mesh without small or transparent parts', () => {
    expect(standIn.mesh.geometry.index.count / 3).toBeLessThan(triangles / 2);
    expect(standIn.mesh.geometry.index.count).toBeGreaterThan(30);
    expect(standIn.bounds.max.y).toBeLessThan(11);
    const { color } = standIn.mesh.geometry.attributes;
    expect([color.getX(0), color.getY(0), color.getZ(0)]).toEqual([1, 0, 0]);
  });

  it('replaces the models in the distance and leaves their lights and visible flags alone', () => {
    expect(at(STAND_IN_SHOW_METRES - 10)).toBe(false);
    expect(at(STAND_IN_SHOW_METRES + 10)).toBe(true);
    expect([hall.layers.mask, hall.visible, light.layers.mask, light.visible]).toEqual([0, true, 1, true]);
    expect(at(STAND_IN_HIDE_METRES + 10)).toBe(true);
    expect(at(STAND_IN_HIDE_METRES - 10)).toBe(false);
    expect(hall.layers.mask).toBe(1);
    expect(standIn.mesh.visible).toBe(false);
  });

  it('keeps the models for longer when the view is zoomed in, and always in Design Mode', () => {
    expect(at(STAND_IN_SHOW_METRES + 60, 32)).toBe(false);
    expect(at(STAND_IN_SHOW_METRES + 60)).toBe(true);
    standIn.setSuspended(true);
    expect(standIn.far).toBe(false);
    expect(at(900)).toBe(false);
    standIn.setSuspended(false);
    expect(at(900)).toBe(true);
  });
});
