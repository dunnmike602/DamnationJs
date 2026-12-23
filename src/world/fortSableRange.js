import * as THREE from 'three';
import { audioMixer } from '../audio/AudioMixer.js';
import { allDummiesDown, resetDummyTargets } from './dummyTargets.js';
import { BASE_OFFSET, LAYOUT_SCALE } from './fortSableScale.js';

// Matches COMPOUND.elevation in fortSableLayout.js (avoid a circular import).
const GROUND = 4;

// Cleared range — rebuild from the protective wall outward.
// Side wall centres are 30 layout units apart, parallel to the south fence.
// Dummies sit on the north side of the wall (farther from the south fence).
export const RANGE = {
  wall: {
    startX: 8.9,
    y: 5,
    z: -95.3,
    length: 30,
  },
  // North-west edge, facing the main drive approach.
  sign: { x: 7.2, z: -80.5 },
};

const WALL_MODEL = 'models/FortSable/wall1.glb';
// Actual mesh bounds (thin panel): thickness X, height Y, length Z.
const WALL_RAW = [0.097021, 0.300069, 1];
const WALL_SEGMENTS = 3;
const SIDE_WALL_SEGMENTS = 5;
const ORIGINAL_PANEL_OVERLAP = 0.12;
// North berm of the boxed range — inside the side walls.
const SANDBAG_Z = -41.5;
// Local +Z is the panel run — yaw 90° so it runs along world +X (parallel to south fence).
const WALL_YAW = Math.PI / 2;

function wallProfile(originalStep) {
  // Keep the old vertical and transverse dimensions; fit the panel length separately.
  const originalFit = (originalStep + ORIGINAL_PANEL_OVERLAP) / WALL_RAW[2] + 1 / WALL_RAW[1];
  return {
    thickness: WALL_RAW[0] * originalFit,
    height: WALL_RAW[1] * originalFit,
    overhang: (WALL_RAW[2] * originalFit - originalStep * LAYOUT_SCALE) / 2,
  };
}

const BACK_WALL_PROFILE = wallProfile(RANGE.wall.length / WALL_SEGMENTS);
const SIDE_WALL_PROFILE = wallProfile((SANDBAG_Z - RANGE.wall.z) / SIDE_WALL_SEGMENTS);

const DUMMY_SCALE = 1.5;
const DUMMY_SPECS = {
  1: { model: 'models/FortSable/dummy1.glb', raw: [0.3619, 1, 0.1765], height: 1.85 * DUMMY_SCALE },
  2: { model: 'models/FortSable/dummy2.glb', raw: [0.3619, 0.9452, 0.1765], height: 1.75 * DUMMY_SCALE },
  3: { model: 'models/FortSable/dummy3.glb', raw: [0.3619, 1, 0.1765], height: 1.85 * DUMMY_SCALE },
  4: { model: 'models/FortSable/dummy4.glb', raw: [0.3241, 0.4685, 0.1765], height: 0.95 * DUMMY_SCALE },
};

const DUMMY_ROWS = 3;
const DUMMIES_PER_ROW = 10;
const DUMMY_TOTAL = DUMMY_ROWS * DUMMIES_PER_ROW;
// North of the wall (fence is south at z ≈ −140).
const ROW_Z = [-91.5, -87.0, -82.5];
// Face north (+Z) toward the firing area.
const FACE_FIRERS = 0;

function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function pickDummyKinds() {
  const rng = makeRng(0x72a1e9);
  return Array.from({ length: DUMMY_TOTAL }, () => 1 + Math.floor(rng() * 3));
}

function dummyRecord(index, kind, x, z) {
  const spec = DUMMY_SPECS[kind];
  const fit = spec.height / spec.raw[1];
  const size = [spec.raw[0] * fit, spec.height, spec.raw[2] * fit];
  return {
    id: `range-dummy-${index}`,
    type: 'prop',
    label: null,
    position: {
      x,
      y: GROUND + 0.04 + size[1] / 2,
      z,
    },
    size: { x: size[0], y: size[1], z: size[2] },
    rotationY: FACE_FIRERS,
    shape: 'box',
    color: 0x6e6a62,
    // Whole-mesh collider skipped — BASE is fixed, BODY is knockable.
    solid: true,
    knockdown: true,
    model: spec.model,
    keepScale: true,
    modelScale: fit,
    doors: [],
  };
}

