import * as THREE from 'three';
import { MAIN_ROAD_FILES, SURFACE_MAPS } from '../src/format.js';

async function hash(buffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function fetchTerrainTexture(name, data, report, load) {
  const road = report.files?.[MAIN_ROAD_FILES.mask];
  const spec = name === 'road' ? { file: MAIN_ROAD_FILES.mask, colorSpace: 'linear' } : SURFACE_MAPS[name];
  const size = data.surfaceMaps?.textures?.albedo?.width;
  const record = name === 'road' && road ? { file: spec.file, sha256: road.sha256, width: size, height: size }
    : data.surfaceMaps?.textures?.[name];
  if (!record || record.file !== spec.file || report.files?.[spec.file]?.sha256 !== record.sha256) {
    throw new Error(`The ${name} map has no matching validation record. Run npm run generate.`);
  }
  const buffer = await (await load(spec.file)).arrayBuffer();
  if (await hash(buffer) !== record.sha256) {
    throw new Error(`The ${name} map does not match the validation report. Run npm run generate.`);
  }
  const image = new Image();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }));
  try {
    image.src = url;
    await image.decode();
    if (image.naturalWidth !== record.width || image.naturalHeight !== record.height) {
      throw new Error(`The ${name} map has unexpected dimensions.`);
    }
    const texture = new THREE.Texture(image);
    texture.flipY = false;
    texture.colorSpace = spec.colorSpace === 'srgb' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function attachSurfaceControls(meshes, data, report, load, draw, anisotropy, onLayer) {
  const select = document.querySelector('#surface');
  const info = document.querySelector('#surface-info');
  const cache = new Map();
  const layers = new Map();
  const shape = new THREE.MeshStandardMaterial({ color: 0xb69b77, roughness: 0.95 });
  let lastView = 0;
  let displayed = 'shape';

  function getTexture(name) {
    if (!cache.has(name)) {
      cache.set(name, fetchTerrainTexture(name, data, report, load)
        .then((texture) => {
          texture.anisotropy = anisotropy;
          return texture;
        })
        .catch((error) => {
          cache.delete(name);
          throw error;
        }));
    }
    return cache.get(name);
  }

  async function showLayer(layer) {
    const ticket = ++lastView;
    info.textContent = layer === 'shape' || layers.has(layer) ? '' : 'Loading surface maps…';
    try {
      let material = layer === 'shape' ? shape : layers.get(layer);
      if (!material && layer === 'material') {
        const [map, normalMap, roughnessMap, aoMap] = await Promise.all(
          ['albedo', 'normal', 'roughness', 'ao'].map(getTexture),
        );
        if (ticket !== lastView) return;
        material = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, aoMap, aoMapIntensity: 0.75 });
      } else if (!material) {
        const map = await getTexture(layer);
        if (ticket !== lastView) return;
        material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
      }
      if (ticket !== lastView) return;
      layers.set(layer, material);
      for (const mesh of meshes) mesh.material = material;
      onLayer(layer);
      select.dataset.displayed = layer;
      displayed = layer;
      info.textContent = '';
      draw();
    } catch (error) {
      if (ticket !== lastView) return;
      select.value = displayed;
      info.textContent = error.message || 'This surface could not load.';
    }
  }

  select.value = 'material';
  select.addEventListener('change', () => showLayer(select.value));
  showLayer(select.value);
}
