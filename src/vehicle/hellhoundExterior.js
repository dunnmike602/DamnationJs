import { Box3, Group, Matrix4, Object3D, Quaternion, Raycaster, Sphere, Vector3 } from 'three';
import { WHEELS } from './Suspension.js';
import { WHEEL_NAMES } from './Wheels.js';

// Coordinates in the BaseModel.glb export, before fitting it to game metres.
const HULL_ROOF_Y = 0.76;
const LEFT_DOOR_HINGE = [0.35, 0.52, 0.38];
// Equipment fit measured from the retired assembly, which was one model unit long.
const GUN_SCALE_PER_LENGTH = 0.172002841059887;
const SEARCHLIGHT_SCALE_PER_LENGTH = 0.09256056696176529;
const MUZZLE_IN_BARREL = [-0.49630758712048906, 0.31817768993113305, -0.038362189782748406];
const RIGHT_HEADLIGHT_BOUNDS = new Box3(
  new Vector3(-0.316, 0.4479, 0.8185),
  new Vector3(-0.1925, 0.4873, 0.8731),
);

// Blender may flatten the Interior collection, or nest every part under exported collections.
const FLAT_INTERIOR_NAMES = [
  'model',
  'Yoke',
  'COLUMN',
  'tripo_node_50e6278d-9dd1-459b-8c8c-bcf0db2c45d6001',
  'tripo_node_50e6278d-9dd1-459b-8c8c-bcf0db2c45d6002',
];

function flatInteriorParts(model) {
  const parts = [];
  model.traverse((part) => {
    if (part !== model && part.isMesh && FLAT_INTERIOR_NAMES.includes(part.name)) parts.push(part);
  });
  return parts;
}

/** Separate BaseModel's doorway detail from the hull and the independent cockpit model. */
export function extractExteriorInterior(model) {
  const collection = model.getObjectByName('Interior') ?? model.getObjectByName('interior');
  const parts = collection ? [collection] : flatInteriorParts(model);
  if (!parts.length) return null;

  const group = new Group();
  group.name = 'ExteriorDoorwayInterior';
  group.visible = false;
  for (const part of parts) {
    // Keep the part's transform relative to BaseModel when moving it out of an exported parent.
    if (part.parent !== model) model.attach(part);
    group.add(part);
  }
  return group;
}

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

const LEFT_DOOR_WINDOW_NAMES = ['WINDOW_L', 'WINDOW_SR001'];

function leftDoorWindow(model) {
  for (const name of LEFT_DOOR_WINDOW_NAMES) {
    const glass = model.getObjectByName(name);
    if (glass) return glass;
  }
  return null;
}

function isInside(root, node) {
  let current = node;
  while (current) {
    if (current === root) return true;
    current = current.parent;
  }
  return false;
}

/** Use the exported WHOLE_LEFT_DOOR collection, and gather the panel and glass if needed. */
function assembleWholeLeftDoor(model, door) {
  let whole = model.getObjectByName('WHOLE_LEFT_DOOR');
  if (!whole) {
    whole = new Group();
    whole.name = 'WHOLE_LEFT_DOOR';
    (door.parent ?? model).add(whole);
  }
  if (door && !isInside(whole, door)) whole.attach(door);
  const glass = leftDoorWindow(model);
  if (glass && !isInside(whole, glass)) whole.attach(glass);
  return whole;
}

function prepareLeftDoor(model) {
  const door = model.getObjectByName('DOOR_L');
  if (!door?.isMesh) return;
  const source = door.geometry;
  const position = source.getAttribute('position');
  const index = source.getIndex();
  const sections = new Map();
  const point = new Vector3();
  const center = new Vector3();
  const toModel = new Matrix4().copy(model.matrixWorld).invert().multiply(door.matrixWorld);

  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const face = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    center.set(0, 0, 0);
    for (const vertex of face) center.add(point.fromBufferAttribute(position, vertex));
    center.multiplyScalar(0.3333333333333333).applyMatrix4(toModel);

    // Older door exports include detached rear lamp faces and lower body trim.
    let name = 'DOOR_L_TRIM';
    if (center.x > 0.25 && center.y > 0.34 && center.z > 0.13) {
      name = 'DOOR_L';
    } else if (center.z < -0.85 && center.y > 0.29 && center.y < 0.35) {
      const side = center.x > 0 ? 'L' : 'R';
      const kind = Math.abs(center.x) >= 0.285 ? 'TAIL' : 'BRAKE';
      name = `${kind}_LIGHT_${side}`;
      if (model.getObjectByName(name)) name = 'DOOR_L_TRIM';
    }
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name).push(...face);
  }
  const moving = sections.get('DOOR_L');
  if (!moving) throw new Error('Truck model has no left door faces in the cab.');
  if (sections.size > 1) {
    // Split lamps and trim stay on the truck, even when the panel already sits in WHOLE_LEFT_DOOR.
    const host = door.parent?.name === 'WHOLE_LEFT_DOOR' ? (door.parent.parent ?? model) : (door.parent ?? model);
    for (const [name, faces] of sections) {
      if (name === 'DOOR_L') continue;
      const part = door.clone(false);
      part.name = name;
      part.geometry = geometrySubset(source, faces);
      host.add(part);
    }
    door.geometry = geometrySubset(source, moving);
  }

  // WHOLE_LEFT_DOOR carries DOOR_L and WINDOW_L, so the panel and glass open together.
  const whole = assembleWholeLeftDoor(model, door);
  model.updateMatrixWorld(true);
  const hinge = model.localToWorld(new Vector3(...LEFT_DOOR_HINGE));
  whole.userData.swingHinge = {
    position: whole.worldToLocal(hinge).toArray(),
    openSign: -1,
    duration: 0.8,
  };

  const [hingeX, , hingeZ] = LEFT_DOOR_HINGE;
  const bounds = new Box3();
  let swingRadius = 0;
  for (const vertex of moving) {
    point.fromBufferAttribute(position, vertex).applyMatrix4(toModel);
    bounds.expandByPoint(point);
    swingRadius = Math.max(swingRadius, Math.hypot(point.x - hingeX, point.z - hingeZ));
  }
  // Find the outside face of the closed panel at its midpoint, clear of the mirror.
  const target = bounds.getCenter(new Vector3());
  const rayOrigin = model.localToWorld(new Vector3(bounds.max.x + 0.1, target.y, target.z));
  const rayDirection = new Vector3(-1, 0, 0).transformDirection(model.matrixWorld);
  const hit = new Raycaster(rayOrigin, rayDirection, 0, 0.25).intersectObject(door, false)[0];
  if (hit) model.worldToLocal(target.copy(hit.point));
  else target.x = hingeX;
  return { x: hingeX + swingRadius, z: target.z, target };
}