function wallSegment(id, x, z, rotationY, run, { thickness, height }) {
  return {
    id,
    type: 'building',
    label: null,
    // The layout pass scales positions back to world metres. Sizes are already in metres.
    position: { x: x / LAYOUT_SCALE, y: GROUND + 0.04 + height / 2, z: z / LAYOUT_SCALE },
    size: { x: thickness, y: height, z: run },
    rotationY,
    shape: 'box',
    color: 0x6a6560,
    solid: true,
    material: 'absorption',
    model: WALL_MODEL,
    doors: [],
  };
}

function wallPlacements() {
  const { startX, z, length } = RANGE.wall;
  // Span from the outside face of the west wall to the outside face of the east wall.
  const start = startX * LAYOUT_SCALE - SIDE_WALL_PROFILE.thickness / 2;
  const step = (length * LAYOUT_SCALE + SIDE_WALL_PROFILE.thickness) / WALL_SEGMENTS;
  return Array.from({ length: WALL_SEGMENTS }, (_, i) =>
    wallSegment(`range-wall-${i}`, start + step * (i + 0.5), z * LAYOUT_SCALE, WALL_YAW, step, BACK_WALL_PROFILE));
}

function dummyPlacements() {
  const { startX, length } = RANGE.wall;
  const kinds = pickDummyKinds();
  const colStep = length / DUMMIES_PER_ROW;
  const dummies = [];
  let index = 0;

  for (let row = 0; row < DUMMY_ROWS; row += 1) {
    for (let col = 0; col < DUMMIES_PER_ROW; col += 1) {
      const x = startX + colStep * (col + 0.5);
      const z = ROW_Z[row];
      dummies.push(dummyRecord(index, kinds[index], x, z));
      index += 1;
    }
  }

  return dummies;
}

const SANDBAG_MODEL = 'models/FortSable/sandbag1.glb';
const SANDBAG_RAW = [0.8925, 1, 0.5648];
const SANDBAG_FIT = 0.9;
// Flat on the ground (pitch 90°), then yaw 90° so the long axis faces the targets.
const SANDBAG_SIZE = [
  SANDBAG_RAW[1] * SANDBAG_FIT,
  SANDBAG_RAW[2] * SANDBAG_FIT,
  SANDBAG_RAW[0] * SANDBAG_FIT,
];

/**
 * Layout-space corners of the four entrance signs (NW / NE / SW / SE).
 * World bounds = these values × LAYOUT_SCALE after placement scale.
 */
function rangeSignCorners() {
  const { startX, z: backZ, length } = RANGE.wall;
  const endX = startX + length;
  const clear = startX - RANGE.sign.x;
  const westX = startX - clear;
  const eastX = endX + clear;
  // Sit just outside the north berm and south backstop.
  const northZ = SANDBAG_Z + 1.5;
  const southZ = backZ - 1.5;
  return [
    { id: 'nw', x: westX, z: northZ, yaw: 0 },
    { id: 'ne', x: eastX, z: northZ, yaw: Math.PI },
    { id: 'sw', x: westX, z: southZ, yaw: 0 },
    { id: 'se', x: eastX, z: southZ, yaw: Math.PI },
  ];
}

/**
 * Firing range area = rectangle between the four entrance signs (world metres).
 * Discoverable sub-area (approach flash + Local map tooltip) — not a district label.
 */
export const RANGE_AREA = (() => {
  const corners = rangeSignCorners();
  const xs = corners.map((c) => c.x * LAYOUT_SCALE);
  const zs = corners.map((c) => c.z * LAYOUT_SCALE);
  const minX = Math.min(...xs) + BASE_OFFSET.x;
  const maxX = Math.max(...xs) + BASE_OFFSET.x;
  const minZ = Math.min(...zs) + BASE_OFFSET.z;
  const maxZ = Math.max(...zs) + BASE_OFFSET.z;
  return {
    id: 'firing-range',
    name: 'Firing Range',
    minX,
    maxX,
    minZ,
    maxZ,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
    sizeX: maxX - minX,
    sizeZ: maxZ - minZ,
  };
})();

