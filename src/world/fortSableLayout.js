import { firingRangePlacements } from './fortSableRange.js';
import { BASE_OFFSET, LAYOUT_SCALE } from './fortSableScale.js';

export { BASE_OFFSET, LAYOUT_SCALE };

export const COMPOUND = {
  minX: -140,
  maxX: 140,
  minZ: -140,
  maxZ: 140,
  elevation: 4,
};

const GROUND = COMPOUND.elevation;

export const BLOCK_COLORS = {
  building: 0x8a8680,
  hq: 0x5c5954,
  hangar: 0x6e7270,
  armoury: 0xb3bda0,
  barracks: 0x9a9688,
  medical: 0xa8a294,
  bunker: 0x9a958c,
  parade: 0xc8c2b4,
  road: 0x4a4742,
  fence: 0x7d848c,
  tower: 0x4e545c,
  helipad: 0xb7b2a8,
  barrier: 0x3a3834,
};

const TOWER_MODEL = 'models/FortSable/tower1.glb';
const TOWER_SIZE = [3.6, 9.23, 3.6];
const TOWER_INSET = 3;
const WIDE_TOWER_FENCE_GAP = 1.5; // Clear the inward lean of the south fence panels.
const TOWER2_MODEL = 'models/FortSable/tower2.glb';
const TOWER2_RAW = [0.5476, 0.664, 0.527];
const TOWER2_FIT = TOWER_SIZE[1] / TOWER2_RAW[1];
const TOWER2_SIZE = [TOWER2_RAW[0] * TOWER2_FIT, TOWER_SIZE[1], TOWER2_RAW[2] * TOWER2_FIT];
const TOWER3_MODEL = 'models/FortSable/tower3.glb';
const TOWER4_MODEL = 'models/FortSable/tower4.glb';
const TOWER4_RAW = [0.5425, 0.9761, 0.5865];
const TOWER4_FIT = TOWER_SIZE[1] / TOWER4_RAW[1];
const TOWER4_SIZE = [TOWER4_RAW[0] * TOWER4_FIT, TOWER_SIZE[1], TOWER4_RAW[2] * TOWER4_FIT];
const CHECKPOINT_MODEL = 'models/FortSable/checkpoint1.glb';
const CHECKPOINT_RAW = [0.553, 0.646, 0.726];
const CHECKPOINT_HEIGHT = 5;
const CHECKPOINT_PLAN_FIT = (3 / CHECKPOINT_RAW[1]) * 1.1;
const CHECKPOINT_SURVEY_WIDTH = CHECKPOINT_RAW[0] * CHECKPOINT_PLAN_FIT;
const CHECKPOINT_SURVEY_DEPTH = CHECKPOINT_RAW[2] * CHECKPOINT_PLAN_FIT;
const CHECKPOINT_PLAN_INCREASE = 1;
const ROAD_HALF = 8;
const CHECKPOINT_SHOULDER = 0.2;
const CHECKPOINT_SURVEY_X = ROAD_HALF + CHECKPOINT_SHOULDER + CHECKPOINT_SURVEY_WIDTH / 2;
const BARRIER_MODEL = 'models/FortSable/barrier1.glb';
const BARRIER_RAW = [1.1773, 1.3, 0.5631];
const BARRIER_HEIGHT_SCALE = 1.1;
const BARRIER_GAP = 1;
const BARRIER_WEST_LAYOUT = ROAD_HALF + CHECKPOINT_SHOULDER - BARRIER_GAP - BARRIER_RAW[0];
const DRIVE_HALF = 2.65;
const DRIVE_GAP = 0.2;
const DRIVE_ROAD_X_LAYOUT = BARRIER_WEST_LAYOUT - DRIVE_GAP - DRIVE_HALF;
/** World X of the main drive after layout scale. */
export const BARRIER_WEST = BARRIER_WEST_LAYOUT * LAYOUT_SCALE;
/** World X of the main drive after layout scale. */
export const DRIVE_ROAD_X = DRIVE_ROAD_X_LAYOUT * LAYOUT_SCALE;
const GATE_OPEN = 8;
const GATE_Z = COMPOUND.minZ + (-128 - COMPOUND.minZ) / 2;
/** Southwest gate centre, layout metres, on the south fence near the west corner. */
const SW_GATE_X = -100;
/** East gate centre, layout metres, on the east fence. */
const EAST_GATE_Z = -40;
const EAST_GATE_X = COMPOUND.maxX - (GATE_Z - COMPOUND.minZ);
const GATE_MODEL = 'models/FortSable/gate1.glb';
const GATE_RAW = [1, 0.48526, 0.343292];
const GATE_SPAN = GATE_OPEN * 2;
const GATE_HEIGHT = 4;
const GATE_HEIGHT_FIT = GATE_HEIGHT / GATE_RAW[1];
export const MAIN_GATE_DEPTH = GATE_RAW[2] * GATE_HEIGHT_FIT;
const HQ_MODEL = 'models/FortSable/hq1.glb';
const HQ_RAW = [1, 0.5092, 0.4685];
const HQ_HEIGHT = 10;
const HQ_FIT = HQ_HEIGHT / (HQ_RAW[1] * 0.8);
const HQ_SIZE = [HQ_RAW[0] * HQ_FIT, HQ_HEIGHT, HQ_RAW[2] * HQ_FIT];
const HQ_ROAD_GAP = 4;
const FENCE_MODEL = 'models/FortSable/fence1.glb';const FENCE_HEIGHT = 2.82;
/** Fence plan thickness before LAYOUT_SCALE (metres). */
export const FENCE_DEPTH = 0.84;

function fence(id, x, z, run, along) {
  const size = along === 'x'
    ? [run, FENCE_HEIGHT, FENCE_DEPTH]
    : [FENCE_DEPTH, FENCE_HEIGHT, run];
  const record = box(id, 'fence', null, x, z, size, BLOCK_COLORS.fence, true);
  record.model = FENCE_MODEL;
  return record;
}

/** World half-extents of the generator yard, sized so each side lands on whole fence panels. */
const GEN_YARD_HALF_X = 8.7;
const GEN_YARD_HALF_Z = 4.6;

function generatorFence() {
  const halfX = GEN_YARD_HALF_X / LAYOUT_SCALE;
  const halfZ = GEN_YARD_HALF_Z / LAYOUT_SCALE;
  const south = fence('gen-fence-s', GEN_AT.x, GEN_AT.z - halfZ, halfX * 2, 'x');
  // Both south panels lie on the ground, the same flat pose as the fallen base panels.
  south.groundPanels = [0, 1];
  const records = [
    fence('gen-fence-n', GEN_AT.x, GEN_AT.z + halfZ, halfX * 2, 'x'),
    fence('gen-fence-e', GEN_AT.x + halfX, GEN_AT.z, halfZ * 2, 'z'),
    south,
    fence('gen-fence-w', GEN_AT.x - halfX, GEN_AT.z, halfZ * 2, 'z'),
  ];
  for (const record of records) record.yard = 'generator';
  return records;
}

function checkpoint(id, z, roadX = 0) {
  const size = [
    CHECKPOINT_SURVEY_WIDTH + CHECKPOINT_PLAN_INCREASE,
    CHECKPOINT_HEIGHT,
    CHECKPOINT_SURVEY_DEPTH + CHECKPOINT_PLAN_INCREASE,
  ];
  // Extend away from the road to keep the existing clearance to the barrier.
  const x = roadX + CHECKPOINT_SURVEY_X + CHECKPOINT_PLAN_INCREASE / (2 * LAYOUT_SCALE);
  const record = box(id, 'checkpoint', 'CHECKPOINT', x, z, size, BLOCK_COLORS.building, true);
  record.model = CHECKPOINT_MODEL;
  record.rotationY = Math.PI;
  record.position.y += -0.96;
  // Plan size includes a 1 m clearance pad; solid follows the booth mesh instead.
  record.meshCollider = true;
  record.collider = null;
  return record;
}

function barrier(id, z, roadX = 0) {
  const east = roadX + ROAD_HALF + CHECKPOINT_SHOULDER - BARRIER_GAP;
  const x = east - BARRIER_RAW[0] / 2;
  const size = [BARRIER_RAW[0], BARRIER_RAW[1] * BARRIER_HEIGHT_SCALE, BARRIER_RAW[2]];
  const record = box(id, 'barrier', null, x, z, size, BLOCK_COLORS.barrier, true);
  record.model = BARRIER_MODEL;
  record.keepScale = true;
  record.modelHeightScale = BARRIER_HEIGHT_SCALE;
  record.rotationY = Math.PI;
  record.position.y += 0.04;
  return record;
}

