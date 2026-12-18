import * as THREE from 'three';
import { loadGlb } from '../core/glbCache.js';
import { makeRng } from '../environment/rng.js';
import {
  COMPOUND,
  HANGAR_BAY,
  HANGAR_FRONT,
  HANGAR_SIZE,
  PLACEMENTS,
  PLINTH_TIERS,
} from './fortSableLayout.js';
import { ROAD } from './fortSable.js';
import { bindDummyTarget } from './dummyTargets.js';
import { addRangeLights, addRangeScoreboard, addRangeSign } from './fortSableRange.js';
import { bindRangeSwitch } from './rangeSwitch.js';
import {
  bindHangarDoors,
  bindHangarSwitch,
  loadHangarDoorSound,
  setHangarDoorCollider,
} from './hangarDoors.js';
import { applyDoorProtocol } from './doors.js';
import { bindMovable, createMovableBody, markMovable, trackMovableInstances } from './movable.js';
import { materialRegistry } from '../ballistics/MaterialRegistry.js';
import { BUILDING_GROUPS, WorldTag } from './CollisionProtocol.js';
import { addColliderOutline } from './colliderOutline.js';
import { terrainHeight } from '../environment/terrainHeight.js';

const BROKEN_FENCE_PANELS = 20;
const FENCE2_PANELS = 5;
const FENCE2_MODEL = 'models/FortSable/fence2.glb';
const FENCE_HEIGHT_METRES = 4;

const materials = new Map();

const PAD_SAND = [
  new THREE.MeshStandardMaterial({ color: 0xc4a06a, roughness: 0.97, metalness: 0 }),
  new THREE.MeshStandardMaterial({ color: 0xb48a58, roughness: 0.95, metalness: 0 }),
  new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 0.96, metalness: 0.02 }),
];
const PAD_SPHERE = new THREE.SphereGeometry(1, 12, 9);

function frac(value) {
  return value - Math.floor(value);
}

function addFallenTowerDrifts(group, record) {
  const ground = COMPOUND.elevation;
  // After the tip and 180° yaw, the former base sits toward -X.
  const baseX = record.position.x - record.size.x * 0.36;
  const baseZ = record.position.z;
  for (let i = 0; i < 8; i += 1) {
    const r = frac(Math.sin((i + 3) * 19.17) * 43758.5453);
    const s = frac(Math.sin((i + 7) * 54.11) * 12345.6789);
    const t = frac(Math.sin((i + 11) * 31.4) * 9876.543);
    const sand = PAD_SAND[i % PAD_SAND.length];
    const mound = new THREE.Mesh(PAD_SPHERE, sand);
    const wide = 2.4 + r * 2.2;
    const deep = 2.2 + s * 2.0;
    const high = 1.6 + r * 1.1;
    mound.scale.set(wide, high, deep);
    mound.position.set(
      baseX + (r - 0.5) * 2.6,
      ground - 0.65,
      baseZ + (s - 0.5) * 2.8,
    );
    mound.rotation.y = r * Math.PI * 2;
    mound.castShadow = true;
    mound.receiveShadow = true;
    mound.name = `tower-fallen-drift-${i}`;
    group.add(mound);

    if (t > 0.35) {
      const lobe = new THREE.Mesh(PAD_SPHERE, PAD_SAND[(i + 1) % PAD_SAND.length]);
      lobe.scale.set(wide * 0.55, high * 0.5, deep * 0.6);
      lobe.position.set(
        baseX + (s - 0.5) * 3.4,
        ground - 0.75,
        baseZ + (r - 0.5) * 3.2,
      );
      lobe.castShadow = true;
      lobe.receiveShadow = true;
      group.add(lobe);
    }
  }
}

function addParadePlinth(group, physics, body, record) {
  const surface = COMPOUND.elevation + 0.02;
  const shades = [0xd9d1c3, 0xe3dbcc, 0xe9e1d3, 0xefe7d9, 0xf4ece3];
  let rise = 0;
  PLINTH_TIERS.forEach((tier, index) => {
    const material = new THREE.MeshStandardMaterial({
      color: shades[index] ?? shades[shades.length - 1],
      roughness: 0.9,
      metalness: 0,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(tier.size, tier.height, tier.size), material);
    const y = surface + rise + tier.height / 2;
    mesh.position.set(record.position.x, y, record.position.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `parade-plinth-${index}`;
    group.add(mesh);
    const top = y + tier.height / 2;
    const bottom = index === 0 ? COMPOUND.elevation : top - tier.height;
    addCollider(physics, body, {
      position: { x: record.position.x, y: (top + bottom) / 2, z: record.position.z },
      size: { x: tier.size, y: top - bottom, z: tier.size },
      rotationY: 0,
    }, group.userData.colliderOutlines ?? group);
    rise += tier.height;
  });
}

function materialFor(color) {
  let material = materials.get(color);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0.04 });
    materials.set(color, material);
  }
  return material;
}