function prepareRightHeadlight(model) {
  const named = model.getObjectByName('LIGHT_FR_1');
  if (!named) {
    // The door export merged the right headlight into BODY.
    const body = requirePart(model, 'HULL');
    const source = body.geometry;
    const position = source.getAttribute('position');
    const index = source.getIndex();
    const toModel = new Matrix4().copy(model.matrixWorld).invert().multiply(body.matrixWorld);
    const front = [];
    const rest = [];
    const point = new Vector3();
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const face = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      const isLens = face.every((j) => RIGHT_HEADLIGHT_BOUNDS.containsPoint(
        point.fromBufferAttribute(position, j).applyMatrix4(toModel),
      ));
      (isLens ? front : rest).push(...face);
    }
    if (!front.length) throw new Error('Truck model has no faces for the right headlight.');
    const lens = body.clone(false);
    lens.name = 'LIGHT_FR_1';
    lens.geometry = geometrySubset(source, front);
    body.geometry = geometrySubset(source, rest);
    body.parent.add(lens);
    return;
  }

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

function prepareRearLights(model, length) {
  const named = model.getObjectByName('BRAKE_LIGHT_R');
  if (named && new Box3().setFromObject(named).getSize(new Vector3()).z >= length / 2) {
    // These exports use BRAKE_LIGHT_R for the body, not the lens.
    named.name = 'HULL';
  }
  // Keep the new textured meshes and normalize their labels for the game.
  for (const [id, alias] of [
    ['TAIL_LIGHT_R', 'TAIL_LIGHT_2'],
    ['BRAKE_LIGHT_L', 'BRAKE_LIGHT_1'],
    ['BRAKE_LIGHT_R', 'BRAKE_LIGHT_2'],
  ]) {
    if (model.getObjectByName(id)) continue;
    const lens = model.getObjectByName(alias);
    if (lens?.isMesh) lens.name = id;
  }
}

function mountParts(model, parts, relativeScale, placement = null) {
  const mount = new Group();
  // Keep the part transforms from the standalone export before placing them on the truck.
  for (const part of parts) mount.attach(part);
  if (placement) {
    const { socket, yaw = 0 } = placement;
    const bounds = new Box3().setFromObject(parts[0], true);
    const anchor = bounds.getCenter(new Vector3());
    anchor.y = bounds.min.y;
    const target = model.worldToLocal(requirePart(model, socket).getWorldPosition(new Vector3()));
    if (yaw) {
      // Rotate the imported parts while keeping the aiming rig aligned with the truck axes.
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
      anchor.applyQuaternion(turn);
      for (const part of parts) {
        part.position.applyQuaternion(turn);
        part.quaternion.premultiply(turn);
      }
    }
    mount.position.copy(target).addScaledVector(anchor, -relativeScale);
  }
  mount.scale.setScalar(relativeScale);
  model.add(mount);
  return mount;
}

function mountRoofGun(model, gun, truckLength) {
  const barrel = requirePart(gun, 'GUN_1');
  const muzzle = new Group();
  muzzle.name = 'MUZZLE_POINT';
  muzzle.position.fromArray(MUZZLE_IN_BARREL);
  barrel.add(muzzle);
  return mountParts(model, [
    requirePart(gun, 'GUN1_BASE'), requirePart(gun, 'GIMBAL'), barrel, requirePart(gun, 'MAGAZINE_1'),
  ], GUN_SCALE_PER_LENGTH * truckLength, {
    socket: 'WEAPON_1', yaw: Math.PI / 2, // Exported barrel points along -X.
  });
}

