import { Box3, LoadingManager, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindDesignObject } from './SceneBindings.js';

const JSON_CHUNK = 0x4e4f534a;
const GLB_MAGIC = 0x46546c67;

function checkGlb(bytes) {
  const header = new DataView(bytes);
  if (header.byteLength < 20 || header.getUint32(0, true) !== GLB_MAGIC
    || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== header.byteLength
    || header.getUint32(16, true) !== JSON_CHUNK) {
    throw new Error('Select a valid glTF 2.0 binary (.glb) file.');
  }
  const jsonLength = header.getUint32(12, true);
  if (jsonLength > header.byteLength - 20) throw new Error('The GLB file is incomplete.');
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
  if ([...(manifest.buffers ?? []), ...(manifest.images ?? [])].some(({ uri }) => uri && !uri.startsWith('data:'))) {
    throw new Error('Export the GLB with its buffers and textures embedded, then import it again.');
  }
}

export async function readLocalGlb(file) {
  if (!file?.name?.toLowerCase().endsWith('.glb')) throw new Error('Select a .glb file.');
  const bytes = await file.arrayBuffer();
  checkGlb(bytes);
  const loading = new LoadingManager();
  loading.setURLModifier((url) => {
    if (/^(?:blob|data):/.test(url)) return url;
    throw new Error('The GLB refers to an external resource. Embed it before importing.');
  });
  return new GLTFLoader(loading).parseAsync(bytes, '');
}

function disposeGlb(gltf, detached = []) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const skeletons = new Set();
  const bitmaps = new Set();
  for (const scene of [...gltf.scenes, ...detached]) scene.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.skeleton) skeletons.add(object.skeleton);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material) materials.add(material);
    }
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) {
    if (texture.image?.close) bitmaps.add(texture.image);
    texture.dispose();
  }
  for (const bitmap of bitmaps) bitmap.close();
  for (const geometry of geometries) geometry.dispose();
  for (const skeleton of skeletons) skeleton.dispose();
}

export class GlbPlacement {
  constructor(scene, read = readLocalGlb) {
    this.scene = scene;
    this.read = read;
    this.revision = 0;
    this.placed = new Set();
    this.detachedParts = new Map();
  }

  async load(file) {
    this.cancel();
    const revision = this.revision;
    let gltf;
    try {
      gltf = await this.read(file);
      if (revision !== this.revision) {
        disposeGlb(gltf);
        return null;
      }
      const { scene: object } = gltf;
      const bounds = new Box3();
      const meshBounds = new Box3();
      object?.updateWorldMatrix(true, true);
      object?.traverseVisible((part) => {
        if (part.isMesh) bounds.union(meshBounds.setFromObject(part));
      });
      if (bounds.isEmpty() || ![...bounds.min, ...bounds.max].every(Number.isFinite)) {
        throw new Error('The GLB does not contain a visible mesh with valid dimensions.');
      }
      const base = bounds.getCenter(new Vector3()).setY(bounds.min.y);
      const offset = object.position.clone().sub(base);
      object.name ||= file.name.replace(/\.glb$/i, '');
      object.userData.designIgnore = true;
      object.visible = false;
      this.scene.add(object);
      this.preview = { gltf, object, fileName: file.name, offset };
      return this.preview;
    } catch (error) {
      if (gltf) disposeGlb(gltf);
      if (revision !== this.revision) return null;
      throw error;
    }
  }

  showAt(point) {
    if (!this.preview) return;
    const { object, offset } = this.preview;
    object.visible = !!point;
    if (point) object.position.copy(point).add(offset);
  }

  place(point) {
    if (!this.preview || !point) return null;
    this.showAt(point);
    const { gltf, object, fileName } = this.preview;
    this.preview = null;
    this.placed.add(gltf);
    delete object.userData.designIgnore;
    object.traverse((part) => {
      if (part.isMesh) part.castShadow = part.receiveShadow = true;
    });
    bindDesignObject(object, {
      type: 'Imported GLB', asset: fileName,
      properties: { source: 'Local file', fileName, sessionOnly: true },
    });
    return object;
  }

  cancel() {
    this.revision += 1;
    if (!this.preview) return;
    const { gltf, object } = this.preview;
    this.preview = null;
    object.removeFromParent();
    disposeGlb(gltf);
  }

  remove(object) {
    for (const gltf of this.placed) {
      for (let part = object; part; part = part.parent) {
        if (part !== gltf.scene) continue;
        if (part === object) {
          this.release(gltf);
        } else {
          // Other parts in the same file may share these resources.
          const detached = this.detachedParts.get(gltf) ?? [];
          detached.push(object);
          this.detachedParts.set(gltf, detached);
          object.removeFromParent();
        }
        return true;
      }
    }
    return false;
  }

  release(gltf) {
    gltf.scene.removeFromParent();
    disposeGlb(gltf, this.detachedParts.get(gltf));
    this.detachedParts.delete(gltf);
    this.placed.delete(gltf);
  }

  dispose() {
    this.cancel();
    for (const gltf of this.placed) this.release(gltf);
  }
}