function gatePad(z, roadX = 0, id = 'gate-pad') {
  // Keep the pad aligned with the surveyed terrain material.
  const barrierX = roadX + (ROAD_HALF + CHECKPOINT_SHOULDER - BARRIER_GAP) - BARRIER_RAW[0] / 2;
  const margin = 1.8;
  const minX = barrierX - BARRIER_RAW[0] / 2 - margin;
  const maxX = roadX + CHECKPOINT_SURVEY_X + CHECKPOINT_SURVEY_WIDTH / 2 + margin;
  const halfZ = Math.max(CHECKPOINT_SURVEY_DEPTH, BARRIER_RAW[2]) / 2 + margin;
  const record = box(
    id,
    'road',
    null,
    (minX + maxX) / 2,
    z,
    [maxX - minX, 0.08, halfZ * 2],
    BLOCK_COLORS.road,
    false,
    'slab',
  );
  record.pad = true;
  return record;
}

function mainGate() {
  const size = [GATE_SPAN, GATE_HEIGHT, MAIN_GATE_DEPTH];
  const record = box('main-gate', 'gate', null, SW_GATE_X, COMPOUND.minZ, size, BLOCK_COLORS.fence, true);
  record.model = GATE_MODEL;
  record.rotationY = Math.PI;
  record.position.y += 0.04;
  record.movable = true;
  record.material = 'metal';
  return record;
}

function eastGate() {
  const size = [GATE_SPAN, GATE_HEIGHT, MAIN_GATE_DEPTH];
  const record = box('east-gate', 'gate', null, COMPOUND.maxX, EAST_GATE_Z, size, BLOCK_COLORS.fence, true);
  record.model = GATE_MODEL;
  record.rotationY = Math.PI / 2;
  record.position.y += 0.04;
  record.movable = true;
  record.material = 'metal';
  return record;
}

function eastCheckpoint() {
  const record = checkpoint('checkpoint-east', EAST_GATE_Z, 0);
  record.position.x = EAST_GATE_X;
  record.position.z = EAST_GATE_Z + CHECKPOINT_SURVEY_X + CHECKPOINT_PLAN_INCREASE / (2 * LAYOUT_SCALE);
  record.rotationY = Math.PI / 2;
  return record;
}

function eastBarrier() {
  const record = barrier('barrier-east', EAST_GATE_Z, 0);
  const east = ROAD_HALF + CHECKPOINT_SHOULDER - BARRIER_GAP;
  record.position.x = EAST_GATE_X;
  record.position.z = EAST_GATE_Z + east - BARRIER_RAW[0] / 2;
  record.rotationY = Math.PI / 2;
  return record;
}

function eastGatePad() {
  const record = gatePad(EAST_GATE_Z, 0, 'gate-pad-east');
  const along = record.position.x;
  const spanX = record.size.x;
  record.position.x = EAST_GATE_X;
  record.position.z = EAST_GATE_Z + along;
  record.size.x = record.size.z;
  record.size.z = spanX;
  return record;
}

function southGateFence(id, inner, outer) {
  const min = Math.min(inner, outer);
  const max = Math.max(inner, outer);
  return fence(id, (min + max) / 2, COMPOUND.minZ, max - min, 'x');
}

function eastGateFence(id, inner, outer) {
  const min = Math.min(inner, outer);
  const max = Math.max(inner, outer);
  return fence(id, COMPOUND.maxX, (min + max) / 2, max - min, 'z');
}

function tower(id, label, x, z, opts = {}) {
  const size = opts.size ?? TOWER_SIZE;
  const inset = (span) => {
    // Site coordinates and fence depth are scaled later. The tower mesh span is not.
    const needed = FENCE_DEPTH / 2 + span / (2 * LAYOUT_SCALE);
    return needed <= TOWER_INSET ? TOWER_INSET : needed + WIDE_TOWER_FENCE_GAP / LAYOUT_SCALE;
  };
  const atX = x - Math.sign(x) * inset(size[0]);
  const atZ = z - Math.sign(z) * inset(size[2]);
  const record = box(id, 'tower', label, atX, atZ, size, BLOCK_COLORS.tower, true);
  // Keep the existing damaged-fence and variant pattern when a tower moves.
  record.fenceAnchor = {
    x: (x - Math.sign(x) * TOWER_INSET) * LAYOUT_SCALE,
    z: (z - Math.sign(z) * TOWER_INSET) * LAYOUT_SCALE,
  };
  record.model = opts.model ?? TOWER_MODEL;
  if (opts.keepScale) {
    record.keepScale = true;
    record.modelScale = opts.modelScale;
  }
  // Stem solid from the placed mesh; the lookout cap keeps its own box.
  record.meshCollider = true;
  record.collider = null;
  return record;
}

const PARADE_SLAB = 0.15;
const FLAG_MODEL = 'models/FortSable/flag1.glb';
const FLAG_RAW = [0.3614, 1, 0.0722];
const FLAG_HEIGHT = 6;
const FLAG_MESH = [0.754354, 2.497441, 0.107409];
const FLAG_POLE = { x: -0.343874, z: 0.002669, width: 0.066606, depth: 0.039576 };
const FLAG_CORNER_INSET = 1.5 / LAYOUT_SCALE;
const FLAG_CORNERS = [
  ['nw', -1, 1], ['ne', 1, 1], ['sw', -1, -1], ['se', 1, -1],
];

const RING_WIDTH = 6;
const RING_GAP = 1;
/** Parade ground centre and footprint (metres). Local map region title sits here. */
export const PARADE_AT = { x: 0, z: 20, width: 96, depth: 64 };
const PARADE_ROAD_NORTH = PARADE_AT.z + PARADE_AT.depth / 2 + RING_GAP + RING_WIDTH;
const HQ_Z = PARADE_ROAD_NORTH + HQ_ROAD_GAP + HQ_SIZE[2] / 2;
const HANGAR_MODEL = 'models/FortSable/hanger1.glb';
const HANGAR_RAW = [1, 0.5427, 0.6004];
const HANGAR_HEIGHT = 11;
const HANGAR_FIT = HANGAR_HEIGHT / HANGAR_RAW[1];
// Local Z is depth once the doors face the parade road. Add 2 m and shift west so the front stays put.
export const HANGAR_SIZE = [HANGAR_RAW[0] * HANGAR_FIT, HANGAR_HEIGHT, HANGAR_RAW[2] * HANGAR_FIT + 2];
const HANGAR_AT = { x: -89, z: -6 };
// The file's doors face local +Z. A quarter turn points that face east, toward the parade road.
const HANGAR_YAW = Math.PI / 2;
// Align the second hangar with the former mast access road. Leave 5 m between the new roofs.
const HANGAR_02_Z = HANGAR_AT.z + HANGAR_SIZE[0] / 2 + 30;
export const HANGARS = [
  { id: 'hangar', z: HANGAR_AT.z },
  { id: 'hangar-02', z: HANGAR_02_Z },
  { id: 'hangar-03', z: HANGAR_02_Z + (HANGAR_SIZE[0] + 5) / LAYOUT_SCALE },
];
const hangarRowSpan = (HANGARS.at(-1).z - HANGAR_AT.z) * LAYOUT_SCALE;
const HANGAR_AREA = {
  id: 'hangar', // Retain the original discovery ID.
  label: 'Hangers',
  x: HANGAR_AT.x * LAYOUT_SCALE,
  y: GROUND,
  z: HANGAR_AT.z * LAYOUT_SCALE + hangarRowSpan / 2,
  hx: HANGAR_SIZE[2] / 2,
  hz: (hangarRowSpan + HANGAR_SIZE[0]) / 2,
};
// Position is layout-scaled; hangar mesh size is not.
export const HANGAR_FRONT = {
  x: HANGAR_AT.x * LAYOUT_SCALE + HANGAR_SIZE[2] / 2,
  z: HANGAR_AT.z * LAYOUT_SCALE,
};

/** Interior bays (world metres) used for indoor chase-camera behaviour and flyer no-fly. */
export const HANGAR_BAYS = HANGARS.map(({ id, z }) => ({
  id,
  minX: HANGAR_FRONT.x - HANGAR_SIZE[2] + 1.2,
  maxX: HANGAR_FRONT.x + 2.5,
  minZ: z * LAYOUT_SCALE - HANGAR_SIZE[0] * 0.48,
  maxZ: z * LAYOUT_SCALE + HANGAR_SIZE[0] * 0.48,
}));

export function insideHangarBay(bay, x, z) {
  return x >= bay.minX && x <= bay.maxX && z >= bay.minZ && z <= bay.maxZ;
}

export function hangarBayAt(x, z) {
  return HANGAR_BAYS.find((bay) => insideHangarBay(bay, x, z));
}

/**
 * @param {number} x
 * @param {number} z
 */