/** Same shape as NAMED_PLACES entries — used for approach discover + Local tips. */
export const RANGE_PLACE = {
  id: RANGE_AREA.id,
  label: 'FIRING RANGE',
  x: RANGE_AREA.centerX,
  y: GROUND,
  z: RANGE_AREA.centerZ,
  hx: RANGE_AREA.sizeX * 0.5,
  hz: RANGE_AREA.sizeZ * 0.5,
};

function signPlacements() {
  return rangeSignCorners().map((corner) => ({
    id: `range-sign-${corner.id}`,
    type: 'sign',
    label: null,
    position: { x: corner.x, y: GROUND + 2.4, z: corner.z },
    size: { x: 0.28, y: 4.6, z: 6.4 },
    rotationY: corner.yaw,
    shape: 'range-sign',
    color: 0x4a453c,
    solid: true,
    model: null,
    doors: [],
  }));
}
const SANDBAG_STEP = SANDBAG_SIZE[0] * 0.9;
const SANDBAG_SLOTS = 5;
const SANDBAG_GAP_BAGS = 2;

function makeSandbag(index, x, z, tier = 0) {
  const y = GROUND + 0.04 + SANDBAG_SIZE[1] * (tier + 0.5);
  return {
    id: `range-sandbag-${index}`,
    type: 'prop',
    label: null,
    position: { x, y, z },
    size: { x: SANDBAG_SIZE[0], y: SANDBAG_SIZE[1], z: SANDBAG_SIZE[2] },
    rotationX: Math.PI / 2,
    rotationY: Math.PI / 2,
    shape: 'box',
    color: 0x8a7a5c,
    solid: true,
    model: SANDBAG_MODEL,
    keepScale: true,
    modelScale: SANDBAG_FIT,
    doors: [],
  };
}

function appendSolidSandbagRow(bags, z, tier, index) {
  const startX = RANGE.wall.startX;
  const endX = startX + RANGE.wall.length;
  for (
    let x = startX + SANDBAG_SIZE[0] / 2;
    x + SANDBAG_SIZE[0] / 2 <= endX + 0.05;
    x += SANDBAG_STEP
  ) {
    bags.push(makeSandbag(index, x, z, tier));
    index += 1;
  }
  return index;
}

/** Five equally spaced 2-bag-wide firing slots with divider piles between. */
function appendGappedSandbagRow(bags, z, tier, index) {
  const startX = RANGE.wall.startX;
  const endX = startX + RANGE.wall.length;
  const span = endX - startX;
  const gapW = SANDBAG_SIZE[0] * SANDBAG_GAP_BAGS;
  const dividerSpan = (span - SANDBAG_SLOTS * gapW) / (SANDBAG_SLOTS + 1);

  const fillDivider = (from, to) => {
    for (
      let x = from + SANDBAG_SIZE[0] / 2;
      x + SANDBAG_SIZE[0] / 2 <= to + 0.02;
      x += SANDBAG_STEP
    ) {
      bags.push(makeSandbag(index, x, z, tier));
      index += 1;
    }
  };

  let cursor = startX;
  for (let slot = 0; slot < SANDBAG_SLOTS; slot += 1) {
    fillDivider(cursor, cursor + dividerSpan);
    cursor += dividerSpan + gapW;
  }
  fillDivider(cursor, endX);
  return index;
}

function sandbagPlacements() {
  const bags = [];
  let index = 0;
  // Continuous base course, then two gapped courses stacked on top.
  index = appendSolidSandbagRow(bags, SANDBAG_Z, 0, index);
  index = appendGappedSandbagRow(bags, SANDBAG_Z, 1, index);
  appendGappedSandbagRow(bags, SANDBAG_Z, 2, index);
  return bags;
}