function helipadMark() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.clearRect(0, 0, 256, 256);
  context.strokeStyle = '#2a2826';
  context.lineWidth = 16;
  context.strokeRect(24, 24, 208, 208);
  context.lineWidth = 22;
  context.beginPath();
  context.moveTo(74, 56);
  context.lineTo(74, 200);
  context.moveTo(182, 56);
  context.lineTo(182, 200);
  context.moveTo(74, 128);
  context.lineTo(182, 128);
  context.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mark = new THREE.Mesh(
    new THREE.PlaneGeometry(32, 32),
    new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.9, metalness: 0 }),
  );
  mark.rotation.x = -Math.PI / 2;
  mark.receiveShadow = true;
  return mark;
}

const INCLINE_LIMIT = 0.5;
const INCLINE_RUN = 3;

function inclineShape(RAPIER, size) {
  const rise = size.y;
  const apron = rise * INCLINE_RUN;
  const hx = size.x / 2;
  const hy = rise / 2;
  const hz = size.z / 2;
  const points = new Float32Array([
    -hx, hy, -hz,
    hx, hy, -hz,
    hx, hy, hz,
    -hx, hy, hz,
    -(hx + apron), -hy, -(hz + apron),
    hx + apron, -hy, -(hz + apron),
    hx + apron, -hy, hz + apron,
    -(hx + apron), -hy, hz + apron,
  ]);
  return RAPIER.ColliderDesc.convexHull(points);
}

/**
 * @param {{ RAPIER: object, world: object }} physics
 * @param {object} body
 * @param {{ position: { x: number, y: number, z: number }, size: { x: number, y: number, z: number }, rotationY?: number }} record
 * @param {THREE.Object3D | null} [outlineGroup]
 */
function addCollider(physics, body, record, outlineGroup = null) {
  const { RAPIER, world } = physics;
  const { position, size, rotationY } = record;
  const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotationY || 0, 0));
  const sloped = size.y > 0.02 && size.y < INCLINE_LIMIT ? inclineShape(RAPIER, size) : null;
  const collider = world.createCollider(
    (sloped ?? RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2))
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w })
      .setFriction(0.95)
      .setRestitution(0)
      .setCollisionGroups(BUILDING_GROUPS)
      .setSolverGroups(BUILDING_GROUPS),
    body,
  );
  addColliderOutline(outlineGroup, record);
  return collider;
}

/**
 * Hangar: solid N/S/W walls; east door slab is solid until the sliding doors open.
 * @param {{ RAPIER: object, world: object }} physics
 * @param {object} body
 * @param {THREE.Object3D | null} [outlineGroup]
 */
function addHangarShellColliders(physics, body, outlineGroup = null) {
  const wall = 0.75;
  const height = HANGAR_SIZE[1];
  const y = COMPOUND.elevation + height * 0.5;
  const { minX, maxX, minZ, maxZ } = HANGAR_BAY;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const depth = maxX - minX;
  const width = maxZ - minZ;

  addCollider(physics, body, {
    position: { x: minX + wall * 0.5, y, z: cz },
    size: { x: wall, y: height, z: width },
    rotationY: 0,
  }, outlineGroup);
  addCollider(physics, body, {
    position: { x: cx, y, z: maxZ - wall * 0.5 },
    size: { x: depth, y: height, z: wall },
    rotationY: 0,
  }, outlineGroup);
  addCollider(physics, body, {
    position: { x: cx, y, z: minZ + wall * 0.5 },
    size: { x: depth, y: height, z: wall },
    rotationY: 0,
  }, outlineGroup);

  // Door plane sits on the east face (visual doors), not the bay apron pad.
  const doorX = HANGAR_FRONT.x - wall * 0.35;
  const door = addCollider(physics, body, {
    position: { x: doorX, y, z: cz },
    size: { x: wall, y: height, z: width * 0.96 },
    rotationY: 0,
  }, outlineGroup);
  setHangarDoorCollider(door);
}

