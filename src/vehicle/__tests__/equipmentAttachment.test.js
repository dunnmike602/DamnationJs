import { readFile } from 'node:fs/promises';
import { Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  ensureHellhoundSockets,
  placeMountAtSocket,
  prepareHellhoundExterior,
} from '../hellhoundExterior.js';

async function loadModel(path) {
  const bytes = await readFile(new URL(`../../../public/models/${path}`, import.meta.url));
  const loader = new GLTFLoader().register(() => ({
    name: 'node-test-texture',
    async loadTexture() { return new Texture(); },
  }));
  return (await loader.parseAsync(Uint8Array.from(bytes).buffer, '')).scene;
}

describe('Hellhound equipment attachment', () => {
  it('has the four attachment points and places equipment at the selected point', async () => {
    const [model, gun, searchlight] = await Promise.all([
      loadModel('truck/Hellhound/BaseModel.glb'),
      loadModel('truck/Guns/gun1.glb'),
      loadModel('equipment/spotlight1.glb'),
    ]);
    ensureHellhoundSockets(model);
    for (const name of ['WEAPON_1', 'WEAPON_2', 'EQUIP_1', 'EQUIP_2']) {
      expect(model.getObjectByName(name), name).toBeTruthy();
    }
    const fit = prepareHellhoundExterior(model, gun, searchlight, 2.5);
    model.updateMatrixWorld(true);

    const start = fit.gunMount.position.clone();
    const weapon1 = model.worldToLocal(model.getObjectByName('WEAPON_1').getWorldPosition(new Vector3()));
    const weapon2 = model.worldToLocal(model.getObjectByName('WEAPON_2').getWorldPosition(new Vector3()));
    expect(placeMountAtSocket(model, fit.gunMount, 'WEAPON_1', 'WEAPON_2')).toBe(true);
    const expected = start.clone().add(weapon2.clone().sub(weapon1));
    expect(fit.gunMount.position.distanceTo(expected)).toBeLessThan(1e-6);

    expect(placeMountAtSocket(model, fit.gunMount, 'WEAPON_1', 'WEAPON_1')).toBe(true);
    expect(fit.gunMount.position.distanceTo(start)).toBeLessThan(1e-6);

    const lightStart = fit.searchlightMount.position.clone();
    const equip1 = model.worldToLocal(model.getObjectByName('EQUIP_1').getWorldPosition(new Vector3()));
    const equip2 = model.worldToLocal(model.getObjectByName('EQUIP_2').getWorldPosition(new Vector3()));
    expect(placeMountAtSocket(model, fit.searchlightMount, 'EQUIP_1', 'EQUIP_2')).toBe(true);
    expect(fit.searchlightMount.position.distanceTo(lightStart.clone().add(equip2.clone().sub(equip1)))).toBeLessThan(1e-6);
  }, 30000);
});
