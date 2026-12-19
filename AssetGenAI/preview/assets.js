import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export async function digestOf(buffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadAssets(data, report, load) {
  const loader = new GLTFLoader();
  async function verified(file) {
    const bytes = await (await load(file)).arrayBuffer();
    const record = report.files?.[file];
    if (record?.bytes !== bytes.byteLength || await digestOf(bytes) !== record.sha256) {
      throw new Error(`${file} does not match the validation report. Run npm run generate.`);
    }
    return bytes;
  }
  const model = async (file) => (await loader.parseAsync(await verified(file), '')).scene;
  const roadFiles = data.roadFiles ?? [];
  const [terrain, roadScenes, rockData, scrub] = await Promise.all([
    model('terrain/terrain.glb'),
    Promise.all(roadFiles.map(model)),
    data.rocks ? verified(data.rocks).then((bytes) => JSON.parse(new TextDecoder().decode(bytes))) : null,
    data.vegetation ? verified(data.vegetation).then((bytes) => JSON.parse(new TextDecoder().decode(bytes))) : null,
  ]);
  terrain.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
  });
  const roads = new THREE.Group();
  for (const scene of roadScenes) roads.add(scene);
  if (data.mainRoad?.material.wornTarmac) {
    const material = roads.getObjectByName('main-road')?.material;
    if (!material?.map?.image || !material.normalMap?.image || material.alphaTest !== 0.5) {
      throw new Error('The main-road tarmac textures did not load.');
    }
  }
  roads.traverse((child) => {
    if (!child.isMesh) return;
    child.receiveShadow = true;
    child.material.polygonOffset = true;
    child.material.polygonOffsetFactor = -1;
    child.material.polygonOffsetUnits = -2;
  });
  const rocks = new THREE.Group();
  if (rockData) {
    const transform = new THREE.Object3D();
    const models = await Promise.all(rockData.models.map(({ file }) => model(file)));
    for (const [i, { id }] of rockData.models.entries()) {
      const placements = rockData.placements.filter((p) => p.model === id);
      if (!placements.length) continue;
      const mesh = models[i].getObjectByName(id);
      const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
      batch.name = id;
      batch.castShadow = true;
      batch.receiveShadow = true;
      for (const [j, p] of placements.entries()) {
        transform.position.set(p.x, p.y, p.z);
        transform.rotation.y = p.yaw;
        transform.scale.setScalar(p.scale);
        transform.updateMatrix();
        batch.setMatrixAt(j, transform.matrix);
      }
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      rocks.add(batch);
    }
  }
  return { terrain, roads, rocks, scrub, rockCount: rockData?.placements.length ?? 0, roadCount: roadFiles.length };
}
