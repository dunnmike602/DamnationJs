import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DesignCameraMovement } from '../DesignCameraMovement.js';

function setup() {
  const movement = new DesignCameraMovement();
  const camera = new PerspectiveCamera();
  camera.position.set(1, 5, 0);
  const target = new Vector3(1, 5, -12);
  return { movement, camera, target, step: (dt) => movement.update(dt, camera, target) };
}

describe('Design Mode keyboard camera movement', () => {
  it('starts slowly, accelerates with elapsed time and resets as soon as the keys are released', () => {
    const { movement, camera, target, step } = setup();
    movement.press('KeyW');
    expect(step(0.1)).toBe(true);
    expect(camera.position.z).toBeCloseTo(-0.255);
    step(1.9);
    expect(camera.position.z).toBeCloseTo(-26);
    step(0.1);
    expect(camera.position.z).toBeCloseTo(-28.4);
    expect(target.clone().sub(camera.position).toArray()).toEqual([0, 0, -12]);

    movement.release('KeyW');
    expect(step(0.1)).toBe(false);
    movement.press('KeyS');
    step(0.1);
    expect(camera.position.z).toBeCloseTo(-28.145);
  });

  it('moves on the horizontal plane relative to the camera and normalizes diagonal speed', () => {
    const { movement, camera, step } = setup();
    camera.rotation.set(-0.5, Math.PI / 2, 0, 'YXZ');
    const origin = camera.position.clone();
    movement.press('KeyW');
    movement.press('KeyD');
    step(0.1);
    const delta = camera.position.clone().sub(origin);
    expect(delta.x).toBeCloseTo(-0.255 / Math.SQRT2);
    expect(delta.z).toBeCloseTo(-0.255 / Math.SQRT2);
    expect(delta.y).toBe(0);
  });

  it('supports a top-down view and stops for opposite input or focus loss', () => {
    const { movement, camera, step } = setup();
    camera.rotation.x = -Math.PI / 2;
    movement.press('KeyD');
    movement.press('KeyA');
    expect(step(0.1)).toBe(false);
    movement.release('KeyD');
    expect(step(0.1)).toBe(true);
    expect(camera.position.x).toBeCloseTo(0.745);
    movement.clear();
    expect(step(0.1)).toBe(false);
  });
});
