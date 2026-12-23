import { describe, expect, it } from 'vitest';
import { MapCamera } from './MapCamera.js';

describe('MapCamera frustum', () => {
  it('keeps a right-handed projection so front faces stay visible', () => {
    const mapCamera = new MapCamera({ halfExtent: 100, near: 1, far: 900 });
    mapCamera.setHalfExtent(80);
    mapCamera.setCenter(10, -20);
    mapCamera.camera.updateProjectionMatrix();

    expect(mapCamera.camera.left).toBeLessThan(mapCamera.camera.right);
    // Positive X scale keeps triangle winding, so FrontSide terrain is not culled.
    expect(mapCamera.camera.projectionMatrix.elements[0]).toBeGreaterThan(0);
  });

  it('looks down with north toward the top of the view', () => {
    const mapCamera = new MapCamera({ halfExtent: 100, near: 1, far: 900 });
    mapCamera.setCenter(0, 0);
    mapCamera.setOrientation('northUp');
    const north = mapCamera.camera.position.clone().set(0, 0, 40).project(mapCamera.camera);
    const south = mapCamera.camera.position.clone().set(0, 0, -40).project(mapCamera.camera);
    expect(north.y).toBeGreaterThan(south.y);
  });
});
