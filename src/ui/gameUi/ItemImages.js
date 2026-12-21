import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ITEM_CATALOG } from '../../systems/ItemCatalog.js';

/** Cached 2D images, keyed by item ID. */
const images = new Map();
/** @type {Promise<Map<string, string>> | null} */
let pending = null;
const listeners = new Set();

export function getItemImage(id) {
  return images.get(id) ?? null;
}

export function onItemImagesReady(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Fraction of the image that remains empty around the model on each side. */
const ICON_MARGIN = 0.08;

/**
 * Put the camera where every corner of the model bounds is inside the view.
 * The model keeps a margin from each edge of the image.
 */
export function frameObject(object, camera) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const center = box.getCenter(new THREE.Vector3());
  const direction = new THREE.Vector3(1, 0.55, 1.2).normalize();

  const view = new THREE.Matrix4().lookAt(direction, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  const right = new THREE.Vector3().setFromMatrixColumn(view, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(view, 1);

  const verticalFov = THREE.MathUtils.degToRad(camera.fov);
  const tanY = Math.tan(verticalFov / 2) * (1 - 2 * ICON_MARGIN);
  const tanX = tanY * camera.aspect;

  let distance = 0;
  let nearest = Infinity;
  let farthest = -Infinity;
  const offset = new THREE.Vector3();
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        offset.set(x, y, z).sub(center);
        const towardCamera = offset.dot(direction);
        const horizontal = Math.abs(offset.dot(right));
        const vertical = Math.abs(offset.dot(up));
        distance = Math.max(
          distance,
          towardCamera + horizontal / tanX,
          towardCamera + vertical / tanY,
        );
        nearest = Math.min(nearest, towardCamera);
        farthest = Math.max(farthest, towardCamera);
      }
    }
  }
  const extent = Math.max(box.getSize(new THREE.Vector3()).length(), 0.001);
  distance = Math.max(distance, extent);

  camera.position.copy(center).addScaledVector(direction, distance);
  camera.near = Math.max(0.0001, (distance - farthest) * 0.5);
  camera.far = distance - nearest + extent;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

/**
 * Render each catalogue model once to a 2D image.
 * Later calls return the cached images.
 */
export function loadItemImages() {
  if (pending) return pending;
  pending = (async () => {
    if (typeof document === 'undefined') return images;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch {
      return images;
    }
    const width = 192;
    const height = 160;
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    const loader = new GLTFLoader();
    for (const definition of Object.values(ITEM_CATALOG)) {
      if (images.has(definition.id) || !definition.iconSource) continue;
      try {
        const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}${definition.iconSource}`);
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x443c30, 2.2));
        const key = new THREE.DirectionalLight(0xffffff, 2.4);
        key.position.set(3, 5, 4);
        scene.add(key);
        const fill = new THREE.DirectionalLight(0xd8e4ff, 1.1);
        fill.position.set(-4, 2, -3);
        scene.add(fill);
        scene.add(gltf.scene);
        const camera = new THREE.PerspectiveCamera(32, width / height, 0.01, 100);
        frameObject(gltf.scene, camera);
        renderer.render(scene, camera);
        images.set(definition.id, renderer.domElement.toDataURL('image/png'));
        scene.remove(gltf.scene);
      } catch (error) {
        console.warn(`Item image for ${definition.id} could not be created.`, error);
      }
    }
    renderer.dispose();
    renderer.forceContextLoss?.();
    for (const listener of listeners) listener();
    return images;
  })();
  return pending;
}