export function inHangarBay(x, z) {
  return !!hangarBayAt(x, z);
}
const ARMOURY_MODEL = 'models/FortSable/armory1.glb';
const ARMOURY_RAW = [0.9997, 0.4818, 1];
const ARMOURY_HEIGHT = 7.15;
const ARMOURY_FIT = ARMOURY_HEIGHT / ARMOURY_RAW[1];
const ARMOURY_SIZE = [ARMOURY_RAW[0] * ARMOURY_FIT, ARMOURY_HEIGHT, ARMOURY_RAW[2] * ARMOURY_FIT];
const ARMOURY_ORIGINAL_DEPTH = ARMOURY_RAW[2] * (5.5 / ARMOURY_RAW[1]);
// Keep the west door on the parade road after the scale change.
const ARMOURY_AT = { x: 92 - ARMOURY_ORIGINAL_DEPTH / 2 + ARMOURY_SIZE[2] / 2, z: 78 };
// The file's door faces local +Z. A quarter turn the other way points that face west, toward the parade road.
const ARMOURY_YAW = -Math.PI / 2;
const BUNKER_MODEL = 'models/FortSable/bunker1.glb';
const BUNKER_RAW = [0.9136, 0.5372, 1];
const BUNKER_HEIGHT = 4.4;
const BUNKER_FIT = BUNKER_HEIGHT / BUNKER_RAW[1];
const BUNKER_SIZE = [BUNKER_RAW[0] * BUNKER_FIT, BUNKER_HEIGHT, BUNKER_RAW[2] * BUNKER_FIT];
const BUNKER_ORIGINAL_DEPTH = BUNKER_RAW[2] * (2.2 / BUNKER_RAW[1]);
// Bunker 01 sits 10 m east of the HQ, door facing the north parade road.
const BUNKER_01 = {
  x: HQ_SIZE[0] / 2 + 10 + BUNKER_SIZE[0] / 2,
  z: HQ_Z,
};
// Door faces west toward the main drive; keep a short spur off that road.
const BUNKER_02 = { x: 22, z: -104 - BUNKER_ORIGINAL_DEPTH / 2 };
const BUNKER_02_YAW = -Math.PI / 2;
const PAD_MODEL = 'models/FortSable/pad1.glb';
// Remeasured after STAIRS/ramp removal — keep the same world scale as before.
const PAD_RAW = [0.7829, 0.2742, 0.875];
const PAD_FIT = 36;
const PAD_SIZE = [PAD_RAW[0] * PAD_FIT, PAD_RAW[1] * PAD_FIT, PAD_RAW[2] * PAD_FIT];
const PAD_AT = { x: 72, z: -78 };
const PAD_SINK = 8;
const MESS_MODEL = 'models/FortSable/mess1.glb';
// Mesh dimensions are max minus min on each axis; the minimum Y is not zero.
const MESS_RAW = [1.89972305, 0.48496954, 1.52817476];
const MESS_HEIGHT = 5;
const MESS_FIT = MESS_HEIGHT / MESS_RAW[1];
const CHOPPER_MODEL = 'models/FortSable/chopper1.glb';
const CHOPPER_RAW = [0.6325, 0.4374, 1];
const CHOPPER_LENGTH = 14;
const CHOPPER_FIT = CHOPPER_LENGTH / CHOPPER_RAW[2];
const CHOPPER_SIZE = [CHOPPER_RAW[0] * CHOPPER_FIT, CHOPPER_RAW[1] * CHOPPER_FIT, CHOPPER_LENGTH];
const BARRACKS_MODEL = 'models/FortSable/barracks1.glb';
const BARRACKS_RAW = [0.9993, 0.3227, 0.5101];
const BARRACKS_HEIGHT = 6.6;
const BARRACKS_FIT = BARRACKS_HEIGHT / BARRACKS_RAW[1];
const BARRACKS_SIZE = [BARRACKS_RAW[0] * BARRACKS_FIT, BARRACKS_HEIGHT, BARRACKS_RAW[2] * BARRACKS_FIT];
// East of the parade ring, midway between helipad and armoury; door faces west.
const BARRACKS_AT = {
  x: 61 + BARRACKS_SIZE[2] / 2,
  z: (PAD_AT.z + PAD_SIZE[2] / 2 + ARMOURY_AT.z - ARMOURY_SIZE[0] / 2) / 2,
};
// Door sits on local -Z; +90° yaw points that face west toward the east parade road.
const BARRACKS_YAW = Math.PI / 2;
// The rotated buildings use their local width along the road. Keep a 1 m gap
// between buildings and leave the armoury spur clear at the end of the row.
const BARRACKS_SPACING = (BARRACKS_SIZE[0] + 1) / LAYOUT_SCALE;
const BARRACKS_SITES = ['barracks', 'barracks-02', 'barracks-03'].map((id, i) => ({
  id, x: BARRACKS_AT.x, z: BARRACKS_AT.z + i * BARRACKS_SPACING,
}));
const MEDICAL_MODEL = 'models/FortSable/medical1.glb';
const MEDICAL_RAW = [1, 0.4695, 0.619];
const MEDICAL_HEIGHT = 6;
const MEDICAL_FIT = MEDICAL_HEIGHT / MEDICAL_RAW[1];
const MEDICAL_SIZE = [
  MEDICAL_RAW[0] * MEDICAL_FIT,
  MEDICAL_HEIGHT,
  MEDICAL_RAW[2] * MEDICAL_FIT,
];
// South of the hangar (left when facing its doors), apron between them.
const MEDICAL_APRON = { x: -88, z: -41, width: 36, depth: 28 };
const MEDICAL_AT = {
  x: MEDICAL_APRON.x,
  // Sit on the apron, nudged 1 m toward the hangar.
  z: MEDICAL_APRON.z - MEDICAL_APRON.depth / 2 - MEDICAL_SIZE[2] / 2 + 1,
};
// Door on local +Z faces north onto the apron toward the hangar.
const MEDICAL_SITES = [
  { id: 'medical', ...MEDICAL_AT, yaw: 0 },
  {
    id: 'medical-02',
    // The east-facing door sits just inside the apron, clear of the original entrance.
    x: MEDICAL_APRON.x - MEDICAL_APRON.width / 2 + 6 - MEDICAL_SIZE[2] / (2 * LAYOUT_SCALE),
    z: MEDICAL_APRON.z,
    yaw: Math.PI / 2,
  },
];

function roadSlab(id, x, z, length, along) {
  const size = along === 'x' ? [length, 0.08, RING_WIDTH] : [RING_WIDTH, 0.08, length];
  return box(id, 'road', null, x, z, size, BLOCK_COLORS.road, false, 'slab');
}

function spur(id, from, to) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.abs(dx) >= Math.abs(dz)) {
    return roadSlab(id, (from.x + to.x) / 2, from.z, Math.abs(dx), 'x');
  }
  return roadSlab(id, from.x, (from.z + to.z) / 2, Math.abs(dz), 'z');
}

function paradeRoads() {
  const { x, z, width, depth } = PARADE_AT;
  const mid = RING_WIDTH / 2;
  const west = x - width / 2 - RING_GAP - mid;
  const east = x + width / 2 + RING_GAP - mid + RING_WIDTH;
  const south = z - depth / 2 - RING_GAP - mid;
  const north = z + depth / 2 + RING_GAP - mid + RING_WIDTH;
  const outerWest = west - mid;
  const outerEast = east + mid;
  const outerSouth = south - mid;
  const outerNorth = north + mid;
  const reach = 0.4;
  // Carry the south ring out to the helipad spur so that T sits on one continuous slab.
  const southEast = Math.max(outerEast, PAD_AT.x + mid);
  return [
    roadSlab('parade-road-s', (outerWest + southEast) / 2, south, southEast - outerWest, 'x'),
    roadSlab('parade-road-n', x, north, outerEast - outerWest, 'x'),
    roadSlab('parade-road-w', west, z, outerNorth - outerSouth, 'z'),
    roadSlab('parade-road-e', east, z, outerNorth - outerSouth, 'z'),
    // Spurs cross the full ring-road width and stop on the far edge (no overrun onto the parade).
    spur('spur-hq', { x, z: north - mid }, { x, z: HQ_Z - HQ_SIZE[2] / 2 + reach }),
    spur('spur-hangar', { x: west + mid, z: HANGAR_AT.z }, { x: HANGAR_AT.x + HANGAR_SIZE[2] / 2 - reach, z: HANGAR_AT.z }),
    spur('spur-armoury-n', { x: east, z: north - mid }, { x: east, z: ARMOURY_AT.z + mid }),
    spur('spur-armoury', { x: east - mid, z: ARMOURY_AT.z }, { x: ARMOURY_AT.x - ARMOURY_SIZE[2] / 2 + 3, z: ARMOURY_AT.z }),
    spur('spur-helipad', { x: PAD_AT.x, z: south + mid }, { x: PAD_AT.x, z: PAD_AT.z + PAD_SIZE[2] / 2 - 2.5 }),
    spur('spur-bunker-01', { x: BUNKER_01.x, z: north - mid }, { x: BUNKER_01.x, z: BUNKER_01.z - BUNKER_SIZE[2] / 2 + reach }),
    spur(
      'spur-bunker-02',
      { x: DRIVE_ROAD_X_LAYOUT + DRIVE_HALF, z: BUNKER_02.z },
      { x: BUNKER_02.x - BUNKER_SIZE[2] / 2 + reach, z: BUNKER_02.z },
    ),
    ...BARRACKS_SITES.map((site) => spur(`spur-${site.id}`, { x: east - mid, z: site.z }, {
      x: site.x - BARRACKS_SIZE[2] / 2 + 3,
      z: site.z,
    })),
    spur('spur-medical-n', { x: west, z: south - mid }, {
      x: west,
      z: MEDICAL_APRON.z + mid,
    }),
    spur('spur-medical', { x: west + mid, z: MEDICAL_APRON.z }, {
      x: MEDICAL_APRON.x + MEDICAL_APRON.width / 2 - mid,
      z: MEDICAL_APRON.z,
    }),
    spur('spur-hangar-02', { x: west + mid, z: HANGAR_02_Z }, {
      x: HANGAR_AT.x + 3.2 - reach, // Keep the existing road end under the new hangar.
      z: HANGAR_02_Z,
    }),
    medicalApron(),
  ];
}

