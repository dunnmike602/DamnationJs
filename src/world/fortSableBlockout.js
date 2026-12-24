import * as THREE from 'three';
import { loadGlb } from '../core/glbCache.js';
import { makeRng } from '../environment/rng.js';
import { COMPOUND, PLACEMENTS } from './fortSableLayout.js';
import { bindDummyTarget } from './dummyTargets.js';
import { addRangeLights, addRangeScoreboard, addRangeSign } from './fortSableRange.js';
import { addHangarLights, addWorkbenchLampLights } from './hangarLights.js';
import { bindRangeSwitch } from './rangeSwitch.js';
import { addModelSurfaceCollider } from './hangarCollision.js';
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
import { bindDesignColliderOutline, bindDesignObject, captureBodyColliders } from '../development/design-mode/SceneBindings.js';

const BROKEN_FENCE_PANELS = 20;
const FENCE2_PANELS = 5;
const FENCE2_MODEL = 'models/FortSable/fence2.glb';
const FENCE_HEIGHT_METRES = 4;

const materials = new Map();
const layoutColliders = import.meta.env.DEV ? new WeakMap() : null;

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
 * @param {{ position: { x: number, y: number, z: number }, size: { x: number, y: number, z: number }, rotationY?: number, quaternion?: THREE.Quaternion }} record
 * @param {THREE.Object3D | null} [outlineGroup]
 */
function addCollider(physics, body, record, outlineGroup = null) {
  const { RAPIER, world } = physics;
  const { position, size, rotationY } = record;
  const quaternion = record.quaternion ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotationY || 0, 0));
  const sloped = !record.boxCollider && size.y > 0.02 && size.y < INCLINE_LIMIT
    ? inclineShape(RAPIER, size) : null;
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
  const outline = addColliderOutline(outlineGroup, record);
  if (import.meta.env.DEV) bindDesignColliderOutline(collider, outline);
  return collider;
}

/**
 * Hangar shell fitted to hanger1.glb, independent of the larger chase-camera region.
 * @param {{ RAPIER: object, world: object }} physics
 * @param {object} body
 * @param {object} record
 * @param {THREE.Object3D | null} [outlineGroup]
 */
function addHangarShellColliders(physics, body, record, outlineGroup = null) {
  const wall = 0.75;
  const { x, y, z: centerZ } = record.position;
  const { x: width, y: height, z: depth } = record.size;
  const roofFrontX = x + depth / 2;
  const backX = roofFrontX - depth + 1.2;
  const minZ = centerZ - width * 0.48;
  const maxZ = centerZ + width * 0.48;
  // The roof extends ahead of both the side walls and the recessed front panels.
  const sideFrontX = roofFrontX - 0.5;
  const panelFrontX = roofFrontX - 1.05;
  const doorFrontX = roofFrontX - 0.07;
  const openingHalfWidth = width * 0.23;
  const openingMinZ = centerZ - openingHalfWidth;
  const openingMaxZ = centerZ + openingHalfWidth;

  const addWall = (x0, x1, z0, z1) => addCollider(physics, body, {
    position: { x: (x0 + x1) / 2, y, z: (z0 + z1) / 2 },
    size: { x: x1 - x0, y: height, z: z1 - z0 },
    rotationY: 0,
  }, outlineGroup);

  addWall(backX, backX + wall, minZ, maxZ);
  addWall(backX, sideFrontX, minZ, minZ + wall);
  addWall(backX, sideFrontX, maxZ - wall, maxZ);
  // The fixed panels stay solid when the sliding doors clear the opening.
  addWall(panelFrontX - wall, panelFrontX, minZ, openingMinZ);
  addWall(panelFrontX - wall, panelFrontX, openingMaxZ, maxZ);
  return addWall(panelFrontX - 0.1, doorFrontX, openingMinZ, openingMaxZ);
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
  const collider = addCollider(physics, body, cap, group.userData.colliderOutlines ?? group);
  if (import.meta.env.DEV) bindDesignObject(mesh, {
    id: mesh.userData.facilityId, type: 'Tower cap', colliders: [collider], asset: 'src/world/fortSableLayout.js',
  });
}

