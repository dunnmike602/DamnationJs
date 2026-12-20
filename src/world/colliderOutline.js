import * as THREE from 'three';

const OUTLINE_COLOR = 0x39ff14;

/** @type {THREE.LineBasicMaterial | null} */
let sharedMaterial = null;
/** @type {Set<THREE.Object3D>} */
const outlines = new Set();
let visible = false;

/**
 * Outlines that were requested while Show colliders was off. They are built only when the
 * option turns on, so the option costs nothing while it is off. The map holds the owners
 * weakly, so a chunk that unloads is not kept alive by its outline requests.
 * @typedef {{ line: THREE.Object3D | null, cancelled?: boolean }} OutlineHandle
 * @typedef {{ record: object, color: number, handle: OutlineHandle }} PendingOutline
 * @type {Set<WeakRef<THREE.Object3D>>}
 */
const pendingOwners = new Set();
/** @type {WeakMap<THREE.Object3D, PendingOutline[]>} */
const pendingByOwner = new WeakMap();

function outlineMaterial() {
  if (!sharedMaterial) {
    sharedMaterial = new THREE.LineBasicMaterial({
      color: OUTLINE_COLOR,
      depthTest: true,
      transparent: true,
      opacity: 0.9,
    });
  }
  return sharedMaterial;
}

/**
 * @param {boolean} on
 */
export function setColliderOutlinesVisible(on) {
  visible = !!on;
  if (visible) buildPendingOutlines();
  for (const line of outlines) line.visible = visible;
}

export function areColliderOutlinesVisible() {
  return visible;
}

/**
 * Number of outline objects that exist (built), and requests that wait for the option.
 * Used by tests and diagnostics.
 */
export function colliderOutlineCounts() {
  let waiting = 0;
  for (const ref of pendingOwners) {
    const owner = ref.deref();
    if (owner) waiting += pendingByOwner.get(owner)?.filter(({ handle }) => !handle.cancelled).length ?? 0;
  }
  return { built: outlines.size, waiting };
}

function buildPendingOutlines() {
  for (const ref of pendingOwners) {
    const owner = ref.deref();
    const list = owner ? pendingByOwner.get(owner) : null;
    if (owner && list) {
      for (const entry of list) {
        if (!entry.handle.cancelled) entry.handle.line = buildOutline(owner, entry.record, entry.color);
      }
      pendingByOwner.delete(owner);
    }
  }
  pendingOwners.clear();
}

/**
 * @param {THREE.Object3D} group
 * @param {{
 *   position?: { x: number, y: number, z: number },
 *   size?: { x: number, y: number, z: number },
 *   mesh?: { vertices: Float32Array, indices: Uint32Array },
 *   rotationY?: number,
 *   quaternion?: { x: number, y: number, z: number, w: number } | THREE.Quaternion,
 * }} record
 * @param {number} color
 */
function buildOutline(group, record, color) {
  const { position, size, mesh } = record;
  const geometry = mesh
    ? new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(mesh.vertices, 3))
      .setIndex(new THREE.BufferAttribute(mesh.indices, 1))
    : new THREE.BoxGeometry(size.x, size.y, size.z);
  const edges = new THREE.EdgesGeometry(geometry, mesh ? 20 : 1);
  geometry.dispose();
  const material = color === OUTLINE_COLOR
    ? outlineMaterial()
    : new THREE.LineBasicMaterial({
      color,
      depthTest: true,
      transparent: true,
      opacity: 0.9,
    });
  const line = new THREE.LineSegments(edges, material);
  line.position.set(position.x, position.y, position.z);
  if (record.quaternion) {
    const q = record.quaternion;
    line.quaternion.set(q.x, q.y, q.z, q.w);
  } else {
    line.rotation.y = record.rotationY || 0;
  }
  line.name = 'collider-outline';
  line.userData.colliderOutline = true;
  line.frustumCulled = false;
  line.visible = visible;
  group.add(line);
  outlines.add(line);
  line.addEventListener?.('removed', () => outlines.delete(line));
  return line;
}

/**
 * Outline matching a cuboid or a triangle mesh collider (debug).
 * While Show colliders is off nothing is built. The returned handle then waits, and
 * `updateColliderOutline` accepts it. The line is built when the option turns on.
 * @param {THREE.Object3D | null | undefined} group
 * @param {{
 *   position?: { x: number, y: number, z: number },
 *   size?: { x: number, y: number, z: number },
 *   mesh?: { vertices: Float32Array, indices: Uint32Array },
 *   rotationY?: number,
 *   quaternion?: { x: number, y: number, z: number, w: number } | THREE.Quaternion,
 * }} record
 * @param {number} [color]
 * @returns {THREE.Object3D | OutlineHandle | null}
 */
export function addColliderOutline(group, record, color = OUTLINE_COLOR) {
  if (!group?.isObject3D) return null;
  const position = record?.position;
  const size = record?.size;
  const mesh = record?.mesh;
  if (!position || (!mesh && !(size?.x > 0 && size.y > 0 && size.z > 0))) return null;

  if (visible) return buildOutline(group, record, color);

  // Keep a copy of the pose. The caller may reuse the objects it passed in.
  const saved = {
    position: { x: position.x, y: position.y, z: position.z },
    size: size ? { x: size.x, y: size.y, z: size.z } : undefined,
    mesh,
    rotationY: record.rotationY,
    quaternion: record.quaternion
      ? { x: record.quaternion.x, y: record.quaternion.y, z: record.quaternion.z, w: record.quaternion.w }
      : undefined,
  };
  const handle = { line: null };
  let list = pendingByOwner.get(group);
  if (!list) {
    list = [];
    pendingByOwner.set(group, list);
    // Drop references to chunks that were unloaded and collected.
    if (pendingOwners.size >= 256) {
      for (const ref of pendingOwners) if (!ref.deref()) pendingOwners.delete(ref);
    }
    pendingOwners.add(new WeakRef(group));
  }
  list.push({ record: saved, color, handle });
  return handle;
}

/** Remove the debug line, or cancel its pending creation. */
export function removeColliderOutline(outline) {
  if (!outline) return;
  const line = outline.isObject3D ? outline : outline.line;
  if (!outline.isObject3D) {
    outline.cancelled = true;
    outline.line = null;
  }
  if (!line) return;
  line.removeFromParent();
  line.geometry.dispose();
  if (line.material !== sharedMaterial) line.material.dispose();
}

/**
 * Keep a dynamic outline aligned with a rigid body pose.
 * @param {THREE.Object3D | OutlineHandle | null | undefined} outline
 * @param {{ x: number, y: number, z: number } | THREE.Vector3} position
 * @param {{ x: number, y: number, z: number, w: number } | THREE.Quaternion} [quaternion]
 */
export function updateColliderOutline(outline, position, quaternion) {
  if (!outline) return;
  // A waiting handle has no line until the option turns on. The line is built from the
  // saved start pose, and the next update moves it.
  const line = /** @type {THREE.Object3D | null} */ (outline.isObject3D ? outline : outline.line);
  if (!line) return;
  line.position.set(position.x, position.y, position.z);
  if (quaternion) {
    line.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  }
}