/**
 * Attachment points added to the Hellhound roof.
 * These positions match the points in Untitled.glb, which has the same base model.
 */
export const HELLHOUND_EXTRA_SOCKETS = Object.freeze({
  WEAPON_2: Object.freeze([-0.14881631731987, 0.7393420934677124, -0.07290186733007431]),
  EQUIP_2: Object.freeze([0.002343282103538513, 0.7620809674263, -0.3508862853050232]),
});

/** Add missing attachment points as children of the model root. */
export function ensureHellhoundSockets(model) {
  for (const [name, position] of Object.entries(HELLHOUND_EXTRA_SOCKETS)) {
    if (model.getObjectByName(name)) continue;
    const socket = new Object3D();
    socket.name = name;
    socket.position.fromArray(position);
    model.add(socket);
  }
  return model;
}

/**
 * Move an equipment mount from one attachment point to another.
 * The mount keeps the offset and orientation that it had at its original point.
 */
export function placeMountAtSocket(model, mount, fromSocketName, toSocketName) {
  if (!model || !mount) return false;
  const from = model.getObjectByName(fromSocketName);
  const to = model.getObjectByName(toSocketName);
  if (!from || !to) return false;
  model.updateMatrixWorld(true);
  const fromPosition = model.worldToLocal(from.getWorldPosition(new Vector3()));
  const toPosition = model.worldToLocal(to.getWorldPosition(new Vector3()));
  if (!mount.userData.socketOffset) {
    mount.userData.socketOffset = mount.position.clone().sub(fromPosition);
    mount.userData.originalSocket = fromSocketName;
  }
  const original = model.getObjectByName(mount.userData.originalSocket);
  const originalPosition = original
    ? model.worldToLocal(original.getWorldPosition(new Vector3()))
    : fromPosition;
  mount.position.copy(originalPosition).add(mount.userData.socketOffset);
  if (to !== original) mount.position.add(toPosition.clone().sub(originalPosition));
  mount.userData.socketName = toSocketName;
  mount.updateMatrixWorld(true);
  return true;
}

/** Fit the exterior uniformly to the cab roof height above level ground. */
export function prepareHellhoundExterior(model, gun, searchlight, targetCabHeight) {
  model.updateMatrixWorld(true);
  const length = modelLength(model);

  prepareWheelPivots(model);
  const body = model.getObjectByName('BODY');
  if (body && !model.getObjectByName('HULL')) body.name = 'HULL';
  prepareRearLights(model, length);
  prepareRightHeadlight(model);
  const exit = prepareLeftDoor(model);

  const wheels = WHEEL_NAMES.map((name) => {
    const wheel = requirePart(model, name);
    const center = wheel.getWorldPosition(new Vector3());
    const bottom = new Box3().setFromObject(wheel, true).min.y;
    return { center, bottom };
  });
  const tyrePlane = wheels.reduce((sum, { bottom }) => sum + bottom, 0) / wheels.length;
  const wheelRadius = wheels.reduce((sum, { center, bottom }) => sum + center.y - bottom, 0) / wheels.length;
  // Sample the centreline at the driver's door. The highest vertex is on the antennas.
  const hull = requirePart(model, 'HULL');
  const cabZ = exit?.target.z ?? LEFT_DOOR_HINGE[2];
  const aboveCab = new Vector3(0, new Box3().setFromObject(hull).max.y + 1, cabZ);
  const [roof] = new Raycaster(aboveCab, new Vector3(0, -1, 0)).intersectObject(hull, true);
  if (!roof || roof.point.y <= tyrePlane) throw new Error('Truck model has no measurable driver-side cab roof.');
  // Six suspension springs share the static load. Allow for their compression on level ground.
  const settle = 9.81 / (wheels.length * WHEELS.stiffness);
  const scale = (targetCabHeight + settle) / (roof.point.y - tyrePlane);

  const gunMount = mountRoofGun(model, gun, length);
  // Keep the spotlight emitter distinct from the cockpit's POV_1 seat marker.
  requirePart(searchlight, 'POV_1').name = 'SPOT_SOURCE';
  const searchlightMount = mountParts(model, [
    'SPOT_BASE', 'SPOT_GIMBAL', 'SPOT', 'SPOT_SOURCE',
  ].map((name) => requirePart(searchlight, name)), SEARCHLIGHT_SCALE_PER_LENGTH * length, {
    socket: 'EQUIP_1',
  });

  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);
  // Antennas extend above the armoured hull but must not raise the collider.
  return {
    scale,
    roofHeight: HULL_ROOF_Y * scale,
    wheelRadius: wheelRadius * scale,
    wheelCentres: wheels.map(({ center }) => center.multiplyScalar(scale)),
    exitSide: exit && { x: exit.x * scale, z: exit.z * scale },
    driverDoorTarget: exit?.target.multiplyScalar(scale),
    gunMount,
    searchlightMount,
  };
}