function medicalApron() {
  const record = box(
    'medical-apron',
    'road',
    null,
    MEDICAL_APRON.x,
    MEDICAL_APRON.z,
    [MEDICAL_APRON.width, 0.08, MEDICAL_APRON.depth],
    BLOCK_COLORS.road,
    false,
    'slab',
  );
  record.debris = true;
  return record;
}

function helipad() {
  const record = box('helipad', 'building', 'HELIPAD', PAD_AT.x, PAD_AT.z, PAD_SIZE, BLOCK_COLORS.helipad, true, 'helipad');
  record.model = PAD_MODEL;
  // Sink the pad so the deck sits closer to surrounding ground.
  if (PAD_SINK) record.position.y -= PAD_SINK;
  // Colliders come from pad1.glb MAIN after the model is placed.
  record.segmentColliders = true;
  return record;
}

function chopper() {
  // Tip onto its side so the rotor mast hangs out past the east rim.
  // The AABB includes the rotor disk, so sit by fuselage height, not tip-to-tip.
  const padFeet = GROUND + 0.04 - PAD_SINK;
  const deck = padFeet + 0.249 * PAD_FIT;
  const size = [CHOPPER_SIZE[1], CHOPPER_SIZE[0], CHOPPER_SIZE[2]];
  const east = PAD_AT.x + PAD_SIZE[0] / 2;
  const fuselageHalf = CHOPPER_SIZE[1] * 0.28;
  const record = box(
    'chopper',
    'prop',
    null,
    east - size[0] * 0.15,
    PAD_AT.z,
    size,
    BLOCK_COLORS.barrier,
    true,
  );
  record.model = CHOPPER_MODEL;
  record.keepScale = true;
  record.modelScale = CHOPPER_FIT;
  record.rotationZ = -Math.PI / 2;
  record.position.y = deck + fuselageHalf;
  return record;
}

function messBuilding() {
  const record = box(
    'mess', 'building', 'Mess Hall',
    -41.6 / LAYOUT_SCALE, 69.6 / LAYOUT_SCALE,
    MESS_RAW.map((dimension) => dimension * MESS_FIT),
    BLOCK_COLORS.barracks, true,
  );
  record.position.y -= 1;
  record.model = MESS_MODEL;
  record.rotationY = Math.PI / 2;
  record.keepScale = true;
  record.modelScale = MESS_FIT;
  record.meshCollider = true;
  return record;
}

function bunkerBuilding(id, label, at, yaw) {
  const record = box(id, 'bunker', label, at.x, at.z, BUNKER_SIZE, BLOCK_COLORS.bunker, true);
  record.position.y += 0.7;
  record.model = BUNKER_MODEL;
  record.rotationY = yaw;
  // Collider from placed mesh AABB (layout box includes eaves / burial volume).
  record.meshCollider = true;
  record.collider = null;
  return record;
}

function armouryBuilding() {
  const record = box(
    'armoury',
    'building',
    'ARMOURY',
    ARMOURY_AT.x,
    ARMOURY_AT.z,
    ARMOURY_SIZE,
    BLOCK_COLORS.armoury,
    true,
  );
  record.model = ARMOURY_MODEL;
  record.rotationY = ARMOURY_YAW;
  record.lighten = 0.3;
  // Collider from placed mesh AABB — layout box is larger than the walls.
  record.meshCollider = true;
  record.collider = null;
  return record;
}

function barracksBuilding({ id, x, z }) {
  const record = box(
    id,
    'building',
    'Baracks',
    x,
    z,
    BARRACKS_SIZE,
    BLOCK_COLORS.barracks,
    true,
  );
  record.model = BARRACKS_MODEL;
  record.rotationY = BARRACKS_YAW;
  // Collider is built from the placed mesh AABB (see fortSableBlockout placeOnce).
  record.meshCollider = true;
  record.collider = null;
  return record;
}

function medicalBuilding({ id, x, z, yaw }) {
  const record = box(
    id,
    'building',
    'Hospital',
    x,
    z,
    MEDICAL_SIZE,
    BLOCK_COLORS.medical,
    true,
  );
  record.model = MEDICAL_MODEL;
  record.rotationY = yaw;
  // Collider is built from the placed mesh AABB (see fortSableBlockout placeOnce).
  record.meshCollider = true;
  record.collider = null;
  return record;
}

function hangarBuilding({ id, z }) {
  const record = box(
    id,
    'building',
    null,
    HANGAR_AT.x,
    z,
    HANGAR_SIZE,
    BLOCK_COLORS.hangar,
    true,
  );
  record.model = HANGAR_MODEL;
  record.rotationY = HANGAR_YAW;
  // Shell walls + door slab are built in fortSableBlockout (open doors clear the east face).
  record.hangarShell = true;
  record.collider = null;
  return record;
}

const HANGAR_SWITCH_MODEL = 'models/FortSable/switch1.glb';
const HANGAR_SWITCH_RAW = [0.6551, 1, 0.6552];
const HANGAR_SWITCH_FIT = 1.4;
const HANGAR_SWITCH_SIZE = [
  HANGAR_SWITCH_RAW[0] * HANGAR_SWITCH_FIT,
  HANGAR_SWITCH_RAW[1] * HANGAR_SWITCH_FIT,
  HANGAR_SWITCH_RAW[2] * HANGAR_SWITCH_FIT,
];
// Surveyed on the first hangar. Reuse its offsets for the other bays.
const HANGAR_SWITCH_POSES = [
  { suffix: '-switch', x: -58.857401006966455, y: GROUND + 0.04, z: 4.229423366910977, yaw: Math.PI / 2 },
  { suffix: '-switch-b', x: -60.573679956802856, y: 4.075566946774557, z: 2.400000000000001, yaw: Math.PI * 1.5 },
];
// Design Mode placement for the first hangar's external switch, shifted 0.02 m into the wall.
// The hangar front faces east, so that shift is toward negative X.
// The other hangars reuse the same size and the same offset from this hangar.
const HANGAR_SWITCH_WALL_INSET = 0.02;
const HANGAR_SWITCH_MATRIX = [
  9.557517847866463e-17, 0, -0.4304323381823827, 0,
  0, 0.4267087632853471, 0, 0,
  0.5421337244702037, 0, 1.2037786866652216e-16, 0,
  -59.82659092100633 - HANGAR_SWITCH_WALL_INSET, 5.689777304238349, 2.0888310589371817, 1,
];
const HANGAR_SWITCH_BOUNDS = {
  center: { x: -59.82682137415121 - HANGAR_SWITCH_WALL_INSET, y: 6.096014738749888, z: 2.088900553995006 },
  size: { x: 0.4030042484191867, y: 0.8101639505587697, z: 0.39741940847908275 },
};
// Design Mode placement for the first hangar's internal switch.
// The other hangars reuse the same size and the same offset from this hangar.
const HANGAR_SWITCH_B_MATRIX = [
  -9.557517847866463e-17, 0, 0.4304323381823827, 0,
  0, 0.4267087632853471, 0, 0,
  -0.5421337244702037, 0, -1.2037786866652216e-16, 0,
  -60.26454174462785, 5.36286264691225, 1.7489714009895612, 1,
];
const HANGAR_SWITCH_B_BOUNDS = {
  center: { x: -60.26431129148297, y: 5.7691000814237885, z: 1.7489019059317368 },
  size: { x: 0.4030042484191867, y: 0.8101639505587697, z: 0.3974194084790825 },
};

function placeHangarSwitch(record, matrix, bounds, zShift) {
  const worldMatrix = [...matrix];
  worldMatrix[14] += zShift;
  record.worldMatrix = worldMatrix;
  record.castShadow = false;
  record.receiveShadow = false;
  record.position.x = bounds.center.x / LAYOUT_SCALE;
  record.position.y = bounds.center.y;
  record.position.z = (bounds.center.z + zShift) / LAYOUT_SCALE;
  record.size = { ...bounds.size };
  record.rotationY = 0;
  record.collider = {
    position: { ...record.position },
    size: { ...record.size },
    rotationY: 0,
  };
}