export function buildFortSableBlockout(physics) {
  const group = new THREE.Group();
  group.name = 'fort-sable-blockout';
  const outlines = new THREE.Group();
  outlines.name = 'building-collider-outlines';
  group.add(outlines);
  const body = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(body.handle, 'concrete', [WorldTag.BUILDING]);
  const metalBody = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(metalBody.handle, 'metal', [WorldTag.BUILDING]);
  const absorptionBody = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.fixed());
  materialRegistry.registerBody(absorptionBody.handle, 'absorption', [WorldTag.BUILDING]);
  group.userData.physics = physics;
  group.userData.body = body;
  group.userData.metalBody = metalBody;
  group.userData.absorptionBody = absorptionBody;
  group.userData.movables = [];
  group.userData.colliderOutlines = outlines;
  if (import.meta.env.DEV) layoutColliders.set(group, new Map());

  for (const record of PLACEMENTS) {
    // Imported road meshes are visual only. The terrain collider follows their grades.
    if (record.type === 'road') continue;
    let placeholder;
    if (record.shape === 'range-sign') {
      placeholder = addRangeSign(group, record);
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
      placeholder = mesh;
      if (record.type === 'tower') addTowerCap(group, physics, metalBody, record);
    }
    const colliderCapture = import.meta.env.DEV ? captureBodyColliders([body, metalBody, absorptionBody]) : null;
    if (record.hangarShell) {
      setHangarDoorCollider(group, record.id, addHangarShellColliders(physics, body, record, outlines));
    } else {
      const hit = record.collider ?? record;
      if (
        record.solid
        && record.type !== 'fence'
        && !record.movable
        && !record.pickable
        && !record.knockdown
        && !record.segmentColliders
        && !record.meshCollider
        && !record.orientedColliderMesh
        && hit?.size
        && hit?.position
      ) {
        const metal = record.type === 'gate'
          || record.type === 'barrier'
          || record.type === 'tower'
          || record.type === 'fence'
          || record.material === 'metal';
        const ballisticBody = record.material === 'absorption'
          ? absorptionBody
          : metal
            ? metalBody
            : body;
        addCollider(physics, ballisticBody, hit, outlines);
      }
    }
    if (record.pole && !record.movable) addCollider(physics, body, record.pole, outlines);
    if (import.meta.env.DEV) {
      const colliders = colliderCapture();
      layoutColliders.get(group).set(record.id, colliders);
      if (placeholder) bindDesignObject(placeholder, {
        id: record.id, type: record.type, colliders, asset: 'src/world/fortSableLayout.js', properties: record,
      });
    }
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
  addHangarLights(group);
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
  const colliderCapture = import.meta.env.DEV
    ? captureBodyColliders([group.userData.body, group.userData.metalBody, group.userData.absorptionBody])
    : null;
  const object = source.clone(true);
  // The terrain provides the floor. Older hangar exports contain a slab and doorway lip.
  if (record.hangarShell) {
    for (const name of ['Geom137__asset', 'Geom138__asset']) object.getObjectByName(name)?.removeFromParent();
  }
  for (const name of record.hideParts ?? []) object.getObjectByName(name)?.removeFromParent();
  object.position.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  const yaw = record.rotationY || 0;
  const feet = record.position.y - record.size.y / 2;

  if (record.worldMatrix) {
    // Apply the copied world matrix directly, so the object keeps its exact transform.
    object.matrix.fromArray(record.worldMatrix);
    object.matrix.decompose(object.position, object.quaternion, object.scale);
  } else if (record.keepScale) {
    if (record.modelScaleAxes) {
      object.scale.set(record.modelScaleAxes.x, record.modelScaleAxes.y, record.modelScaleAxes.z);
    } else {
      object.scale.setScalar(record.modelScale || 1);
      object.scale.y *= record.modelHeightScale ?? 1;
    }
    if (record.rotationX || record.rotationZ) object.rotation.order = 'YZX';
    object.rotation.set(record.rotationX || 0, yaw, record.rotationZ || 0);
    object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(object, !!record.orientedColliderMesh || !!record.preciseBounds);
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
  if (record.debris) {
    object.userData.debris = true;
    object.traverse((child) => {
      if (!child.isMesh) return;
      child.frustumCulled = false;
      child.userData.debris = true;
    });
  }
  if (record.id === 'hangar-workbench') addWorkbenchLampLights(object);
  if (record.castShadow === false || record.receiveShadow === false) {
    object.traverse((child) => {
      if (!child.isMesh) return;
      if (record.castShadow === false) child.castShadow = false;
      if (record.receiveShadow === false) child.receiveShadow = false;
    });
    if (record.castShadow === false) object.castShadow = false;
    if (record.receiveShadow === false) object.receiveShadow = false;
  }
  if (record.lighten) lightenModel(object, record.lighten);
  applyDoorProtocol(object, record.doors);
  group.add(object);
  if (record.meshCollider) {
    object.updateWorldMatrix(true, true);
    fitMeshBuildingCollider(group, object, record.colliderInset);
  }
  if (record.orientedColliderMesh) {
    source.updateWorldMatrix(true, true);
    const mesh = source.getObjectByName(record.orientedColliderMesh) ?? source;
    const box = new THREE.Box3().setFromObject(mesh, true);
    const position = object.localToWorld(box.getCenter(new THREE.Vector3()));
    const size = box.getSize(new THREE.Vector3()).multiply(object.scale);
    const quaternion = object.getWorldQuaternion(new THREE.Quaternion());
    const { physics, metalBody, colliderOutlines } = group.userData;
    addCollider(physics, metalBody, { position, size, quaternion }, colliderOutlines);
  }
  if (record.segmentColliders) {
    object.updateWorldMatrix(true, true);
    addHelipadSegmentColliders(group, object);
  }
  if (record.id === 'range-switch') bindRangeSwitch(object);
  if (record.hangarSwitchFor) bindHangarSwitch(group, object, record.hangarSwitchFor);
  if (record.hangarShell) bindHangarDoors(group, object, record.id);
  if (record.knockdown) {
    bindDummyTarget(group, object, (hit) => {
      addCollider(
        group.userData.physics,
        group.userData.body,
        hit,
        group.userData.colliderOutlines ?? group,
      );
    });
  }
  if (import.meta.env.DEV) bindDesignObject(object, {
    id: record.id, name: record.label || record.id, type: record.type, asset: record.model, properties: record,
    colliders: [...(layoutColliders.get(group)?.get(record.id) ?? []), ...colliderCapture()],
  });
  if (!record.knockdown && (record.movable || record.pickable)) {
    const hit = record.pole ?? record;
    bindMovable(group, object, {
      position: hit.position,
      rotationY: hit.rotationY,
      size: hit.size,
      materialId: record.material,
      movable: record.movable === true,
      pickable: record.pickable === true,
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

/** XZ shrink applied after a precise mesh AABB (half-gap on each side). */
export const MESH_COLLIDER_INSET = 0.82;
/** Vertical shrink so roof lips do not lift the solid volume. */
const MESH_COLLIDER_INSET_Y = 0.96;

/**
 * Axis-aligned collider from the placed building mesh (precise AABB + inset).
 * @param {THREE.Object3D} group
 * @param {THREE.Object3D} object
 * @param {{ x?: number, y?: number, z?: number }} [inset]
 */
function fitMeshBuildingCollider(group, object, inset = null) {
  const physics = group.userData.physics;
  const body = group.userData.body;
  if (!physics || !body) return;
  // Precise vertex bounds — child AABBs leave empty space around eaves and foundations.
  const box = new THREE.Box3().setFromObject(object, true);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const sx = inset?.x ?? MESH_COLLIDER_INSET;
  const sy = inset?.y ?? MESH_COLLIDER_INSET_Y;
  const sz = inset?.z ?? MESH_COLLIDER_INSET;
  addCollider(physics, body, {
    position: { x: center.x, y: center.y, z: center.z },
    size: {
      x: Math.max(size.x * sx, 0.4),
      y: Math.max(size.y * sy, 0.5),
      z: Math.max(size.z * sz, 0.4),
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

/** Follow pad1.glb's deck surface, with solid volumes under the four supports. */
function addHelipadSegmentColliders(group, padObject) {
  const physics = group.userData.physics;
  const body = group.userData.body;
  if (!physics || !body) return;
  const outlines = group.userData.colliderOutlines ?? group;

  const main = findNamed(padObject, 'MAIN') ?? padObject;
  const deckMesh = findNamed(main, 'meshes0003');
  // The scanned deck's box reaches beyond the broken edges and above the walking surface.
  const deckCollider = addModelSurfaceCollider(physics, body, deckMesh ?? main);
  if (deckCollider) {
    const outline = addColliderOutline(outlines, {
      position: deckCollider.translation(),
      mesh: deckCollider.shape,
    });
    if (import.meta.env.DEV) bindDesignColliderOutline(deckCollider, outline);
  }
  if (!deckMesh) return; // The surface collider already includes the whole MAIN fallback.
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
}

function groundFencePose() {
  return { lean: Math.PI / 2, sag: 0, jitter: 0, slide: 0.2 };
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
  if (import.meta.env.DEV) bindDesignObject(panel, { type: 'Fence panel', asset: FENCE2_MODEL });
  group.add(panel);
  return { fitted, panel };
}

function towerSites() {
  return PLACEMENTS
    .filter((record) => record.type === 'tower')
    .map(({ fenceAnchor: { x, z } }) => [x, z]);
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
  const runs = records.map((record) => {
    const alongX = record.size.x >= record.size.z;
    const span = alongX ? record.size.x : record.size.z;
    const midpoint = alongX ? record.position.x : record.position.z;
    const min = midpoint - span / 2;
    const max = midpoint + span / 2;
    const lowEdge = alongX ? COMPOUND.minX : COMPOUND.minZ;
    const highEdge = alongX ? COMPOUND.maxX : COMPOUND.maxZ;
    const extendMin = Math.abs(min - lowEdge) < 1 ? cornerOverlap : 0;
    const extendMax = Math.abs(max - highEdge) < 1 ? cornerOverlap : 0;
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
  const yards = new Map();
  for (const record of records) {
    if (!record.yard) continue;
    const yard = yards.get(record.yard) ?? { x: 0, z: 0, n: 0 };
    yard.x += record.position.x;
    yard.z += record.position.z;
    yard.n += 1;
    yards.set(record.yard, yard);
  }
  const slots = [];
  for (const run of runs) {
    const origin = -run.run / 2 + run.step / 2;
    const feet = run.record.position.y - run.record.size.y / 2;
    for (let panel = 0; panel < run.count; panel += 1) {
      const offset = origin + panel * run.step;
      const position = new THREE.Vector3();
      if (run.alongX) position.set(run.center + offset, feet, run.record.position.z);
      else position.set(run.record.position.x, feet, run.center + offset);
      slots.push({ run, panel, position });
    }
  }
  const towers = towerSites();
  const candidates = slots.filter((slot) => !slot.run.record.yard && towers.every(([x, z]) => (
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
  for (const slot of slots) {
    if (slot.run.record.groundPanels?.includes(slot.panel)) broken.set(slot, groundFencePose());
  }
  const variants = variantSource ? pickFenceVariants(slots.filter((slot) => !slot.run.record.yard), broken) : new Set();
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
    const yard = run.record.yard ? yards.get(run.record.yard) : null;
    const foldIn = yard
      ? (run.alongX ? position.z > yard.z / yard.n : position.x > yard.x / yard.n)
      : (run.alongX
        ? position.z > (COMPOUND.minZ + COMPOUND.maxZ) / 2
        : position.x > (COMPOUND.minX + COMPOUND.maxX) / 2);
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
    trackMovableInstances(group, panelBody, parts, import.meta.env.DEV ? {
      id: `${run.record.id}-panel-${index}`,
      name: 'Fence panel',
      type: 'Fence panel',
      asset: run.record.model,
      pivot: matrix.clone(),
    } : undefined);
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
  await report(`Loading Fort Sable models: ${paths.length}`);
  const fences = modeled.filter((record) => record.type === 'fence');
  const fenceSourcePath = fences[0]?.model ?? null;
  const modelLoads = paths.map(async (path) => {
    const file = path.split('/').pop();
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
  });
  const fenceVariantReady = fenceSourcePath
    ? loadGlb(`${import.meta.env.BASE_URL}${FENCE2_MODEL}`).then((gltf) => {
      gltf.scene.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
      });
      showBothSides(gltf.scene);
      return gltf.scene;
    }, () => {
      throw new Error('Fort Sable model is missing fence2.glb.');
    })
    : Promise.resolve(null);
  const [, fenceVariant] = await Promise.all([Promise.all(modelLoads), fenceVariantReady]);
  const fenceSource = fenceSourcePath ? loaded.get(fenceSourcePath) : null;
  if (fenceSource && fenceVariant) placeFence(group, fenceSource, fenceVariant, fences);
  await report('Placing Fort Sable buildings…');
  for (const record of modeled) {
    if (record.type === 'fence') continue;
    placeOnce(group, loaded.get(record.model), record);
  }
  await loadHangarDoorSound(report);
}