const SWITCH_MODEL = 'models/FortSable/switch1.glb';
// Design Mode placement for the firing-range switch, in world metres.
const RANGE_SWITCH_MATRIX = [
  -0.01890390105044941, 0, -0.43001702324236873, 0,
  -0.00047052863300871424, 0.4267085033596752, 0.00002068482464422483, 0,
  0.541610301338969, 0.0005983842618258762, -0.023809633086653986, 0,
  7.156230788701467, 4.896713321975352, -29.141892644990964, 1,
];
// Loose world bounds of that placement, matching the Design Mode export.
const RANGE_SWITCH_BOUNDS = {
  center: { x: 7.153724689155986, y: 5.302948231770886, z: -29.141712912622513 },
  size: { x: 0.4173006088299678, y: 0.8106042302974492, z: 0.41461353075601437 },
};

/** Control box near the berm, placed from the Design Mode transform. */
function switchPlacements() {
  // Positions are stored in layout units. The layout pass scales X and Z back to world metres.
  const position = {
    x: RANGE_SWITCH_BOUNDS.center.x / LAYOUT_SCALE,
    y: RANGE_SWITCH_BOUNDS.center.y,
    z: RANGE_SWITCH_BOUNDS.center.z / LAYOUT_SCALE,
  };
  return [{
    id: 'range-switch',
    type: 'prop',
    label: null,
    position,
    size: { ...RANGE_SWITCH_BOUNDS.size },
    rotationY: 0,
    shape: 'box',
    color: 0x5a554c,
    solid: true,
    model: SWITCH_MODEL,
    keepScale: true,
    worldMatrix: [...RANGE_SWITCH_MATRIX],
    castShadow: false,
    receiveShadow: false,
    collider: {
      position: { ...position },
      size: { ...RANGE_SWITCH_BOUNDS.size },
      rotationY: 0,
    },
    doors: [],
  }];
}

/** East/west walls run N–S (parallel to the main drive) to box the range; sign stays west/outside. */
function sideWallPlacements() {
  const { startX, z: backZ, length } = RANGE.wall;
  // Butt against the backstop's north face, without extending through it.
  const southEnd = backZ * LAYOUT_SCALE + BACK_WALL_PROFILE.thickness / 2;
  const northEnd = SANDBAG_Z * LAYOUT_SCALE + SIDE_WALL_PROFILE.overhang;
  const step = (northEnd - southEnd) / SIDE_WALL_SEGMENTS;
  return [['w', startX], ['e', startX + length]].flatMap(([side, x]) =>
    Array.from({ length: SIDE_WALL_SEGMENTS }, (_, i) =>
      wallSegment(`range-side-${side}-${i}`, x * LAYOUT_SCALE, southEnd + step * (i + 0.5), 0, step, SIDE_WALL_PROFILE)));
}

export function firingRangePlacements() {
  return [
    ...signPlacements(),
    ...wallPlacements(),
    ...sideWallPlacements(),
    ...dummyPlacements(),
    ...sandbagPlacements(),
    ...switchPlacements(),
  ];
}

const BEST_TIME_KEY = 'dustline-range-best-time';