function hangarSwitches({ id, z }) {
  return HANGAR_SWITCH_POSES.map((pose) => {
    const record = box(
      `${id}${pose.suffix}`, 'prop', null,
      pose.x / LAYOUT_SCALE, z + (pose.z - HANGAR_FRONT.z) / LAYOUT_SCALE,
      HANGAR_SWITCH_SIZE, BLOCK_COLORS.barrier, true,
    );
    record.model = HANGAR_SWITCH_MODEL;
    record.keepScale = true;
    record.modelScale = HANGAR_SWITCH_FIT;
    record.rotationY = pose.yaw;
    record.position.y = pose.y + HANGAR_SWITCH_SIZE[1] / 2;
    record.hangarSwitchFor = id;
    const zShift = (z - HANGARS[0].z) * LAYOUT_SCALE;
    if (pose.suffix === '-switch') placeHangarSwitch(record, HANGAR_SWITCH_MATRIX, HANGAR_SWITCH_BOUNDS, zShift);
    else placeHangarSwitch(record, HANGAR_SWITCH_B_MATRIX, HANGAR_SWITCH_B_BOUNDS, zShift);
    return record;
  });
}

const HANGAR_PUMPS_MODEL = 'models/FortSable/pumps1.glb';
const HANGAR_PUMPS_SIZE = [
  1.8467180728912354,
  1.9045228695031255,
  0.775212436914444,
];
// Inside each hangar, against the rear wall and to the side opposite the existing equipment.
const HANGAR_PUMPS_OFFSET = { x: -6.1, z: 5.6 };
// Transform copied from Design Mode for the pumps in the first hangar.
// The position is the object origin in world metres.
// The pumps in the other hangars use the same position relative to their hangar.
const HANGAR_01_PUMPS_TRANSFORM = {
  position: { x: -72.84963025748729, y: 4.205712108425712, z: 3.1082183436103854 },
  scale: { x: 1.2552588326887695, y: 1.2047272480901992, z: 1 },
};
const HANGAR_PUMPS_MIN = [-0.9239140152931213, -0.003848407184705138, -0.3879759609699249];

function hangarPumps({ id, z }) {
  const record = box(
    `${id}-pumps`, 'prop', null,
    HANGAR_AT.x + HANGAR_PUMPS_OFFSET.x / LAYOUT_SCALE,
    z + HANGAR_PUMPS_OFFSET.z / LAYOUT_SCALE,
    HANGAR_PUMPS_SIZE, BLOCK_COLORS.barrier, true,
  );
  record.model = HANGAR_PUMPS_MODEL;
  record.keepScale = true;
  record.modelScale = 1;
  record.rotationY = HANGAR_YAW;
  record.material = 'metal';
  const { position, scale } = HANGAR_01_PUMPS_TRANSFORM;
  const localCenterX = (HANGAR_PUMPS_MIN[0] + HANGAR_PUMPS_SIZE[0] / 2) * scale.x;
  const localCenterZ = (HANGAR_PUMPS_MIN[2] + HANGAR_PUMPS_SIZE[2] / 2) * scale.z;
  // A yaw of 90 degrees maps local Z to world X and local -X to world Z.
  // Placement centres the bounds, so compensate for the offset of the model origin.
  record.position.x = (position.x + localCenterZ) / LAYOUT_SCALE;
  record.position.z = (position.z - localCenterX) / LAYOUT_SCALE + (z - HANGAR_AT.z);
  record.size = {
    x: HANGAR_PUMPS_SIZE[0] * scale.x,
    y: HANGAR_PUMPS_SIZE[1] * scale.y,
    z: HANGAR_PUMPS_SIZE[2] * scale.z,
  };
  const bottom = position.y + HANGAR_PUMPS_MIN[1] * scale.y;
  record.position.y = bottom + record.size.y / 2;
  record.modelScaleAxes = { ...scale };
  return record;
}

const HANGAR_TYRE_MODEL = 'models/equipment/tyre1.glb';
// The Hellhound exterior applies this uniform scale to its wheel models.
// tyre1.glb contains the same wheel geometry, so the same scale gives the same tyre size.
const HANGAR_TYRE_SCALE = 3.5840358409223514;
// Bounds of tyre1.glb at the Hellhound scale, after a rotation of 90 degrees around Z.
// The rotation puts the axle of the tyre in the vertical direction.
const HANGAR_TYRE_PLACED_SIZE = [
  0.5130731458546727 * HANGAR_TYRE_SCALE,
  0.1260877308147097 * HANGAR_TYRE_SCALE,
  0.32591124876418576 * HANGAR_TYRE_SCALE,
];
// The pile nearest the entrance has three tyres. The pile farther inside has two tyres.
const HANGAR_TYRE_PILES = [3, 2];
const HANGAR_TYRE_PILE_GAP = 0.3;
// Outer front face of hangar 1, in world metres.
const HANGAR_01_FRONT_X = -59.66523862170628;
// Inside face of the wall on the left when looking into hangar 1 from the entrance.
const HANGAR_01_LEFT_WALL_Z = 4.583;
const HANGAR_TYRE_WALL_GAP = 0.15;

function hangarTyres() {
  const centerZ = HANGAR_01_LEFT_WALL_Z - HANGAR_TYRE_WALL_GAP - HANGAR_TYRE_PLACED_SIZE[2] / 2;
  let frontEdgeX = HANGAR_01_FRONT_X - 2;
  let number = 0;
  const records = [];
  for (const count of HANGAR_TYRE_PILES) {
    const centerX = frontEdgeX - HANGAR_TYRE_PLACED_SIZE[0] / 2;
    for (let index = 0; index < count; index += 1) {
      number += 1;
      const record = box(
        `hangar-tyre-${number}`, 'prop', null,
        centerX / LAYOUT_SCALE,
        centerZ / LAYOUT_SCALE,
        HANGAR_TYRE_PLACED_SIZE, BLOCK_COLORS.barrier, true,
      );
      record.model = HANGAR_TYRE_MODEL;
      record.keepScale = true;
      // Use the Hellhound wheel scale and the parts stored in tyre1.glb.
      record.modelScale = HANGAR_TYRE_SCALE;
      record.rotationZ = Math.PI / 2;
      record.material = 'rubber';
      // The tyre mesh is rotated. Use its vertices so the bottom tyre rests on the floor.
      record.preciseBounds = true;
      // Keep the collision shape within the tyre. Low objects otherwise receive a sloped apron.
      record.boxCollider = true;
      record.movable = true;
      record.pickable = true;
      record.position.y = GROUND + HANGAR_TYRE_PLACED_SIZE[1] * (index + 0.5);
      records.push(record);
    }
    frontEdgeX -= HANGAR_TYRE_PLACED_SIZE[0] + HANGAR_TYRE_PILE_GAP;
  }
  return records;
}

// Workbench copied from Design Mode. The matrix is the world matrix of the imported bench1.glb root.
// It is placed in the first hangar only.
const HANGAR_01_WORKBENCH_MATRIX = [
  -1.29971338138714, 0.010684182648387486, 0.039325506939962826, 0,
  0.008908048503387774, 1.0782430437210198, 0.0014688742224817683, 0,
  -0.030229946789177026, 0.0016114092628590716, -0.9995416718062895, 0,
  -67.09217714885963, 4.038649167178431, 3.730038969392714, 1,
];

function hangarWorkbench() {
  const record = box(
    'hangar-workbench', 'prop', null,
    -67.08517578180285 / LAYOUT_SCALE,
    3.730236078731905 / LAYOUT_SCALE,
    [2.516282825955244, 1.737473444344026, 0.9963859452636932], BLOCK_COLORS.barrier, true,
  );
  record.model = 'models/equipment/bench1.glb';
  record.worldMatrix = [...HANGAR_01_WORKBENCH_MATRIX];
  record.orientedColliderMesh = 'model';
  record.material = 'metal';
  record.castShadow = false;
  record.receiveShadow = false;
  record.position.y = 4.896477067432055;
  return record;
}

// Cutter copied from Design Mode. The matrix is the world matrix of the imported cutter1.glb root.
// It is placed in the first hangar only.
const HANGAR_01_CUTTER_MATRIX = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  -65.18424861458685, 4, -12.296296793888311, 1,
];

// tanks1.glb copied from Design Mode, then scaled uniformly so the placed height is 5 m.
// That is twice the previous 2.5 m placement. The origin stays on the copied world transform.
// The base of the model is that origin.
const TANKS_MODEL = 'models/FortSable/tanks1.glb';
const TANKS_RAW_SIZE = [1.8677664995193481, 0.8795548677444458, 1.9001750946044922];
const TANKS_HEIGHT = 5;
const TANKS_SCALE = TANKS_HEIGHT / TANKS_RAW_SIZE[1];
const TANKS_ORIGIN = { x: -1.3843174111715904, y: 4, z: 35.36884231520428 };
const TANKS_RAW_CENTER = [
  -0.001047372817993164,
  TANKS_RAW_SIZE[1] / 2,
  0.0005636811256408691,
];

