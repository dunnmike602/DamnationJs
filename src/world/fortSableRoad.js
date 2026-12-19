import { Group } from 'three';
import { loadGlb } from '../core/glbCache.js';
import { sableAssetUrl } from '../environment/sableAssetUrls.js';

export const fortSableRoadUrls = ['sable_main_road.glb', 'sable_secondary_roads.glb', 'sable_tracks.glb']
  .map(sableAssetUrl);

export async function loadFortSableRoads() {
  const group = new Group();
  group.name = 'fort-sable-roads';
  const roads = await Promise.all(fortSableRoadUrls.map(loadGlb));
  for (const { scene } of roads) {
    scene.traverse((object) => {
      if (!object.isMesh) return;
      object.receiveShadow = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        material.polygonOffset = true;
        material.polygonOffsetFactor = -1;
        material.polygonOffsetUnits = -2;
      }
    });
    group.add(scene);
  }
  return group;
}
