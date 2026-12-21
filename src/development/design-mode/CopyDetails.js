import { Box3, Euler, Quaternion, Vector3, MathUtils } from 'three';
import { designObject } from './SceneBindings.js';

const tuple = (v) => ({ x: v.x, y: v.y, z: v.z });
const reference = (url) => (typeof url === 'string' && !/^(?:blob|data):/.test(url) ? url : undefined);

function nodePath(node) {
  const path = [];
  for (; node?.parent; node = node.parent) {
    const name = node.name || node.type;
    const siblings = node.parent.children.filter((child) => (child.name || child.type) === name);
    path.unshift(siblings.length > 1 ? `${name}[${siblings.indexOf(node)}]` : name);
  }
  return path.join('/');
}

function properties(value, level = 0) {
  if (value == null || ['boolean', 'string', 'number'].includes(typeof value)) return value;
  if (level > 4 || typeof value !== 'object') return undefined;
  if (value.isVector3 || value.isQuaternion || value.isEuler) return value.toArray();
  if (Array.isArray(value)) return value.length <= 64
    ? value.map((child) => properties(child, level + 1)) : undefined;
  if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
  const entries = Object.entries(value).flatMap(([name, child]) => {
    if (name.startsWith('design')) return [];
    const clean = properties(child, level + 1);
    return clean === undefined ? [] : [[name, clean]];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function assetFor(node) {
  for (let cursor = node; cursor; cursor = cursor.parent) {
    const asset = designObject(cursor)?.asset || cursor.userData.designAsset;
    if (asset) return { reference: asset, root: nodePath(cursor), node: nodePath(node) };
  }
  return null;
}

function transform(position, rotation, scale, order) {
  const angles = new Euler().setFromQuaternion(rotation, order);
  return {
    position: tuple(position),
    rotationDegrees: {
      x: MathUtils.radToDeg(angles.x), y: MathUtils.radToDeg(angles.y), z: MathUtils.radToDeg(angles.z), order,
    },
    quaternion: { ...tuple(rotation), w: rotation.w },
    scale: tuple(scale),
  };
}

function materialsFor(selection) {
  const found = new Map();
  function collect(node) {
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of materials) {
      if (!mat || found.has(mat.uuid)) continue;
      const textures = {};
      for (const [slot, texture] of Object.entries(mat)) {
        if (!texture?.isTexture) continue;
        const source = reference(texture.userData.designAsset || texture.image?.currentSrc || texture.image?.src);
        textures[slot] = { name: texture.name || null, source: source ?? null, embeddedInModel: !source ? !!assetFor(node) : undefined };
      }
      found.set(mat.uuid, {
        name: mat.name || null, type: mat.type, firstUsedBy: nodePath(node),
        color: mat.color ? `#${mat.color.getHexString()}` : undefined,
        emissive: mat.emissive ? `#${mat.emissive.getHexString()}` : undefined,
        emissiveIntensity: mat.emissiveIntensity, opacity: mat.opacity, transparent: mat.transparent,
        alphaTest: mat.alphaTest, roughness: mat.roughness, metalness: mat.metalness,
        side: mat.side, textures,
      });
    }
  }
  if (selection.target) selection.target.traverse(collect);
  else for (const { mesh } of selection.binding.parts) collect(mesh);
  return [...found.values()];
}

export function copyDetailsText(selection) {
  const object = selection.attach();
  object.updateWorldMatrix(true, false);
  const position = new Vector3();
  const rotation = new Quaternion();
  const scale = new Vector3();
  object.matrixWorld.decompose(position, rotation, scale);
  rotation.normalize();
  const source = selection.target ?? selection.hit.object;
  const binding = selection.binding;
  const instance = selection.target ? undefined : selection.hit.instanceId;
  let visible = true;
  for (let node = source; node; node = node.parent) visible &&= node.visible;
  const path = nodePath(source);
  const sourceProperties = properties(binding?.properties);
  let initialPlacement;
  if (sourceProperties?.position && sourceProperties?.size && sourceProperties?.id) {
    initialPlacement = sourceProperties;
    delete sourceProperties.placement;
  }
  const placementMetadata = initialPlacement
    ? undefined
    : sourceProperties?.placement ?? sourceProperties;
  const bounds = selection.bounds(new Box3());
  const currentBounds = bounds.isEmpty() ? null : {
    min: tuple(bounds.min),
    max: tuple(bounds.max),
    center: tuple(bounds.getCenter(new Vector3())),
    size: tuple(bounds.getSize(new Vector3())),
  };
  const result = {
    name: selection.name,
    id: binding?.id ?? `${path}${instance === undefined ? '' : `#${instance}`}`,
    runtimeId: `${source.uuid}${instance === undefined ? '' : `#${instance}`}`,
    type: binding?.type ?? (instance === undefined ? source.type : 'Mesh instance'),
    scenePath: path,
    parent: source.parent ? { name: source.parent.name || source.parent.type, path: nodePath(source.parent) } : null,
    asset: binding?.asset ? { reference: binding.asset, node: path } : assetFor(source),
    instanceIndex: instance,
    world: {
      ...transform(position, rotation, scale, object.rotation.order),
      matrixColumnMajor: object.matrixWorld.toArray(),
    },
    local: transform(object.position, object.quaternion, object.scale, object.rotation.order),
    visible: source.visible,
    effectivelyVisible: visible,
    properties: {
      castShadow: source.castShadow, receiveShadow: source.receiveShadow, renderOrder: source.renderOrder,
      layerMask: source.layers.mask,
      geometry: source.geometry?.type,
      geometryParameters: properties(source.geometry?.parameters),
      sceneMetadata: properties(source.userData),
      ...(initialPlacement ? { initialPlacement } : {}),
      ...(placementMetadata ? { placement: placementMetadata } : {}),
      physics: binding?.rigidBody ? 'rigid body' : binding?.colliders?.length ? 'colliders' : undefined,
    },
    currentBounds,
    materials: materialsFor(selection),
  };
  return `OBJECT CONFIGURATION\n\n${JSON.stringify(result, null, 2)}\n\nInstruction:\n`
    + 'Locate or recreate this object using its scene path and asset reference. Apply the local transform under the listed parent, '
    + 'or use the exact world matrix for a world-space placement. Preserve the listed materials and object properties.\n'
    + 'The world and local transforms, the scale, and currentBounds describe the object after Design Mode edits. '
    + 'initialPlacement is the authored layout from before those edits. Do not use initialPlacement as the current position.\n';
}