function addTowerCap(group, physics, body, record) {
  const cap = {
    position: { x: record.position.x, y: record.position.y + record.size.y / 2 + 0.6, z: record.position.z },
    size: { x: 10, y: 1.2, z: 10 },
    rotationY: 0,
    color: record.color,
  };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(cap.size.x, cap.size.y, cap.size.z), materialFor(cap.color));
  mesh.position.set(cap.position.x, cap.position.y, cap.position.z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.facilityId = `${record.id}-cap`;
  group.add(mesh);
  addCollider(physics, body, cap, group.userData.colliderOutlines ?? group);
}

export function buildFortSableBlockout(physics) {
  const group = new THREE.Group();
  group.name = 'fort-sable-blockout';
  const outlines = new THREE.Group();
  outlines.name = 'building-collider-outlines';
  group.add(outlines);
  const body = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(body.handle, 'concrete', [WorldTag.BUILDING]);
  const tarmacBody = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(tarmacBody.handle, 'tarmac', [WorldTag.BUILDING]);
  const metalBody = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(metalBody.handle, 'metal', [WorldTag.BUILDING]);
  const absorptionBody = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(absorptionBody.handle, 'absorption', [WorldTag.BUILDING]);
  group.userData.physics = physics;
  group.userData.body = body;
  group.userData.tarmacBody = tarmacBody;
  group.userData.metalBody = metalBody;
  group.userData.absorptionBody = absorptionBody;
  group.userData.movables = [];
  group.userData.colliderOutlines = outlines;

  // Approach drive: short tarmac segments that follow the road ramp.
  // A single flat slab at mid-ramp height floated as a wall on the lower approach.
  {
    const length = Math.max(ROAD.toZ - ROAD.fromZ, 1);
    const segments = Math.max(8, Math.ceil(length / 12));
    const segLen = length / segments;
    const width = ROAD.halfWidth * 2 + 1.2;
    const thickness = 0.18;
    for (let i = 0; i < segments; i += 1) {
      const z0 = ROAD.fromZ + i * segLen;
      const z1 = z0 + segLen;
      const midZ = (z0 + z1) * 0.5;
      const y = terrainHeight(ROAD.x, midZ);
      addCollider(physics, tarmacBody, {
        position: { x: ROAD.x, y: y + thickness * 0.35, z: midZ },
        size: { x: width, y: thickness, z: segLen + 0.08 },
        rotationY: 0,
      }, outlines);
    }
  }

  for (const record of PLACEMENTS) {
    if (record.type === 'road') {
      const hit = record.collider ?? record;
      if (hit?.size && hit?.position) addCollider(physics, tarmacBody, hit, outlines);
      continue;
    }
    if (record.shape === 'range-sign') {
      addRangeSign(group, record);
    } else if (!record.model && record.id !== 'parade') {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(record.size.x, record.size.y, record.size.z),
        materialFor(record.color),
      );
      mesh.position.set(record.position.x, record.position.y, record.position.z);
      mesh.rotation.y = record.rotationY;
      mesh.castShadow = record.solid;
      mesh.receiveShadow = true;
      mesh.name = record.id;
      mesh.userData.facilityId = record.id;
      mesh.userData.placeholder = true;
      applyDoorProtocol(mesh, record.doors);
      group.add(mesh);
      if (record.type === 'tower') addTowerCap(group, physics, metalBody, record);
    }
    if (record.id === 'parade-flag') addParadePlinth(group, physics, body, record);
    if (record.id === 'tower-fallen') addFallenTowerDrifts(group, record);
    if (record.hangarShell) {
      addHangarShellColliders(physics, body, outlines);
    } else {
      const hit = record.collider ?? record;
      if (
        record.solid
        && record.type !== 'fence'
        && !record.movable
        && !record.knockdown
        && !record.segmentColliders
        && !record.meshCollider
        && hit?.size
        && hit?.position
      ) {
        const metal = record.type === 'gate'
          || record.type === 'barrier'
          || record.type === 'tower'
          || record.type === 'fence'
          || record.id === 'generator';
        const ballisticBody = record.material === 'absorption'
          ? absorptionBody
          : metal
            ? metalBody
            : body;
        addCollider(physics, ballisticBody, hit, outlines);
      }
    }
    if (record.pole && !record.movable) addCollider(physics, body, record.pole, outlines);
    if (record.shape === 'helipad' && !record.model) {
      const mark = helipadMark();
      if (mark) {
        mark.position.set(record.position.x, record.position.y + record.size.y / 2 + 0.04, record.position.z);
        mark.userData.facilityId = `${record.id}-mark`;
        group.add(mark);
      }
    }
  }

  addRangeLights(group);
  addRangeScoreboard(group);
  return group;
}