function fuelTanks() {
  const size = TANKS_RAW_SIZE.map((value) => value * TANKS_SCALE);
  const centerX = TANKS_ORIGIN.x + TANKS_RAW_CENTER[0] * TANKS_SCALE;
  const centerZ = TANKS_ORIGIN.z + TANKS_RAW_CENTER[2] * TANKS_SCALE;
  const record = box(
    'tanks-1', 'prop', null,
    centerX / LAYOUT_SCALE,
    centerZ / LAYOUT_SCALE,
    size, BLOCK_COLORS.barrier, true,
  );
  record.model = TANKS_MODEL;
  record.keepScale = true;
  record.modelScale = TANKS_SCALE;
  record.worldMatrix = [
    TANKS_SCALE, 0, 0, 0,
    0, TANKS_SCALE, 0, 0,
    0, 0, TANKS_SCALE, 0,
    TANKS_ORIGIN.x, TANKS_ORIGIN.y, TANKS_ORIGIN.z, 1,
  ];
  record.orientedColliderMesh = 'model';
  record.material = 'metal';
  record.castShadow = false;
  record.receiveShadow = false;
  record.position.y = TANKS_ORIGIN.y + TANKS_RAW_CENTER[1] * TANKS_SCALE;
  return record;
}

function hangarCutter() {
  const record = box(
    'hangar-cutter', 'prop', null,
    -65.18365435627844 / LAYOUT_SCALE,
    -12.295975018213491 / LAYOUT_SCALE,
    [1.2188457250595093, 1.9004648923873901, 0.8661247491836548], BLOCK_COLORS.barrier, true,
  );
  record.model = 'models/equipment/cutter1.glb';
  record.worldMatrix = [...HANGAR_01_CUTTER_MATRIX];
  record.orientedColliderMesh = 'model';
  record.material = 'metal';
  record.castShadow = false;
  record.receiveShadow = false;
  record.position.y = 4.950232446193695;
  return record;
}

const CANON_MODEL = 'models/FortSable/canon1.glb';
const CANON_RAW = [0.6399, 0.5186, 1];
const CANON_LENGTH = 2.4;
const CANON_FIT = CANON_LENGTH / CANON_RAW[2];
const CANON_SIZE = [CANON_RAW[0] * CANON_FIT, CANON_RAW[1] * CANON_FIT, CANON_LENGTH];
const HQ_DOOR = { x: 0.011, half: 0.1055 };

const GEN_MODEL = 'models/equipment/gen1.glb';
const GEN_AT = { x: -6, z: 87.4 };
const GEN_PAD = [6.4, 0.08, 6.4];
const GEN_SPACING = 4.5;
const GEN_SITES = [
  { suffix: '', offset: 0 },
  { suffix: '-02', offset: -GEN_SPACING },
  { suffix: '-03', offset: GEN_SPACING },
].map(({ suffix, offset }) => ({
  suffix, x: GEN_AT.x + offset / LAYOUT_SCALE, z: GEN_AT.z,
}));
const GENERATOR_ARRAY_PLACE = {
  id: 'generator', // Retain the original discovery ID for existing saves.
  label: 'Generator Array',
  x: GEN_AT.x * LAYOUT_SCALE,
  y: GROUND,
  z: GEN_AT.z * LAYOUT_SCALE,
  hx: GEN_SPACING + GEN_PAD[0] * LAYOUT_SCALE / 2,
  hz: GEN_PAD[2] * LAYOUT_SCALE / 2,
};

function generatorPad({ suffix, x, z }) {
  return box(`gen-pad${suffix}`, 'road', null, x, z, GEN_PAD, BLOCK_COLORS.road, false, 'slab');
}

// Design Mode transform of generator-02. The same scale and height apply to each generator.
const GENERATOR_SCALE = [2.2635396234878935, 3.041836702557628, 2.627199604842616];
const GENERATOR_ORIGIN_Y = 3.6700000000000004;
const GENERATOR_ORIGIN_OFFSET = {
  x: 0.0012245600521527678,
  z: 0.001199521373266066,
};
const GENERATOR_BOUNDS_SIZE = [2.2049786933803652, 4.546399658205587, 4.987764667270227];
const GENERATOR_BOUNDS_CENTER_Y = 5.943199829102793;

function generator({ suffix, x, z }) {
  const record = box(`generator${suffix}`, 'prop', null, x, z, GENERATOR_BOUNDS_SIZE, BLOCK_COLORS.barrier, true);
  const originX = x * LAYOUT_SCALE + GENERATOR_ORIGIN_OFFSET.x;
  const originZ = z * LAYOUT_SCALE + GENERATOR_ORIGIN_OFFSET.z;
  record.model = GEN_MODEL;
  record.keepScale = true;
  record.modelScaleAxes = {
    x: GENERATOR_SCALE[0],
    y: GENERATOR_SCALE[1],
    z: GENERATOR_SCALE[2],
  };
  record.worldMatrix = [
    GENERATOR_SCALE[0], 0, 0, 0,
    0, GENERATOR_SCALE[1], 0, 0,
    0, 0, GENERATOR_SCALE[2], 0,
    originX, GENERATOR_ORIGIN_Y, originZ, 1,
  ];
  record.orientedColliderMesh = 'model';
  record.material = 'metal';
  record.castShadow = false;
  record.receiveShadow = false;
  record.position.y = GENERATOR_BOUNDS_CENTER_Y;
  return record;
}

function satelliteDish() {
  // The placement is specified in world metres at the centre of the base.
  const raw = [1.24294209, 1.15728295, 1.90167129];
  const height = 15;
  const scale = height / raw[1];
  const size = [raw[0] * scale, height, raw[2] * scale];
  const record = box(
    'satellite-dish', 'prop', 'Satellite Array',
    84.9 / LAYOUT_SCALE, 92.4 / LAYOUT_SCALE, size, BLOCK_COLORS.barrier, true,
  );
  record.model = 'models/FortSable/sat1.glb';
  record.keepScale = true;
  record.modelScale = scale;
  record.position.y = 3.9 + height / 2;
  // Layout box fills the dish swing volume; fit the solid to the mast/dish mesh.
  record.meshCollider = true;
  record.collider = null;
  return record;
}

function controlTower() {
  const raw = [1.80808902, 1.89840221, 1.11501431];
  const height = 15;
  const scale = height / raw[1];
  const x = 74.3 / LAYOUT_SCALE, z = -10.7 / LAYOUT_SCALE;
  const size = [raw[0] * scale, height, raw[2] * scale];
  const record = box('control-1', 'building', 'Control Tower', x, z, size, BLOCK_COLORS.building, true);
  record.model = 'models/FortSable/control1.glb';
  record.keepScale = true;
  record.modelScale = scale;
  record.rotationY = Math.PI / 2;
  // Layout size is a loose survey AABB; collider follows the placed mesh.
  record.meshCollider = true;
  record.collider = null;
  return record;
}

function canon(id, side, fallen) {
  const doorX = HQ_DOOR.x * HQ_FIT;
  const jamb = doorX + side * HQ_DOOR.half * HQ_FIT;
  const front = HQ_Z - HQ_SIZE[2] / 2;
  const x = jamb + side * (0.5 + CANON_SIZE[0] / 2);
  const z = front - 0.35 - CANON_SIZE[2] / 2;
  const size = fallen
    ? [CANON_SIZE[1], CANON_SIZE[0], CANON_SIZE[2]]
    : CANON_SIZE;
  const record = box(id, 'prop', null, x, z, size, BLOCK_COLORS.barrier, true);
  record.model = CANON_MODEL;
  record.keepScale = true;
  record.modelScale = CANON_FIT;
  record.rotationY = Math.PI;
  if (fallen) record.rotationZ = Math.PI / 2;
  return record;
}

function hqBuilding() {
  const record = box('hq', 'building', 'HQ', 0, HQ_Z, HQ_SIZE, BLOCK_COLORS.hq, true);
  record.model = HQ_MODEL;
  record.position.y -= 1;
  // File bounds include roof and foundation lips; mesh AABB + strong Z inset.
  record.meshCollider = true;
  record.collider = null;
  record.colliderInset = { x: 0.88, y: 0.96, z: 0.7 };
  return record;
}

function paradeFlag([corner, east, north]) {
  const fit = FLAG_HEIGHT / FLAG_RAW[1];
  const { x, z, width, depth } = PARADE_AT;
  const id = `parade-flag-${corner}`;
  const record = box(
    id,
    'flag',
    null,
    x + east * (width / 2 - FLAG_CORNER_INSET),
    z + north * (depth / 2 - FLAG_CORNER_INSET),
    FLAG_RAW.map((value) => value * fit),
    BLOCK_COLORS.parade,
    false,
  );
  record.model = FLAG_MODEL;
  const scaleX = record.size.x / FLAG_MESH[0];
  const scaleZ = record.size.z / FLAG_MESH[2];
  record.pole = {
    id: `${id}-pole`,
    position: {
      x: record.position.x + FLAG_POLE.x * scaleX / LAYOUT_SCALE,
      y: record.position.y,
      z: record.position.z + FLAG_POLE.z * scaleZ / LAYOUT_SCALE,
    },
    size: {
      x: FLAG_POLE.width * scaleX,
      y: record.size.y,
      z: FLAG_POLE.depth * scaleZ,
    },
    rotationY: 0,
  };
  record.movable = true;
  return record;
}