function loadBestTime() {
  try {
    const raw = localStorage.getItem(BEST_TIME_KEY);
    if (raw == null || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
  } catch {
    return null;
  }
}

function persistBestTime(seconds) {
  try {
    localStorage.setItem(BEST_TIME_KEY, String(seconds));
  } catch {
    // Ignore quota / private-mode failures.
  }
}

/** Live range session counters. */
export const rangeScore = {
  shotsFired: 0,
  targetsHit: 0,
  /** Seconds on the clock while a bout is running. */
  elapsedTime: 0,
  /** Fastest completed bout in whole seconds; null until set. */
  bestTime: loadBestTime(),
  running: false,
  /** Countdown before the elapsed clock starts ticking. */
  timerDelay: 0,
  /** Set when the delay ends and the clock begins; consumed by the HUD flash. */
  commenceNotice: false,
  /** Set when the last target falls; consumed by the HUD flash. */
  completeNotice: false,
};

let scoreboardFace = null;
let scoreboardTexture = null;
let scoreboardCtx = null;
let boardPaintAccum = 0;

export function resetRangeScore() {
  rangeScore.shotsFired = 0;
  rangeScore.targetsHit = 0;
  rangeScore.elapsedTime = 0;
  rangeScore.running = false;
  rangeScore.timerDelay = 0;
  rangeScore.commenceNotice = false;
  rangeScore.completeNotice = false;
  boardPaintAccum = 0;
  refreshRangeScoreboard();
}

/**
 * Range counters and clock for a save file.
 * @returns {{ shots: number, hits: number, elapsed: number, running: boolean, delay: number }}
 */
export function snapshotRangeScore() {
  return {
    shots: rangeScore.shotsFired,
    hits: rangeScore.targetsHit,
    elapsed: rangeScore.elapsedTime,
    running: rangeScore.running,
    delay: rangeScore.timerDelay,
  };
}

/**
 * Put the range counters and clock back as saved. The best time stays as stored locally.
 * @param {ReturnType<typeof snapshotRangeScore> | null} data
 * @returns {boolean} True when the data was applied.
 */
export function restoreRangeScore(data) {
  if (!data) return false;
  rangeScore.shotsFired = data.shots;
  rangeScore.targetsHit = data.hits;
  rangeScore.elapsedTime = data.elapsed;
  rangeScore.running = data.running;
  rangeScore.timerDelay = data.running ? data.delay : 0;
  rangeScore.commenceNotice = false;
  rangeScore.completeNotice = false;
  boardPaintAccum = 0;
  refreshRangeScoreboard();
  return true;
}

const SIREN_URL = `${import.meta.env.BASE_URL}sounds/Effects/siren1.mp3`;
const WARNING_URL = `${import.meta.env.BASE_URL}sounds/Voice/warningvoice.mp3`;
const COMPLETE_URL = `${import.meta.env.BASE_URL}sounds/Voice/completevoice.mp3`;
let sirenBuffer = null;
let warningBuffer = null;
let completeBuffer = null;
let rangeAudioLoading = null;

async function ensureRangeAudio() {
  if (sirenBuffer && warningBuffer && completeBuffer) return true;
  if (rangeAudioLoading) return rangeAudioLoading;
  rangeAudioLoading = (async () => {
    try {
      if (!sirenBuffer) sirenBuffer = await audioMixer.decodeUrl(SIREN_URL);
      if (!warningBuffer) warningBuffer = await audioMixer.decodeUrl(WARNING_URL);
      if (!completeBuffer) completeBuffer = await audioMixer.decodeUrl(COMPLETE_URL);
      return !!(sirenBuffer || warningBuffer || completeBuffer);
    } catch {
      return !!(sirenBuffer || warningBuffer || completeBuffer);
    } finally {
      rangeAudioLoading = null;
    }
  })();
  return rangeAudioLoading;
}

/** @type {Map<ReturnType<typeof setTimeout> | symbol, { remainingMs: number, dueAt: number, play: () => void }>} */
const rangeAudioTimers = new Map();
/** @type {Array<() => void>} */
const deferredRangeAudio = [];
let rangeAudioFrozen = false;

function playBuffer(buffer, bus = 'effects', gainValue = 1) {
  if (!buffer) return;
  const play = () => audioMixer.playBuffer(buffer, bus, { volume: gainValue });
  if (rangeAudioFrozen) {
    deferredRangeAudio.push(play);
    return;
  }
  play();
}

function scheduleRangeAudio(play, delayMs) {
  if (rangeAudioFrozen) {
    rangeAudioTimers.set(Symbol('range-audio'), {
      remainingMs: Math.max(0, delayMs),
      dueAt: 0,
      play,
    });
    return;
  }
  const timer = setTimeout(() => {
    rangeAudioTimers.delete(timer);
    play();
  }, delayMs);
  rangeAudioTimers.set(timer, {
    remainingMs: delayMs,
    dueAt: Date.now() + delayMs,
    play,
  });
}

/** Hold queued range voices while the game is paused. */
export function setRangeAudioFrozen(frozen) {
  const next = !!frozen;
  if (next === rangeAudioFrozen) return;
  rangeAudioFrozen = next;
  if (next) {
    const now = Date.now();
    for (const [timer, job] of rangeAudioTimers) {
      if (typeof timer === 'symbol') continue;
      clearTimeout(timer);
      job.remainingMs = Math.max(0, job.dueAt - now);
    }
    return;
  }
  const deferred = deferredRangeAudio.splice(0, deferredRangeAudio.length);
  for (const play of deferred) play();
  const jobs = [...rangeAudioTimers.values()];
  rangeAudioTimers.clear();
  for (const job of jobs) scheduleRangeAudio(job.play, job.remainingMs);
}

/** Cancel queued range voice repeats (quit to the main menu). */
export function cancelRangeAudio() {
  for (const timer of rangeAudioTimers.keys()) {
    if (typeof timer !== 'symbol') clearTimeout(timer);
  }
  rangeAudioTimers.clear();
  deferredRangeAudio.length = 0;
  rangeAudioFrozen = false;
}

function playBufferTimes(buffer, bus = 'voice', times = 1) {
  if (!buffer) return;
  const span = Math.max(buffer.duration || 0, 1.2);
  for (let i = 0; i < times; i += 1) {
    const delayMs = i * span * 1000;
    if (delayMs <= 0) playBuffer(buffer, bus, 1);
    else scheduleRangeAudio(() => playBuffer(buffer, bus, 1), delayMs);
  }
}

function playRangeStartSounds() {
  const playCue = () => {
    playBuffer(sirenBuffer, 'effects', 1);
    playBufferTimes(warningBuffer, 'voice', 3);
  };
  if (sirenBuffer || warningBuffer) {
    playCue();
    return;
  }
  ensureRangeAudio().then((ok) => {
    if (ok) playCue();
  });
}

function playRangeCompleteSounds() {
  const playCue = () => playBufferTimes(completeBuffer, 'voice', 3);
  if (completeBuffer) {
    playCue();
    return;
  }
  ensureRangeAudio().then((ok) => {
    if (ok) playCue();
  });
}

/** Blue button: stand targets, clear board, arm the clock after a short delay. */
export function startRangeBout() {
  resetDummyTargets();
  rangeScore.shotsFired = 0;
  rangeScore.targetsHit = 0;
  rangeScore.elapsedTime = 0;
  rangeScore.running = true;
  rangeScore.timerDelay = 2;
  rangeScore.commenceNotice = false;
  rangeScore.completeNotice = false;
  boardPaintAccum = 0;
  refreshRangeScoreboard();
  playRangeStartSounds();
}

export function consumeRangeCommenceNotice() {
  if (!rangeScore.commenceNotice) return false;
  rangeScore.commenceNotice = false;
  return true;
}

export function consumeRangeCompleteNotice() {
  if (!rangeScore.completeNotice) return false;
  rangeScore.completeNotice = false;
  return true;
}

export function tickRangeScore(dt) {
  if (!rangeScore.running) return;
  if (rangeScore.timerDelay > 0) {
    rangeScore.timerDelay = Math.max(0, rangeScore.timerDelay - dt);
    if (rangeScore.timerDelay <= 0) rangeScore.commenceNotice = true;
    return;
  }
  rangeScore.elapsedTime += dt;
  boardPaintAccum += dt;
  if (boardPaintAccum < 0.1) return;
  boardPaintAccum = 0;
  refreshRangeScoreboard();
}

export function noteRangeShot(count = 1) {
  if (!rangeScore.running) return;
  rangeScore.shotsFired += count;
  refreshRangeScoreboard();
}

export function noteRangeHit(count = 1) {
  if (!rangeScore.running) return;
  rangeScore.targetsHit += count;
  if (allDummiesDown()) {
    rangeScore.running = false;
    rangeScore.completeNotice = true;
    const time = Math.floor(Math.max(0, rangeScore.elapsedTime));
    if (rangeScore.bestTime == null || time < rangeScore.bestTime) {
      rangeScore.bestTime = time;
      persistBestTime(time);
    }
    playRangeCompleteSounds();
  }
  refreshRangeScoreboard();
}

export function setRangeElapsed(seconds) {
  rangeScore.elapsedTime = Math.max(0, seconds);
  refreshRangeScoreboard();
}

export function refreshRangeScoreboard() {
  if (!scoreboardCtx || !scoreboardTexture) return;
  paintScoreboard(scoreboardCtx);
  scoreboardTexture.needsUpdate = true;
}

/** Invisible fill light so the range stays readable day and night. */
export function addRangeLights(group) {
  const { startX, z, length } = RANGE.wall;
  const x = (startX + length / 2) * LAYOUT_SCALE + BASE_OFFSET.x;
  const midZ = ((z + RANGE.sign.z) / 2) * LAYOUT_SCALE + BASE_OFFSET.z;

  const key = new THREE.PointLight(0xfff1dc, 42, 48, 1.35);
  key.position.set(x, GROUND + 14, midZ);
  key.castShadow = false;
  key.name = 'range-fill-key';
  group.add(key);

  const fill = new THREE.PointLight(0xe8f0ff, 18, 40, 1.5);
  fill.position.set(x - 6 * LAYOUT_SCALE, GROUND + 9, midZ + 10 * LAYOUT_SCALE);
  fill.castShadow = false;
  fill.name = 'range-fill-soft';
  group.add(fill);
}

/**
 * Board on the firer's right (west) side, just past the sandbags into the range,
 * facing east toward the firing line.
 */
export function addRangeScoreboard(group) {
  const root = new THREE.Group();
  root.name = 'range-scoreboard';
  // Centered on the berm — nudged toward the road (+Z) and slightly toward the dummies (−Z).
  const midX = (RANGE.wall.startX + RANGE.wall.length / 2) * LAYOUT_SCALE + BASE_OFFSET.x;
  root.position.set(
    midX,
    GROUND,
    SANDBAG_Z * LAYOUT_SCALE + SANDBAG_SIZE[2] / 2 + 0.85 + BASE_OFFSET.z,
  );
  // Face north (+Z) toward the approach / firers.
  root.rotation.y = 0;
  root.scale.setScalar(0.95);

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x2c2822,
    roughness: 0.9,
    metalness: 0.35,
  });
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x1a1814,
    roughness: 0.95,
    metalness: 0.15,
  });

  const width = 8.4;
  // 2.5 m board on 2.5 m legs, after the 0.95 root scale.
  const height = 2.6315789473684212;
  const legHeight = 2.6315789473684212;
  const boardY = 3.947368421052632;

  for (const side of [-width / 2 + 0.18, width / 2 - 0.18]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, legHeight, 0.2), frameMat);
    post.position.set(side, 1.3157894736842106, 0);
    post.castShadow = true;
    post.receiveShadow = true;
    root.add(post);
  }

  const board = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.16), boardMat);
  board.position.set(0, boardY, 0);
  board.castShadow = true;
  board.receiveShadow = true;
  root.add(board);

  const face = makeScoreboardFace();
  if (face) {
    scoreboardFace = face;
    face.position.set(0, boardY, 0.09);
    face.scale.set(0.7970297029702972, 0.7598684210526315, 1);
    root.add(face);
  }

  const lamp = new THREE.PointLight(0xffe6c4, 22, 18, 1.4);
  lamp.position.set(0, boardY + 0.2, 1.4);
  lamp.castShadow = false;
  lamp.name = 'range-scoreboard-lamp';
  root.add(lamp);

  group.add(root);
}