function modelMeshes(source) {
  const meshes = [];
  source.updateWorldMatrix(true, true);
  source.traverse((child) => {
    if (child.isMesh) meshes.push(child);
  });
  return meshes;
}

/**
 * Draw both faces of every material of a model.
 * The fence2 model has its chain links on one face only. Without this, the links vanish when a panel is seen from the other side.
 * @param {THREE.Object3D} object
 */
export function showBothSides(object) {
  object.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const list = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of list) {
      material.side = THREE.DoubleSide;
      material.needsUpdate = true;
    }
  });
}

function lightenModel(object, amount) {
  object.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const list = Array.isArray(child.material) ? child.material : [child.material];
    const next = list.map((material) => {
      const copy = material.clone();
      if (copy.color) copy.color.offsetHSL(0, -0.04, amount);
      return copy;
    });
    child.material = Array.isArray(child.material) ? next : next[0];
  });
}

function placeOnce(group, source, record) {
  const object = source.clone(true);
  object.position.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  const yaw = record.rotationY || 0;
  const feet = record.position.y - record.size.y / 2;

  if (record.keepScale) {
    object.scale.setScalar(record.modelScale || 1);
    object.scale.y *= record.modelHeightScale ?? 1;
    if (record.rotationX || record.rotationZ) object.rotation.order = 'YZX';
    object.rotation.set(record.rotationX || 0, yaw, record.rotationZ || 0);
    object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(object);
    const center = bounds.getCenter(new THREE.Vector3());
    object.position.set(
      record.position.x - center.x,
      feet - bounds.min.y,
      record.position.z - center.z,
    );
  } else {
    object.rotation.set(0, 0, 0);
    object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(object);
    const size = bounds.getSize(new THREE.Vector3());
    const scale = new THREE.Vector3(
      record.size.x / Math.max(size.x, 0.001),
      record.size.y / Math.max(size.y, 0.001),
      record.size.z / Math.max(size.z, 0.001),
    );
    const center = bounds.getCenter(new THREE.Vector3());
    const shift = new THREE.Vector3(-center.x * scale.x, -bounds.min.y * scale.y, -center.z * scale.z);
    shift.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    object.scale.copy(scale);
    object.rotation.y = yaw;
    object.position.set(record.position.x, feet, record.position.z).add(shift);
  }

  object.name = record.id;
  object.userData.facilityId = record.id;
  if (record.lighten) lightenModel(object, record.lighten);
  applyDoorProtocol(object, record.doors);
  group.add(object);
  if (record.meshCollider) {
    object.updateWorldMatrix(true, true);
    fitMeshBuildingCollider(group, object);
  }
  if (record.segmentColliders) {
    object.updateWorldMatrix(true, true);
    addHelipadSegmentColliders(group, object);
  }
  if (record.id === 'range-switch') bindRangeSwitch(object);
  if (record.id === 'hangar-switch' || record.id === 'hangar-switch-b') {
    bindHangarSwitch(object);
  }
  if (record.id === 'hangar') bindHangarDoors(object);
  if (record.knockdown) {
    bindDummyTarget(group, object, (hit) => {
      addCollider(
        group.userData.physics,
        group.userData.body,
        hit,
        group.userData.colliderOutlines ?? group,
      );
    });
  } else if (record.movable) {
    const hit = record.pole ?? record;
    bindMovable(group, object, {
      position: hit.position,
      rotationY: hit.rotationY,
      size: hit.size,
      materialId: record.material,
    });
  }
}

function findNamed(root, name) {
  let found = null;
  root.traverse((child) => {
    if (!found && child.name === name) found = child;
  });
  return found;
}

/**
 * Axis-aligned collider from the placed building mesh (slight XZ inset).
 * @param {THREE.Object3D} group
 * @param {THREE.Object3D} object
 */
