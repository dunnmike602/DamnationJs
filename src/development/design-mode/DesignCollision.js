import { Matrix4, Quaternion, Vector3 } from 'three';
import { bodyColliders } from './SceneBindings.js';

const UNIT = new Vector3(1, 1, 1);
const EPS = 1e-6;

function pose(entity) {
  const { x, y, z, w } = entity.rotation();
  const { x: px, y: py, z: pz } = entity.translation();
  return new Matrix4().compose(new Vector3(px, py, pz), new Quaternion(x, y, z, w), UNIT);
}

function transformedVertices(source, matrix) {
  const output = new Float32Array(source.length);
  const point = new Vector3();
  for (let i = 0; i < source.length; i += 3) {
    point.fromArray(source, i).applyMatrix4(matrix).toArray(output, i);
  }
  return output;
}

function corners({ x, y, z }) {
  return new Float32Array([-x,-y,-z, -x,-y,z, -x,y,-z, -x,y,z, x,-y,-z, x,-y,z, x,y,-z, x,y,z]);
}

function sameMatrix(a, b) {
  return a.elements.every((value, i) => Math.abs(value - b.elements[i]) < EPS);
}

function shapeAfterAffine(R, shape, residual, scale, shear) {
  if (sameMatrix(residual, new Matrix4())) return null;
  if (shape instanceof R.Cuboid) {
    const h = shape.halfExtents;
    if (!shear) return new R.Cuboid(h.x * scale.x, h.y * scale.y, h.z * scale.z);
    return new R.ConvexPolyhedron(transformedVertices(corners(h), residual));
  }
  if (shape instanceof R.ConvexPolyhedron) {
    return new R.ConvexPolyhedron(transformedVertices(shape.vertices, residual), shape.indices);
  }
  if (shape instanceof R.TriMesh) {
    return new R.TriMesh(transformedVertices(shape.vertices, residual), shape.indices, shape.flags);
  }
  if (!shear && Math.abs(scale.x - scale.y) < EPS && Math.abs(scale.x - scale.z) < EPS) {
    if (shape instanceof R.Ball) return new R.Ball(shape.radius * scale.x);
    if (shape instanceof R.Capsule) return new R.Capsule(shape.halfHeight * scale.y, shape.radius * scale.x);
  }
  throw new Error('This collision shape does not support the requested scale.');
}

function unpack(matrix) {
  const position = new Vector3();
  const rotation = new Quaternion();
  const scale = new Vector3();
  matrix.decompose(position, rotation, scale);
  rotation.normalize();
  return { position, rotation, scale };
}

// Keep collider handles, material, collision groups and enabled state. Bake any
// affine shear into compatible shapes instead of silently shifting their edges.
export function commitCollision(physics, binding, delta) {
  if (!binding || sameMatrix(delta, new Matrix4())) return;
  const { rigidBody, colliders = [] } = binding;
  const bodyPose = rigidBody ? unpack(delta.clone().multiply(pose(rigidBody))) : null;
  const bodyFrame = bodyPose
    ? new Matrix4().compose(bodyPose.position, bodyPose.rotation, UNIT)
    : null;
  const work = [];
  for (const collider of new Set([...colliders, ...bodyColliders(rigidBody)])) {
    if (collider.isValid?.() === false) continue;
    const parent = collider.parent();
    const parentFrame = bodyFrame && parent?.handle === rigidBody.handle
      ? bodyFrame : parent ? pose(parent) : new Matrix4();
    const local = parentFrame.clone().invert().multiply(delta).multiply(pose(collider));
    const { position, rotation, scale } = unpack(local);
    const rigid = new Matrix4().compose(position, rotation, UNIT);
    const residual = rigid.clone().invert().multiply(local);
    const shear = !sameMatrix(residual, new Matrix4().makeScale(scale.x, scale.y, scale.z));
    const shape = shapeAfterAffine(physics.RAPIER, collider.shape, residual, scale, shear);
    const worldPose = parent ? unpack(rigid.premultiply(parentFrame)) : { position, rotation };
    work.push({ collider, parent, position, rotation, worldPose, shape });
  }
  if (bodyPose) {
    rigidBody.setTranslation(bodyPose.position, true);
    rigidBody.setRotation(bodyPose.rotation, true);
    if (rigidBody.isKinematic?.()) {
      rigidBody.setNextKinematicTranslation(bodyPose.position);
      rigidBody.setNextKinematicRotation(bodyPose.rotation);
    }
  }
  for (const { collider, parent, position, rotation, worldPose, shape } of work) {
    if (shape) collider.setShape(shape);
    if (parent) {
      collider.setTranslationWrtParent(position);
      collider.setRotationWrtParent(rotation);
    }
    // Rapier does not refresh the world pose of an edited fixed collider until
    // the next step. Design Mode must support multiple edits without stepping physics.
    collider.setTranslation(worldPose.position);
    collider.setRotation(worldPose.rotation);
  }
  physics.world.propagateModifiedBodyPositionsToColliders?.();
}