function formatElapsed(seconds) {
  return `${Math.floor(Math.max(0, seconds))} s`;
}

function paintScoreboard(ctx) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.fillStyle = '#141210';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e1a16';
  ctx.fillRect(24, 24, w - 48, h - 48);
  ctx.strokeStyle = 'rgba(220, 190, 120, 0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(40, 40, w - 80, h - 80);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(230, 210, 160, 0.7)';
  ctx.font = 'bold 78px "Courier New", monospace';
  ctx.fillText('FIRING RANGE', 80, 120);

  const best = rangeScore.bestTime == null ? '—' : formatElapsed(rangeScore.bestTime);
  const rows = [
    ['Shots Fired:', String(rangeScore.shotsFired)],
    ['Targets Hit:', `${rangeScore.targetsHit} of ${DUMMY_TOTAL}`],
    ['Elapsed Time:', formatElapsed(rangeScore.elapsedTime)],
    ['Best Time:', best],
  ];
  ctx.font = 'bold 92px "Courier New", monospace';
  let y = 250;
  for (const [label, value] of rows) {
    ctx.fillStyle = 'rgba(210, 200, 180, 0.78)';
    ctx.textAlign = 'left';
    ctx.fillText(label, 80, y);
    ctx.fillStyle = '#f2e6c8';
    ctx.textAlign = 'right';
    ctx.fillText(value, w - 80, y);
    y += 120;
  }
}