function fitMeshBuildingCollider(group, object) {
  const physics = group.userData.physics;
  const body = group.userData.body;
  if (!physics || !body) return;
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const inset = 0.9;
  addCollider(physics, body, {
    position: { x: center.x, y: center.y, z: center.z },
    size: {
      x: Math.max(size.x * inset, 1),
      y: Math.max(size.y * 0.98, 0.5),
      z: Math.max(size.z * inset, 1),
    },
    rotationY: 0,
  }, group.userData.colliderOutlines ?? group);
}

function addBoxColliderAt(physics, body, box, outlineGroup = null) {
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (size.x < 0.05 || size.y < 0.05 || size.z < 0.05) return;
  addCollider(physics, body, {
    position: { x: center.x, y: center.y, z: center.z },
    size: { x: size.x, y: size.y, z: size.z },
    rotationY: 0,
  }, outlineGroup);
}

/** pad1.glb MAIN → deck slab + support volumes (ramp/STAIRS removed). */
function addHelipadSegmentColliders(group, padObject) {
  const physics = group.userData.physics;
  const body = group.userData.body;
  if (!physics || !body) return;
  const outlines = group.userData.colliderOutlines ?? group;

  const main = findNamed(padObject, 'MAIN') ?? padObject;
  const deckMesh = findNamed(main, 'meshes0003');
  if (deckMesh) {
    addBoxColliderAt(physics, body, new THREE.Box3().setFromObject(deckMesh), outlines);
  }
  for (const child of main.children) {
    if (!child.isMesh || child === deckMesh) continue;
    const box = new THREE.Box3().setFromObject(child);
    if (box.isEmpty()) continue;
    const size = box.getSize(new THREE.Vector3());
    // Large undercroft supports only — skip bolts/debris.
    if (size.y > 1.5 && size.x > 2 && size.z > 2) {
      addBoxColliderAt(physics, body, box, outlines);
    }
  }
  if (!deckMesh) {
    addBoxColliderAt(physics, body, new THREE.Box3().setFromObject(main), outlines);
  }
}

function fencePose(rng) {
  const sign = rng() < 0.5 ? -1 : 1;
  const kind = rng();
  if (kind < 0.34) {
    return {
      lean: sign * (Math.PI / 2),
      sag: (rng() - 0.5) * 0.25,
      jitter: (rng() - 0.5) * 0.35,
      slide: 0.45 + rng() * 0.7,
    };
  }
  if (kind < 0.67) {
    return {
      lean: -sign * (Math.PI / 2),
      sag: (rng() - 0.5) * 0.55,
      jitter: (rng() - 0.5) * 0.7,
      slide: 0.55 + rng() * 0.9,
    };
  }
  return {
    lean: sign * (0.28 + rng() * 0.55),
    sag: (rng() < 0.5 ? -1 : 1) * (0.18 + rng() * 0.4),
    jitter: (rng() - 0.5) * 0.3,
    slide: 0.1 + rng() * 0.35,
  };
}

function lowestCorner(bounds, worldQ, scale) {
  const corner = new THREE.Vector3();
  let minY = 0;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        corner.set(x * scale.x, y * scale.y, z * scale.z);
        corner.applyQuaternion(worldQ);
        minY = Math.min(minY, corner.y);
      }
    }
  }
  return minY;
}

function fenceFrame(source) {
  source.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(source);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  return {
    size,
    lengthAlongZ: size.z > size.x,
    offset: new THREE.Vector3(-center.x, -bounds.min.y, -center.z),
  };
}

const TURN_ABOUT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

function placeFenceVariant(group, source, frame, position, upright) {
  const panel = source.clone(true);
  const fitted = FENCE_HEIGHT_METRES / frame.size.y;
  const facing = upright.clone();
  if (frame.lengthAlongZ) {
    facing.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
  }
  const shift = frame.offset.clone().multiplyScalar(fitted).applyQuaternion(facing);
  panel.scale.setScalar(fitted);
  panel.quaternion.copy(facing).multiply(source.quaternion);
  panel.position.copy(position).add(shift);
  panel.name = 'fort-fence-2';
  group.add(panel);
  return { fitted, panel };
}

function towerSites() {
  return PLACEMENTS
    .filter((record) => record.type === 'tower')
    .map((record) => [record.position.x, record.position.z]);
}