function box(id, type, label, x, z, size, color, solid, shape = 'box') {
  const height = size[1];
  const sunk = type === 'bunker' ? 0.7 : 0;
  const lift = shape === 'slab' || shape === 'helipad' ? 0.04 : 0;
  return {
    id,
    type,
    label,
    position: { x, y: GROUND - sunk + lift + height / 2, z },
    size: { x: size[0], y: height, z: size[2] },
    rotationY: 0,
    shape,
    color,
    solid,
    model: null,
    doors: [],
  };
}

const southwestTower = tower('tower-sw', 'GUARD TOWER SW', -140, -140, {
  model: TOWER2_MODEL,
  size: TOWER2_SIZE,
  keepScale: true,
  modelScale: TOWER2_FIT,
});

// The high side of tower3 rests against tower2. The low end rests on the floor.
const leaningTower = box(
  'tower-fallen', 'prop', null,
  southwestTower.position.x + 5.58 / LAYOUT_SCALE,
  southwestTower.position.z + 1.5 / LAYOUT_SCALE,
  [6.33, 7.20, 8.04], BLOCK_COLORS.tower, true,
);
leaningTower.model = TOWER3_MODEL;
leaningTower.keepScale = true;
leaningTower.modelScale = TOWER2_FIT;
leaningTower.rotationZ = -52 * Math.PI / 180;
leaningTower.orientedColliderMesh = 'tripo_part_0';

// Fixed debris positions. Coordinates are world metres after the layout scale.
// Each entry is [model number, world X, world Z, yaw in radians].
const DEBRIS_MODELS = {
  1: { file: 'models/desert/debris1.glb', size: [0.16016130149364471, 0.13490005891799228, 0.23971450328826904] },
  2: { file: 'models/desert/debris2.glb', size: [0.1934066116809845, 0.10001541853125673, 0.7836523652076721] },
  3: { file: 'models/desert/debris3.glb', size: [0.9707220494747162, 0.05730484309606254, 1.080850899219513] },
  4: { file: 'models/desert/debris4.glb', size: [0.07934266701340675, 0.054985855298582464, 0.3399825245141983] },
};

/** Top of the parade ground slab. */
const PARADE_TOP = GROUND + 0.04 + PARADE_SLAB;

const PARADE_DEBRIS = [
  [1, -27, 36.5, 0.35],
  [2, -15, 36.5, 1.20],
  [3, -3, 36.5, 2.45],
  [4, 12, 36.5, 0.80],
  [1, 26, 36.5, 1.95],
  [2, -27, -6.5, 2.80],
  [3, -14, -6.5, 0.15],
  [4, -1, -6.5, 1.55],
  [1, 13, -6.5, 2.20],
  [2, 27, -6.5, 0.60],
  [3, -33.5, -1, 1.05],
  [4, -33.5, 7, 2.65],
  [1, -33.5, 16, 0.45],
  [2, -33.5, 25, 1.75],
  [3, -33.5, 32, 2.95],
  [4, 33.5, -1, 1.35],
  [1, 33.5, 8, 0.25],
  [2, 33.5, 17, 2.10],
  [3, 33.5, 24, 0.95],
  [4, 33.5, 32, 1.65],
];

const CAMP_DEBRIS = [
  [1, -88, 82, 0.50],
  [2, -70, 88, 1.40],
  [3, -50, 91, 2.30],
  [4, -24, 88, 0.10],
  [1, -18, 72, 1.85],
  [2, 18, 88, 2.70],
  [3, 34, 78, 0.75],
  [4, 48, 90, 1.15],
  [1, 62, 76, 2.05],
  [2, 96, 70, 0.30],
  [3, 92, 42, 1.60],
  [4, 88, 18, 2.55],
  [1, 90, -8, 0.90],
  [2, 94, -36, 1.25],
  [3, 86, -88, 2.15],
  [4, 70, -86, 0.65],
  [1, 42, -91, 1.50],
  [2, -12, -92, 2.85],
  [3, -30, -86, 0.20],
  [4, -48, -72, 1.70],
  [1, -88, -70, 2.40],
  [2, -94, -46, 1.00],
  [3, -92, -12, 0.40],
  [4, -90, 18, 1.90],
  [1, -88, 48, 2.60],
  [2, -52, 48, 0.55],
  [3, 64, 32, 1.30],
  [4, 66, -24, 2.25],
  [1, -22, -24, 0.85],
  [2, 36, -18, 1.45],
  [1, -39.95, -94.44, 1.51],
  [2, -81.73, -69.9, 4.11],
  [3, 12.58, 91.5, 4.61],
  [2, 83.5, -29.63, 4.37],
  [3, 67.43, 30, 5.29],
  [1, 36.08, -59.6, 3.24],
  [4, 45.93, 76.56, 4.55],
  [4, -42.08, -51.3, 3.62],
  [3, -72.75, -53.52, 2.32],
  [4, 30.94, -17.66, 2.7],
  [4, 13.21, -36.76, 0.86],
  [1, 37.08, -68.48, 0.87],
  [1, -31.32, 49.53, 4.42],
  [2, -34.79, -52.1, 1.03],
  [1, 74.26, -30.06, 1.2],
  [3, 60.02, 22.05, 1.3],
  [4, -91.71, 45.86, 5.97],
  [4, -52.75, 77.99, 0.36],
  [2, 79.11, -29.95, 2.29],
  [4, -38.82, -53.12, 3],
  [3, 76.63, 0.64, 5.24],
  [3, 21.48, -34.73, 3.46],
  [2, 91.63, 25.13, 3.82],
  [2, -16.4, 59.64, 3.42],
  [3, -19.31, 49.5, 4.86],
  [1, 41.99, -85.22, 2.63],
  [1, -9.26, -24.83, 3.54],
  [2, -88.89, -4.72, 5.9],
  [2, 3.54, 67.43, 3.1],
  [2, -53.58, 14.95, 1.4],
  [4, -79.09, 2.18, 2.91],
  [1, 28.27, -86.57, 1.08],
  [2, -92.1, -85.58, 6.21],
  [1, 31.33, -92.75, 1.05],
  [4, -74.78, 7.65, 4.54],
  [3, 61.9, -30.83, 6.01],
  [3, 69.04, 74.21, 2.63],
  [3, 42.8, 29.85, 0.16],
  [1, -42.58, 6.09, 4.39],
  [2, -46.92, -19.29, 3.5],
  [3, 63.73, 93.99, 0.31],
  [4, 3.1, -71.75, 3.86],
  [4, -46.11, -12.17, 2.75],
  [4, 30.53, 52.36, 2.39],
  [1, -58.07, 71.81, 0.18],
  [1, 86.53, -50.08, 0.38],
  [3, 61.48, 35.67, 3.67],
  [2, -32.03, 89.56, 3.71],
  [4, 89.15, 9.46, 6.24],
  [2, 38.15, 77.12, 3.92],
  [3, 71.44, -79.75, 1.43],
  [3, 80.59, 3.32, 5.75],
  [1, -26.55, 62.69, 5.72],
  [3, -13.05, -51.17, 6.23],
  [3, 2.63, -81.73, 3.43],
  [2, -82.43, 34.48, 4.33],
  [3, 10.49, 76.7, 1.98],
  [2, 93.82, 65.05, 5.57],
  [3, -80.08, 20, 1.14],
  [2, -46.11, 52.93, 2],
  [2, -56.25, 0.89, 4],
  [3, -89.34, -30.17, 3.68],
  [4, -50.75, -11.54, 0.03],
  [1, -93.68, 77.11, 3.64],
  [3, -43.09, -0.84, 1.67],
  [3, -91.02, 51.8, 4.71],
  [1, -80.33, -63.09, 2.59],
  [3, -42.74, 87.9, 1.06],
  [3, -55.13, -65.74, 0.76],
  [1, -66.75, -92.72, 3.42],
  [1, 73.01, 74.25, 3.31],
  [3, -53.83, 90.6, 0.05],
  [4, 26.72, -90, 3.02],
  [4, 15.13, -20.22, 5.74],
  [3, 27.54, -24.88, 2.69],
  [1, -50.51, 30.42, 5.23],
  [1, -60.72, 89.72, 3.19],
  [4, -1.33, -51.94, 5.42],
  [4, 58.78, 6.21, 2.35],
  [4, 61.74, -24.98, 4.85],
  [1, -53.98, 32.77, 1.33],
  [1, -84.13, 0.63, 3.41],
  [3, -14.82, 62.27, 4.63],
  [4, 67.51, 89.1, 5.9],
  [4, 55.92, 80.33, 5.74],
  [2, -31.27, -82.92, 2.45],
  [1, -50.62, 88.52, 1.83],
  [1, 26.73, 72.19, 5.53],
  [2, 37.73, -24.81, 0.55],
  [1, 32.61, 53.64, 0.07],
  [1, -49.97, 54.16, 3.71],
  [2, -73.17, 82.73, 3.95],
  [3, -26.81, -37.18, 2.18],
  [3, 84.06, 5.8, 2.79],
  [2, -64.61, 70.49, 3.3],
  [4, 26.41, 75.6, 2.91],
  [4, 51.63, 76.15, 5.98],
  [2, -86, -58.89, 1.18],
  [4, 24.56, 77.7, 5.29],
  [3, 42.72, -19.52, 6.06],
];

