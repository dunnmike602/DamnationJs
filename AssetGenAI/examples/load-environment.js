import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Copy the entire environment directory into your game's public assets.
// Example: const { group, heights, sampleHeight } = await loadEnvironment('/assets/SABLE_001/');
//          scene.add(group);
export async function loadEnvironment(directory) {
  const root = new URL(directory.endsWith('/') ? directory : `${directory}/`, document.baseURI);
  const url = (file) => new URL(file, root).href;
  async function fetchAsset(file) {
    const response = await fetch(url(file));
    if (!response.ok) throw new Error(`Could not load ${file} (${response.status}).`);
    return response;
  }
  const manifest = await (await fetchAsset('data/terrain_manifest.json')).json();
  const generated = new Set(manifest.assets.filter((asset) => asset.status === 'generated').map((asset) => asset.path));
  const gltf = new GLTFLoader();
  const image = new THREE.TextureLoader();
  const group = new THREE.Group();
  group.name = manifest.environmentId;
  const files = ['terrain/terrain.glb', 'roads/main_roads.glb', 'roads/secondary_roads.glb', 'roads/tracks.glb']
    .filter((file) => generated.has(file));
  const [models, textures, buffer] = await Promise.all([
    Promise.all(files.map((file) => gltf.loadAsync(url(file)))),
    Promise.all(['albedo', 'normal', 'roughness', 'ao'].map(async (key) => {
      const texture = await image.loadAsync(url(`textures/terrain_${key}.png`));
      texture.flipY = false;
      texture.colorSpace = key === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.needsUpdate = true;
      return texture;
    })),
    fetchAsset('terrain/heightmap.bin').then((r) => r.arrayBuffer()),
  ]);
  const [map, normalMap, roughnessMap, aoMap] = textures;
  const groundMaterial = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, aoMap });
  for (const [i, { scene }] of models.entries()) {
    scene.traverse((object) => {
      if (!object.isMesh) return;
      object.receiveShadow = true;
      if (files[i] === 'terrain/terrain.glb') {
        object.material.dispose();
        object.material = groundMaterial;
        object.castShadow = true;
      } else {
        object.material.polygonOffset = true;
        object.material.polygonOffsetFactor = -1;
        object.material.polygonOffsetUnits = -2;
      }
    });
    group.add(scene);
  }
  if (generated.has('rocks/rock_placement.json')) {
    const { models: rockModels, placements } = await (await fetchAsset('rocks/rock_placement.json')).json();
    const transform = new THREE.Object3D();
    await Promise.all(rockModels.map(async ({ id, file }) => {
      const instances = placements.filter((record) => record.model === id);
      if (!instances.length) return;
      const { scene } = await gltf.loadAsync(url(file));
      const mesh = scene.getObjectByName(id);
      const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, instances.length);
      batch.castShadow = batch.receiveShadow = true;
      for (const [index, p] of instances.entries()) {
        transform.position.set(p.x, p.y, p.z);
        transform.rotation.y = p.yaw;
        transform.scale.setScalar(p.scale);
        transform.updateMatrix();
        batch.setMatrixAt(index, transform.matrix);
      }
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      group.add(batch);
    }));
  }
  const size = manifest.settings.terrain.resolution;
  if (buffer.byteLength !== size * size * 4) throw new Error('Invalid heightmap size.');
  const data = new DataView(buffer);
  const heights = Float32Array.from({ length: size * size }, (_, i) => data.getFloat32(i * 4, true));
  const sampleHeight = (column, row) => heights[row * size + column];
  return { group, manifest, heights, sampleHeight };
}