function makeScoreboardFace() {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  scoreboardCtx = ctx;
  paintScoreboard(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  scoreboardTexture = texture;
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    toneMapped: false,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(10.1, 3.2), mat);
}

export function addRangeSign(group, record) {
  const root = new THREE.Group();
  root.name = record.id;
  root.position.set(record.position.x, GROUND, record.position.z);
  root.rotation.y = record.rotationY || 0;

  const postMat = new THREE.MeshStandardMaterial({
    color: 0x3a342c,
    roughness: 0.92,
    metalness: 0.4,
  });
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x5c4632,
    roughness: 0.88,
    metalness: 0.35,
  });

  for (const side of [-2.85, 2.85]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.8, 0.22), postMat);
    post.position.set(0, 2.3, side);
    post.castShadow = true;
    post.receiveShadow = true;
    root.add(post);
  }

  // Thin in X — face toward the main drive (west, −X).
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.9, 6.1), boardMat);
  board.position.set(0, 2.85, 0);
  board.castShadow = true;
  board.receiveShadow = true;
  root.add(board);

  const face = makeRangeSignFace();
  if (face) {
    face.position.set(-0.08, 2.85, 0);
    face.rotation.y = -Math.PI / 2;
    root.add(face);
  }

  // Keep the board readable day and night.
  const lamp = new THREE.PointLight(0xffe2b8, 16, 16, 1.55);
  lamp.position.set(-1.35, 3.15, 0);
  lamp.castShadow = false;
  lamp.name = `${record.id}-lamp`;
  root.add(lamp);

  group.add(root);
  return root;
}

