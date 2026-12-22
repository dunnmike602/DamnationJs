import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fakeElement, installFakeDom } from '../../core/__tests__/helpers/fakeDom.js';
import { HUD } from '../HUD.js';

describe('HUD placeNotice', () => {
  beforeEach(() => {
    installFakeDom();
  });

  it('keeps status flashes fixed on screen when the truck is behind the camera', () => {
    const hud = Object.create(HUD.prototype);
    hud.notice = fakeElement();
    hud.notice.style.visibility = '';
    hud.notice.style.opacity = '';
    hud.notice.style.transform = '';
    hud.noticeWorld = null;
    hud.noticeStarted = performance.now();
    hud.noticeUntil = hud.noticeStarted + 450;
    hud.noticePoint = new THREE.Vector3();

    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 2, 10);
    camera.lookAt(0, 2, 20);
    camera.updateMatrixWorld(true);

    const truck = {
      object: new THREE.Object3D(),
      model: new THREE.Mesh(new THREE.BoxGeometry(2, 2, 4)),
    };
    truck.object.position.set(0, 1, -30);
    truck.model.position.copy(truck.object.position);

    // Previous behaviour projected the truck centre and hid the notice (z > 1).
    hud.placeNotice(truck, camera);
    expect(hud.notice.style.visibility).toBe('visible');
    expect(Number(hud.notice.style.opacity)).toBeGreaterThan(0);
    expect(hud.notice.style.left).toBe(`${window.innerWidth * 0.5}px`);
  });

  it('still hides world-anchored notices that are behind the camera', () => {
    const hud = Object.create(HUD.prototype);
    hud.notice = fakeElement();
    hud.notice.style.visibility = 'visible';
    hud.noticeWorld = { x: 0, y: 1, z: -40 };
    hud.noticeStarted = performance.now();
    hud.noticePoint = new THREE.Vector3();

    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 2, 10);
    camera.lookAt(0, 2, 20);
    camera.updateMatrixWorld(true);

    hud.placeNotice({ object: new THREE.Object3D() }, camera);
    expect(hud.notice.style.visibility).toBe('hidden');
  });
});