function debrisPlacement(area, [model, x, z, yaw], index, surface) {
  const spec = DEBRIS_MODELS[model];
  const id = `${area}-debris-${String(index + 1).padStart(2, '0')}`;
  // The layout scale changes X and Z later. Divide here so the stored world position stays fixed.
  const record = box(id, 'prop', null, x / LAYOUT_SCALE, z / LAYOUT_SCALE, spec.size, BLOCK_COLORS.barrier, false);
  record.model = spec.file;
  record.keepScale = true;
  record.modelScale = 1;
  record.rotationY = yaw;
  record.position.y = surface + spec.size[1] / 2;
  record.debris = true;
  record.debrisArea = area;
  record.alwaysVisible = true;
  record.castShadow = false;
  record.receiveShadow = true;
  return record;
}

function debrisPlacements() {
  return [
    ...PARADE_DEBRIS.map((spot, index) => debrisPlacement('parade', spot, index, PARADE_TOP)),
    ...CAMP_DEBRIS.map((spot, index) => debrisPlacement('camp', spot, index, GROUND)),
  ];
}

export const PLACEMENTS = [
  fence('fence-n', 0, 140, 280, 'x'),
  fence('fence-w', -140, 0, 280, 'z'),
  southGateFence('fence-sw', -COMPOUND.maxX, SW_GATE_X - GATE_OPEN),
  southGateFence('fence-se', SW_GATE_X + GATE_OPEN, COMPOUND.maxX),
  eastGateFence('fence-es', -COMPOUND.maxX, EAST_GATE_Z - GATE_OPEN),
  eastGateFence('fence-en', EAST_GATE_Z + GATE_OPEN, COMPOUND.maxX),
  mainGate(),
  eastGate(),

  tower('tower-nw', 'GUARD TOWER NW', -140, 140),
  tower('tower-ne', 'GUARD TOWER NE', 140, 140),
  southwestTower,
  leaningTower,
  tower('tower-se', 'GUARD TOWER SE', 140, -140, {
    model: TOWER4_MODEL,
    size: TOWER4_SIZE,
    keepScale: true,
    modelScale: TOWER4_FIT,
  }),

  checkpoint('checkpoint-gate', GATE_Z, SW_GATE_X),
  barrier('barrier-gate', GATE_Z, SW_GATE_X),
  gatePad(GATE_Z, SW_GATE_X),
  eastCheckpoint(),
  eastBarrier(),
  eastGatePad(),

  hqBuilding(),
  canon('canon-l', -1, true),
  canon('canon-r', 1, false),
  ...GEN_SITES.flatMap((site) => [generatorPad(site), generator(site)]),
  ...generatorFence(),
  satelliteDish(),
  controlTower(),
  box('parade', 'ground', 'PARADE GROUND', PARADE_AT.x, PARADE_AT.z, [PARADE_AT.width, PARADE_SLAB, PARADE_AT.depth], BLOCK_COLORS.parade, false, 'slab'),
  ...FLAG_CORNERS.map(paradeFlag),
  ...HANGARS.flatMap((site) => [hangarBuilding(site), ...hangarSwitches(site), hangarPumps(site)]),
  ...hangarTyres(),
  hangarWorkbench(),
  hangarCutter(),
  fuelTanks(),
  armouryBuilding(),
  ...BARRACKS_SITES.map(barracksBuilding),
  ...MEDICAL_SITES.map(medicalBuilding),
  helipad(),
  chopper(),
  messBuilding(),
  bunkerBuilding('bunker-01', 'BUNKER 01', BUNKER_01, Math.PI),
  bunkerBuilding('bunker-02', 'BUNKER 02', BUNKER_02, BUNKER_02_YAW),
  ...firingRangePlacements(),

  ...paradeRoads(),
  ...debrisPlacements(),
];

/** Types whose plan footprint is spacing (scale XZ); meshes/buildings keep size. */
const LAYOUT_FOOTPRINT_TYPES = new Set(['fence', 'road', 'ground']);

/**
 * Shrink compound spacing by LAYOUT_SCALE without changing building/prop mesh size.
 * @param {object} record
 */
function applyLayoutScale(record) {
  record.position.x *= LAYOUT_SCALE;
  record.position.z *= LAYOUT_SCALE;
  if (LAYOUT_FOOTPRINT_TYPES.has(record.type) || record.pad) {
    record.size.x *= LAYOUT_SCALE;
    record.size.z *= LAYOUT_SCALE;
  }
  if (record.collider?.position) {
    record.collider.position.x *= LAYOUT_SCALE;
    record.collider.position.z *= LAYOUT_SCALE;
  }
  if (record.pole?.position) {
    record.pole.position.x *= LAYOUT_SCALE;
    record.pole.position.z *= LAYOUT_SCALE;
  }
}

for (const record of PLACEMENTS) applyLayoutScale(record);

COMPOUND.minX *= LAYOUT_SCALE;
COMPOUND.maxX *= LAYOUT_SCALE;
COMPOUND.minZ *= LAYOUT_SCALE;
COMPOUND.maxZ *= LAYOUT_SCALE;

function shiftPoint(point) {
  if (!point) return;
  point.x += BASE_OFFSET.x;
  point.z += BASE_OFFSET.z;
}

/** Move one placement with the compound. Relative layout stays unchanged. */
function applyBaseOffset(record) {
  shiftPoint(record.position);
  shiftPoint(record.collider?.position);
  shiftPoint(record.pole?.position);
  shiftPoint(record.fenceAnchor);
  if (record.worldMatrix) {
    record.worldMatrix[12] += BASE_OFFSET.x;
    record.worldMatrix[14] += BASE_OFFSET.z;
  }
}

for (const record of PLACEMENTS) applyBaseOffset(record);

COMPOUND.minX += BASE_OFFSET.x;
COMPOUND.maxX += BASE_OFFSET.x;
COMPOUND.minZ += BASE_OFFSET.z;
COMPOUND.maxZ += BASE_OFFSET.z;

HANGAR_FRONT.x += BASE_OFFSET.x;
HANGAR_FRONT.z += BASE_OFFSET.z;
for (const bay of HANGAR_BAYS) {
  bay.minX += BASE_OFFSET.x;
  bay.maxX += BASE_OFFSET.x;
  bay.minZ += BASE_OFFSET.z;
  bay.maxZ += BASE_OFFSET.z;
}
HANGAR_AREA.x += BASE_OFFSET.x;
HANGAR_AREA.z += BASE_OFFSET.z;
GENERATOR_ARRAY_PLACE.x += BASE_OFFSET.x;
GENERATOR_ARRAY_PLACE.z += BASE_OFFSET.z;

export const RESERVED = [
  { id: 'reserve-north-east', note: 'Barracks, medical, and comms', minX: 40, maxX: 120, minZ: 96, maxZ: 126 },
  { id: 'reserve-south-west', note: 'Fuel, power, and maintenance', minX: -120, maxX: -50, minZ: -126, maxZ: -48 },
].map((zone) => ({
  ...zone,
  minX: zone.minX * LAYOUT_SCALE + BASE_OFFSET.x,
  maxX: zone.maxX * LAYOUT_SCALE + BASE_OFFSET.x,
  minZ: zone.minZ * LAYOUT_SCALE + BASE_OFFSET.z,
  maxZ: zone.maxZ * LAYOUT_SCALE + BASE_OFFSET.z,
}));

export const NAMED_PLACES = PLACEMENTS.filter((record) => record.label).map((record) => {
  const hit = record.collider ?? record;
  const sx = (hit.size?.x ?? record.size.x) * 0.5;
  const sz = (hit.size?.z ?? record.size.z) * 0.5;
  // Axis-aligned tip / map footprint after yaw (hangar is 90°).
  const yaw = hit.rotationY ?? record.rotationY ?? 0;
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  return {
    id: record.id,
    label: record.label,
    x: record.position.x,
    y: GROUND,
    z: record.position.z,
    hx: sx * c + sz * s,
    hz: sx * s + sz * c,
  };
}).concat(GENERATOR_ARRAY_PLACE, HANGAR_AREA);
