import { Box3, Group, Sphere, Vector3 } from 'three';
import { WHEEL_NAMES } from './Wheels.js';

// Coordinates in the BaseModel.glb export, before fitting it to game metres.
const HULL_ROOF_Y = 0.76;
const GUN_MOUNT = [0, 0.732, 0.24];
const SEARCHLIGHT_MOUNT = [0.13, 0.755, -0.37];

function requirePart(model, name) {
  const part = model.getObjectByName(name);
  if (!part) throw new Error(`Truck model is missing ${name}.`);
  return part;
}

function modelLength(model) {
  const { z } = new Box3().setFromObject(model).getSize(new Vector3());
  if (!Number.isFinite(z) || z < 0.001) throw new Error('Truck model has no usable length along Z.');
  return z;
}

function prepareWheelPivots(model) {
  for (const name of WHEEL_NAMES) {
    const mesh = requirePart(model, name);
    const parent = mesh.parent;
    const bounds = new Box3().setFromObject(mesh);
    const axle = mesh.getWorldPosition(new Vector3());
    // Older exports put every wheel origin at the vehicle origin.
    if (!bounds.containsPoint(axle)) bounds.getCenter(axle);
    const pivot = new Group();
    pivot.name = name;
    pivot.position.copy(parent.worldToLocal(axle));
    parent.add(pivot);
    pivot.attach(mesh);
    mesh.name = `${name}_MESH`;
  }
}

function geometrySubset(source, indices) {
  const geometry = source.clone().setIndex(indices);
  const position = geometry.getAttribute('position');
  const bounds = new Box3();
  const point = new Vector3();
  // The subsets keep the original vertices and UVs, so bound only the indexed faces.
  for (const index of indices) bounds.expandByPoint(point.fromBufferAttribute(position, index));
  geometry.boundingBox = bounds;
  geometry.boundingSphere = bounds.getBoundingSphere(new Sphere());
  return geometry;
}

function prepareRightHeadlight(model) {
  const named = requirePart(model, 'LIGHT_FR_1');
  const alternate = model.getObjectByName('LIGHT_FR_1001');
  // The updated export has the lens on LIGHT_FR_1 and the hull on LIGHT_FR_1.001.
  // The previous export used the two names in the opposite order.
  const lens = named.isMesh ? named : alternate;
  const hull = named.isMesh ? alternate : named;
  if (!lens?.isMesh) throw new Error('Truck model is missing the LIGHT_FR_1 lens mesh.');
  if (hull && !model.getObjectByName('HULL')) hull.name = 'HULL';
  lens.name = 'LIGHT_FR_1';

  // The lens mesh also contains detached faces at the rear. Keep those faces
  // unlit and use only the front faces to position the beam.
  const frontZ = new Box3().setFromObject(requirePart(model, 'LIGHT_FL_1')).min.z - 0.1;
  const source = lens.geometry;
  const position = source.getAttribute('position');
  const index = source.getIndex();
  const front = [];
  const trim = [];
  const point = new Vector3();
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const face = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    const isFront = face.every((j) => point.fromBufferAttribute(position, j).applyMatrix4(lens.matrixWorld).z >= frontZ);
    (isFront ? front : trim).push(...face);
  }
  if (!front.length) throw new Error('Truck model has no front faces on LIGHT_FR_1.');
  if (!trim.length) return;

  const trimMesh = lens.clone();
  trimMesh.name = 'LIGHT_FR_1_TRIM';
  trimMesh.geometry = geometrySubset(source, trim);
  lens.geometry = geometrySubset(source, front);
  lens.parent.add(trimMesh);
}

function prepareRightBrakeLight(model, length) {
  const named = model.getObjectByName('BRAKE_LIGHT_R');
  if (!named) return;
  const { z } = new Box3().setFromObject(named).getSize(new Vector3());
  if (z < length / 2) return;
  // This export names the body as the right brake light and the actual lens as BRAKE_LIGHT_2.
  named.name = 'HULL';
  requirePart(model, 'BRAKE_LIGHT_2').name = 'BRAKE_LIGHT_R';
}

function mountParts(model, donor, names, relativeScale, target = null, contact = 'center') {
  const parts = names.map((name) => requirePart(donor, name));
  const mount = new Group();
  const offset = new Vector3();
  if (target) {
    const bounds = new Box3().setFromObject(parts[0]);
    const anchor = bounds.getCenter(new Vector3());
    if (contact === 'floor') anchor.y = bounds.min.y;
    offset.fromArray(target).addScaledVector(anchor, -relativeScale);
  }
  // Fit after reparenting, while the source and mount share a coordinate system.
  model.add(mount);
  for (const part of parts) mount.attach(part);
  mount.scale.setScalar(relativeScale);
  mount.position.copy(offset);
}

/** Fit the new exterior and transfer only the equipment missing from it. */
export function prepareHellhoundExterior(model, donor, targetLength) {
  model.updateMatrixWorld(true);
  donor.updateMatrixWorld(true);
  const length = modelLength(model);
  const donorLength = modelLength(donor);
  const scale = targetLength / length;
  const relativeScale = length / donorLength;

  prepareWheelPivots(model);
  prepareRightBrakeLight(model, length);
  prepareRightHeadlight(model);

  mountParts(model, donor, [
    'GUN_1_BASE', 'GUN_1_GIMBAL', 'GUN_1', 'GUN_1_MAG', 'MUZZLE_POINT',
  ], relativeScale, GUN_MOUNT, 'floor');
  // Use the source marker next to the retained searchlight on the +X side.
  requirePart(donor, 'SPOT_SOURCE').name = 'SPOT_SOURCE_UNUSED';
  requirePart(donor, 'SPOT_SOURCE001').name = 'SPOT_SOURCE';
  mountParts(model, donor, [
    'SPOT_BASE', 'SPOT_GIMBAL', 'SPOT', 'SPOT_SOURCE',
  ], relativeScale, SEARCHLIGHT_MOUNT, 'floor');
  // Keep the seat markers available if the separate cabin cannot be loaded.
  mountParts(model, donor, ['POV_1', 'POV_2'], relativeScale);

  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);
  // Antennas extend above the armoured hull but must not raise the collider.
  return { scale, roofHeight: HULL_ROOF_Y * scale, cabinScale: targetLength / donorLength };
}
