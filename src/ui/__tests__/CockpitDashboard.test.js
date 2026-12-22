import { BufferAttribute, Mesh, PlaneGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { dashboardPlane, dashboardScale, dashboardStretch } from '../CockpitDashboard.js';

describe('physical dashboard layout', () => {
  it('uses the screen geometry and UVs, without assuming its local plane or origin', () => {
    const geometry = new PlaneGeometry(4, 2).rotateX(Math.PI / 2).translate(3, 5, 7);
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array([
      0.1, 0.8, 0.7, 0.8, 0.1, 0.2, 0.7, 0.2,
    ]), 2));
    const { centre, x, y } = dashboardPlane(new Mesh(geometry));
    expect(centre.distanceTo(new Vector3(3, 5, 7))).toBeLessThan(1e-5);
    expect(x.length()).toBeCloseTo(4);
    expect(y.length()).toBeCloseTo(2);
    expect(x.dot(y)).toBeCloseTo(0);
    geometry.dispose();
  });

  it('does not project the dashboard onto a warped quad', () => {
    const geometry = new PlaneGeometry(4, 2);
    geometry.attributes.position.setZ(3, 0.5);
    expect(dashboardPlane(new Mesh(geometry))).toBeNull();
    expect(dashboardPlane(null)).toBeNull();
    geometry.dispose();
  });

  it('fits a panel uniformly inside a screen with a different aspect ratio', () => {
    expect(dashboardScale(528, 226, 508, 208)).toBe(1);
    const scale = dashboardScale(528, 180, 508, 208);
    expect(scale).toBeLessThan(1);
    expect(208 * scale).toBeCloseTo(164);
    expect(508 * scale).toBeLessThan(512);
  });

  it('stretches only the height so the dash fills a taller screen', () => {
    const fit = dashboardStretch(528, 247, 508, 173);
    expect(fit.scaleX).toBe(1);
    expect(173 * fit.scaleY).toBeCloseTo(231);
    expect(508 * fit.scaleX).toBeLessThan(512);
  });
});