function pickFenceVariants(slots, broken) {
  const towers = towerSites();
  const clear = (slot) => towers.every(([x, z]) => Math.hypot(slot.position.x - x, slot.position.z - z) > 8);
  const byRun = new Map();
  for (const slot of slots) {
    if (broken.has(slot) || !clear(slot)) continue;
    const list = byRun.get(slot.run) ?? [];
    list.push(slot);
    byRun.set(slot.run, list);
  }
  const rng = makeRng(0x5e2202);
  const chosen = [];
  for (const list of byRun.values()) {
    if (!list.length || chosen.length >= FENCE2_PANELS) continue;
    chosen.push(list[Math.floor(rng() * list.length)]);
  }
  return new Set(chosen);
}

function placeFence(group, source, variantSource, records) {
  const meshes = modelMeshes(source);
  if (!meshes.length || !records.length) return;
  const bounds = new THREE.Box3().setFromObject(source);
  const panelSize = bounds.getSize(new THREE.Vector3());
  const panelCenter = bounds.getCenter(new THREE.Vector3());
  const panelLength = Math.max(0.01, panelSize.x);
  const panelHeight = Math.max(0.01, panelSize.y);
  const panelDepth = Math.max(0.01, panelSize.z);
  const heightScale = FENCE_HEIGHT_METRES / panelHeight;
  const cornerOverlap = panelDepth * heightScale / 2;
  const edge = COMPOUND.maxX;
  const runs = records.map((record) => {
    const alongX = record.size.x >= record.size.z;
    const span = alongX ? record.size.x : record.size.z;
    const midpoint = alongX ? record.position.x : record.position.z;
    const min = midpoint - span / 2;
    const max = midpoint + span / 2;
    const extendMin = Math.abs(min + edge) < 1 ? cornerOverlap : 0;
    const extendMax = Math.abs(max - edge) < 1 ? cornerOverlap : 0;
    const run = span + extendMin + extendMax;
    const count = Math.max(1, Math.round(span / panelLength));
    return {
      record,
      alongX,
      run,
      count,
      step: run / count,
      center: midpoint + (extendMax - extendMin) / 2,
    };
  });
  const slots = [];
  for (const run of runs) {
    const origin = -run.run / 2 + run.step / 2;
    const feet = run.record.position.y - run.record.size.y / 2;
    for (let panel = 0; panel < run.count; panel += 1) {
      const offset = origin + panel * run.step;
      const position = new THREE.Vector3();
      if (run.alongX) position.set(run.center + offset, feet, run.record.position.z);
      else position.set(run.record.position.x, feet, run.center + offset);
      slots.push({ run, position });
    }
  }
  const towers = towerSites();
  const candidates = slots.filter((slot) => towers.every(([x, z]) => (
    Math.hypot(slot.position.x - x, slot.position.z - z) > 8
  )));
  const rng = makeRng(0x51ab1e);
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const swap = Math.floor(rng() * (i + 1));
    const held = candidates[i];
    candidates[i] = candidates[swap];
    candidates[swap] = held;
  }
  const broken = new Map();
  for (const slot of candidates.slice(0, Math.min(BROKEN_FENCE_PANELS, candidates.length))) {
    broken.set(slot, fencePose(rng));
  }
  const variants = variantSource ? pickFenceVariants(slots, broken) : new Set();
  const variantFrame = variantSource ? fenceFrame(variantSource) : null;

  const total = slots.length - variants.size;
  const instanced = meshes.map((mesh) => {
    const copy = new THREE.InstancedMesh(mesh.geometry, mesh.material, total);
    copy.castShadow = true;
    copy.receiveShadow = true;
    copy.frustumCulled = false;
    copy.name = 'fort-fence';
    markMovable(copy, true);
    group.add(copy);
    return { mesh, copy };
  });
  const matrix = new THREE.Matrix4();
  const placed = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const rootInverse = new THREE.Matrix4().copy(source.matrixWorld).invert();
  const quaternion = new THREE.Quaternion();
  const upright = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const slide = new THREE.Vector3();
  const alongZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const physics = group.userData.physics;
  let index = 0;
  slots.forEach((slot) => {
    const { run, position } = slot;
    const pose = broken.get(slot);
    scale.set(run.step / panelLength, heightScale, heightScale);
    upright.copy(run.alongX ? identity : alongZ);
    // The top rails overhang one face. Spin the north and east runs so that face points into the compound.
    const foldIn = run.alongX ? position.z > 0 : position.x > 0;
    if (foldIn) upright.multiply(TURN_ABOUT);
    if (variants.has(slot)) {
      const { fitted, panel } = placeFenceVariant(group, variantSource, variantFrame, position, upright);
      const { size } = variantFrame;
      bindMovable(group, panel, {
        position: {
          x: position.x,
          y: position.y + FENCE_HEIGHT_METRES / 2,
          z: position.z,
        },
        rotationY: run.alongX ? 0 : Math.PI / 2,
        size: {
          x: (variantFrame.lengthAlongZ ? size.z : size.x) * fitted,
          y: FENCE_HEIGHT_METRES,
          z: (variantFrame.lengthAlongZ ? size.x : size.z) * fitted,
        },
        materialId: 'metal',
      });
      return;
    }
    if (pose) {
      quaternion.copy(upright).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
        pose.lean,
        pose.jitter,
        pose.sag,
        'XYZ',
      )));
      slide.set(0, 0, pose.slide * (Math.sign(pose.lean) || 1)).applyQuaternion(upright);
      position.add(slide);
      position.y -= lowestCorner(bounds, quaternion, scale);
    } else {
      quaternion.copy(upright);
      position.y -= bounds.min.y * scale.y;
      const pivot = new THREE.Vector3(panelCenter.x * scale.x, 0, panelCenter.z * scale.z);
      pivot.applyQuaternion(quaternion);
      position.x -= pivot.x;
      position.z -= pivot.z;
    }
    matrix.compose(position, quaternion, scale);
    const center = panelCenter.clone().applyMatrix4(matrix);
    // Pre-broken panels stay free to settle; upright panels stay locked until the truck hits.
    const panelBody = createMovableBody(physics, center, quaternion, {
      x: run.step,
      y: FENCE_HEIGHT_METRES,
      z: panelDepth * heightScale,
    }, 'metal', { locked: !pose });
    const parts = [];
    for (const { mesh, copy } of instanced) {
      local.copy(rootInverse).multiply(mesh.matrixWorld);
      placed.copy(matrix).multiply(local);
      copy.setMatrixAt(index, placed);
      parts.push({
        mesh: copy,
        index,
        base: placed.clone(),
        scratch: new THREE.Matrix4(),
      });
    }
    trackMovableInstances(group, panelBody, parts);
    index += 1;
  });
  for (const { copy } of instanced) {
    copy.instanceMatrix.needsUpdate = true;
    copy.computeBoundingSphere();
  }
}

