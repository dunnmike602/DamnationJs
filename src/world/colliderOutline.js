import * as THREE from 'three';

const OUTLINE_COLOR = 0x39ff14;

/** @type {THREE.LineBasicMaterial | null} */
let sharedMaterial = null;
/** @type {Set<THREE.Object3D>} */
const outlines = new Set();
let visible = false;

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
  for (const line of outlines) line.visible = visible;
}

export function areColliderOutlinesVisible() {
  return visible;
}

/**
 * Wireframe box matching a cuboid collider record (debug).
 * @param {THREE.Object3D | null | undefined} group
 * @param {{
 *   position?: { x: number, y: number, z: number },
 *   size?: { x: number, y: number, z: number },
 *   rotationY?: number,
 *   quaternion?: { x: number, y: number, z: number, w: number } | THREE.Quaternion,
 * }} record
 * @param {number} [color]
 */
export function addColliderOutline(group, record, color = OUTLINE_COLOR) {
  if (!group?.isObject3D) return null;
  const position = record?.position;
  const size = record?.size;
  if (!position || !size) return null;
  if (!(size.x > 0) || !(size.y > 0) || !(size.z > 0)) return null;

  const box = new THREE.BoxGeometry(size.x, size.y, size.z);
  const edges = new THREE.EdgesGeometry(box);
  box.dispose();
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
 * Keep a dynamic outline aligned with a rigid body pose.
 * @param {THREE.Object3D | null | undefined} line
 * @param {{ x: number, y: number, z: number } | THREE.Vector3} position
 * @param {{ x: number, y: number, z: number, w: number } | THREE.Quaternion} [quaternion]
 */
export function updateColliderOutline(line, position, quaternion) {
  if (!line) return;
  line.position.set(position.x, position.y, position.z);
  if (quaternion) {
    line.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  }
}