function makeRangeSignFace() {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#4a3c2c';
  ctx.fillRect(0, 0, 1536, 640);
  ctx.fillStyle = '#32281e';
  ctx.fillRect(28, 28, 1480, 584);

  ctx.fillStyle = 'rgba(150, 70, 28, 0.7)';
  ctx.fillRect(48, 48, 1440, 52);
  ctx.fillRect(48, 540, 1440, 52);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(220, 200, 160, 0.72)';
  ctx.font = 'bold 92px "Courier New", monospace';
  ctx.fillText('LIVE FIRING', 768, 250);
  ctx.fillStyle = 'rgba(210, 55, 40, 0.85)';
  ctx.font = 'bold 110px "Courier New", monospace';
  ctx.fillText('DANGER OF DEATH', 768, 400);

  for (let i = 0; i < 220; i += 1) {
    ctx.fillStyle = `rgba(25, 18, 12, ${0.08 + Math.random() * 0.2})`;
    ctx.fillRect(Math.random() * 1536, Math.random() * 640, 3, 3);
  }
  for (let i = 0; i < 24; i += 1) {
    ctx.fillStyle = `rgba(110, 65, 35, ${0.12 + Math.random() * 0.22})`;
    const x = 60 + Math.random() * 1400;
    ctx.fillRect(x, 80 + Math.random() * 60, 4 + Math.random() * 5, 120 + Math.random() * 160);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.95,
    metalness: 0.05,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(6.0, 2.75), mat);
}