/** URLs of every model file that `loadFortSableModels` reads, in the order it needs them. */
export function fortSableModelUrls() {
  const modeled = PLACEMENTS.filter((record) => record.model);
  const paths = [...new Set(modeled.map((record) => record.model))];
  if (modeled.some((record) => record.type === 'fence')) paths.push(FENCE2_MODEL);
  return paths.map((path) => `${import.meta.env.BASE_URL}${path}`);
}

export async function loadFortSableModels(group, report = async () => {}) {
  const modeled = PLACEMENTS.filter((record) => record.model);
  const paths = [...new Set(modeled.map((record) => record.model))];
  const loaded = new Map();
  let index = 0;
  for (const path of paths) {
    index += 1;
    const file = path.split('/').pop();
    await report(`Loading Fort Sable model ${index}/${paths.length}: ${file}`);
    const url = `${import.meta.env.BASE_URL}${path}`;
    let gltf;
    try {
      gltf = await loadGlb(url);
    } catch (error) {
      throw new Error(`Fort Sable model is missing ${file}.`, { cause: error });
    }
    gltf.scene.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
    });
    loaded.set(path, gltf.scene);
  }
  const fences = modeled.filter((record) => record.type === 'fence');
  const fenceSource = fences[0] ? loaded.get(fences[0].model) : null;
  let fenceVariant = null;
  if (fenceSource) {
    await report('Loading Fort Sable model: fence2.glb');
    const url = `${import.meta.env.BASE_URL}${FENCE2_MODEL}`;
    try {
      const gltf = await loadGlb(url);
      gltf.scene.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
      });
      showBothSides(gltf.scene);
      fenceVariant = gltf.scene;
    } catch (error) {
      throw new Error('Fort Sable model is missing fence2.glb.', { cause: error });
    }
    placeFence(group, fenceSource, fenceVariant, fences);
  }
  await report('Placing Fort Sable buildings…');
  for (const record of modeled) {
    if (record.type === 'fence') continue;
    placeOnce(group, loaded.get(record.model), record);
  }
  await loadHangarDoorSound(report);
}
