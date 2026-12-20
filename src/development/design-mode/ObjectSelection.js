import { Box3, Matrix4, Object3D, Raycaster, Vector2 } from 'three';
import { designInstance, designObject } from './SceneBindings.js';

function excluded(object) {
  return object.userData.designIgnore || object.userData.colliderOutline
    || object.userData.mapHide || object.material?.visible === false;
}

function eachVisible(node, visit) {
  if (!node.visible || excluded(node)) return;
  visit(node);
  for (const child of node.children) eachVisible(child, visit);
}

function visibleMaterial(hit) {
  if (designInstance(hit.object, hit.instanceId)?.deleted) return false;
  const { material } = hit.object;
  const selected = Array.isArray(material) ? material[hit.face?.materialIndex ?? 0] : material;
  return selected?.visible !== false && !(selected?.transparent && selected.opacity <= 0);
}

export class ObjectPicker {
  constructor(scene) {
    this.scene = scene;
    this.ray = new Raycaster();
    this.pointer = new Vector2();
  }

  at(event, rect, camera, exactMesh = false) {
    const hit = this.intersect(event, rect, camera, false);
    return hit ? new ObjectSelection(hit, exactMesh) : null;
  }

  surfaceAt(event, rect, camera) {
    return this.intersect(event, rect, camera, true)?.point ?? null;
  }

  intersect(event, rect, camera, surfacesOnly) {
    if (!rect.width || !rect.height) return null;
    this.pointer.set((event.clientX - rect.left) * 2 / rect.width - 1,
      1 - (event.clientY - rect.top) * 2 / rect.height);
    if (Math.abs(this.pointer.x) > 1 || Math.abs(this.pointer.y) > 1) return null;
    this.scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    this.ray.near = camera.near;
    this.ray.far = camera.far;
    this.ray.layers.mask = camera.layers.mask;
    this.ray.setFromCamera(this.pointer, camera);
    const candidates = [];
    eachVisible(this.scene, (object) => {
      if (object.isMesh || (!surfacesOnly && (object.isSprite || object.isLine))) candidates.push(object);
    });
    return this.ray.intersectObjects(candidates, false).find(visibleMaterial) ?? null;
  }
}

function findRoot(object) {
  let assetRoot;
  for (let node = object; node?.parent; node = node.parent) {
    const binding = designObject(node);
    if (binding && !binding.exactOnly) return binding.redirect ?? node;
    if (!assetRoot && node.userData.designAsset) assetRoot = node;
  }
  return assetRoot ?? object;
}

function findExact(object) {
  for (let node = object; node?.parent; node = node.parent) {
    const binding = designObject(node);
    if (binding?.exactOnly) return node;
    if (binding || node.userData.designAsset) break;
  }
  return object;
}

function partWorldMatrix({ mesh, index }, out = new Matrix4()) {
  mesh.updateWorldMatrix(true, false);
  mesh.getMatrixAt(index, out);
  return out.premultiply(mesh.matrixWorld);
}

export class ObjectSelection {
  constructor(hit, exactMesh = false) {
    this.hit = hit;
    if (hit.instanceId !== undefined) {
      this.binding = designInstance(hit.object, hit.instanceId)
        ?? { parts: [{ mesh: hit.object, index: hit.instanceId }], asset: hit.object.userData.designAsset };
      this.target = null;
    } else {
      this.target = exactMesh ? findExact(hit.object) : findRoot(hit.object);
      this.binding = designObject(this.target);
    }
  }

  get name() { return this.binding?.name || this.target?.name || this.hit.object.name || this.hit.object.type; }

  matches(other) {
    if (!other) return false;
    if (this.target) return this.target === other.target;
    return this.binding === other.binding
      || (this.hit.object === other.hit.object && this.hit.instanceId === other.hit.instanceId);
  }

  covers(other) {
    if (this.matches(other)) return true;
    if (!this.target) return false;
    for (let node = other?.hit.object; node; node = node.parent) {
      if (node === this.target) return true;
    }
    return false;
  }

  attach() {
    if (this.target) return this.target;
    if (this.proxy) return this.proxy;
    const first = this.binding.parts[0];
    const parent = first.mesh.parent;
    const world = partWorldMatrix(first);
    if (this.binding.pivotFromFirst) world.multiply(this.binding.pivotFromFirst);
    const proxy = new Object3D();
    proxy.userData.designIgnore = true;
    world.premultiply(parent.matrixWorld.clone().invert()).decompose(proxy.position, proxy.quaternion, proxy.scale);
    parent.add(proxy);
    this.proxy = proxy;
    return proxy;
  }

  detach() {
    this.proxy?.removeFromParent();
    this.proxy = null;
  }

  begin() {
    const object = this.attach();
    object.updateWorldMatrix(true, false);
    return {
      world: object.matrixWorld.clone(),
      position: object.position.clone(),
      rotation: object.quaternion.clone(),
      scale: object.scale.clone(),
      parts: this.binding?.parts?.map((part) => ({ part, world: partWorldMatrix(part) })),
    };
  }

  applyParts(edit, delta) {
    if (!edit.parts) return;
    for (const { part, world } of edit.parts) {
      const { mesh, index } = part;
      const local = mesh.matrixWorld.clone().invert().multiply(delta).multiply(world);
      mesh.setMatrixAt(index, local);
      mesh.instanceMatrix.needsUpdate = true;
      // Recompute lazily before picking/rendering a moved instance outside the old batch.
      mesh.boundingSphere = null;
      mesh.boundingBox = null;
    }
  }

  bounds(out) {
    out.makeEmpty();
    const box = new Box3();
    const include = (object, matrix) => {
      const geometry = object.geometry;
      if (!geometry) return;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      out.union(box.copy(geometry.boundingBox).applyMatrix4(matrix));
    };
    if (this.binding?.parts) {
      for (const part of this.binding.parts) include(part.mesh, partWorldMatrix(part));
    } else {
      this.target.updateWorldMatrix(true, true);
      eachVisible(this.target, (object) => include(object, object.matrixWorld));
    }
    return out;
  }
}
