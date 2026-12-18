import { Group } from 'three';
import { loadGlb } from '../core/glbCache.js';
import mainRoadUrl from '../environment/assets/sable_main_road.glb?url';
import secondaryRoadUrl from '../environment/assets/sable_secondary_roads.glb?url';
import tracksUrl from '../environment/assets/sable_tracks.glb?url';

export const fortSableRoadUrls = [mainRoadUrl, secondaryRoadUrl, tracksUrl];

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
