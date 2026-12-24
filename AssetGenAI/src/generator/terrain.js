import { createNoise2D } from 'simplex-noise';
import { createRoadProfile } from './roadProfile.js';
import { createRoadCrossing } from './roadCrossing.js';

const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo));
  return clamp(t * t * t * (10 + t * (-15 + t * 6)));
};

export function randomFromSeed(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function validatePreset({ seed, terrain: t, base: b, gully: g }) {
  const { duneZones = [], ...numeric } = t;
  const finite = [...Object.values(numeric), ...Object.values(b), ...Object.values(g)].every(Number.isFinite);
  if (!finite || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error('Use finite numeric terrain settings and an unsigned 32-bit integer seed.');
  }
  if (!Number.isInteger(t.resolution) || t.resolution < 2 || t.resolution > 4096 ||
      !Number.isInteger(t.previewSegments) || t.previewSegments < 16 || t.previewSegments > 512 ||
      t.width <= 0 || t.depth <= 0 || t.minElevation >= t.maxElevation ||
      t.duneWidth <= 0 || t.duneFieldScale <= 0 || t.highDuneWidth <= 0 || t.rockFieldScale <= 0 ||
      t.duneFrequency <= 0 || t.smoothing < 0 || t.smoothing > 1 ||
      [t.duneHeight, t.highDuneHeight, t.largeScaleRelief, t.rockIntensity, t.surfaceRoughness, t.smallDetail].some((v) => v < 0) ||
      b.size <= 0 || b.transitionWidth <= 0 || b.size + 2 * b.transitionWidth >= Math.min(t.width, t.depth) ||
      b.elevation < t.minElevation || b.elevation + 0.1 > t.maxElevation || b.perimeterRise < 0 ||
      g.length <= 0 || g.width <= 0 || g.depth <= 0 || g.meander < 0 || g.wavelength <= 0 ||
      g.bankErosion < 0 || g.bankErosion > 1) {
    throw new Error('Terrain, compound or gully settings are outside the supported ranges.');
  }
  if (!Array.isArray(duneZones) || duneZones.length > 12 || duneZones.some((zone) =>
    !zone || ![zone.centerX, zone.centerZ, zone.radiusX, zone.radiusZ, zone.heightFactor].every(Number.isFinite) ||
    zone.radiusX <= 0 || zone.radiusZ <= 0 || zone.heightFactor < 0 || zone.heightFactor > 3)) {
    throw new Error('Each dune zone needs a centre, positive X and Z radii, and a height factor from 0 to 3.');
  }
}

function gateApron(gates, x, z) {
  if (!gates) return 0;
  let weight = 0;
  for (const gate of gates) {
    const dx = Math.abs(x - gate.x) / gate.radiusX;
    const dz = Math.abs(z - gate.z) / gate.radiusZ;
    weight = Math.max(weight, 1 - smooth(0.55, 1, Math.hypot(dx, dz)));
  }
  return weight;
}

function mazeRise(maze, x, z) {
  if (!maze) return 0;
  const lx = x - maze.centerX, lz = z - maze.centerZ;
  const half = maze.size / 2;
  if (Math.abs(lx) > half || Math.abs(lz) > half) return 0;
  const cell = maze.cell ?? 16;
  const wall = maze.wall ?? 2.4;
  const gx = ((lx + half) % cell + cell) % cell;
  const gz = ((lz + half) % cell + cell) % cell;
  const onWall = gx < wall || gz < wall || gx > cell - wall || gz > cell - wall;
  const gateX = Math.abs(lx) < maze.lane && lz < -half + cell;
  const gateZ = Math.abs(lz) < maze.lane && lx > half - cell;
  if (!onWall || gateX || gateZ) return -0.35;
  const edge = Math.min(gx, gz, cell - gx, cell - gz);
  return maze.bermHeight * smooth(0, wall, edge + wall);
}

function rangeRise(range, x, z, noise) {
  if (!range) return 0;
  // Metres into the mountain band from each edge. The foot line only wanders outward.
  const wander = 9 * (0.5 + 0.5 * noise(x / 46 + 2.3, z / 46 - 7.1));
  const east = x - range.eastFoot - wander;
  const north = z - range.northFoot - wander;
  const south = (range.southFoot - wander - z) * smooth(range.southFrom, range.southTo, x);
  const inside = Math.max(east, north, south);
  if (inside <= 0) return 0;
  const mass = smooth(0, range.rise, inside);
  // Sharp crests about 90 m apart, broken by smaller shoulders and loose detail.
  const crest = 1 - Math.abs(noise(x / 92 + 14, z / 92 - 5));
  const ridge = 0.34 + 0.62 * crest ** 2 + 0.15 * noise(x / 40, z / 33) + 0.05 * noise(x / 17, z / 14);
  const broken = 0.9 + 0.12 * noise(x / 27 + 6, z / 21 - 4);
  const gullyCut = 0.07 * Math.max(0, noise(x / 13, z / 31 + 9));
  const pass = east > 0 ? smooth(range.passWidth, range.passWidth * 2.4, Math.abs(z - range.passZ)) : 1;
  // The first slopes are broken foothills. Full range height starts farther out.
  const foothillBand = smooth(0, 10, inside) * (1 - smooth(0.08, 0.92, mass));
  const scatter = 0.5 + 0.5 * noise(x / 17 + 3.4, z / 14 - 1.8);
  const gap = 0.5 + 0.5 * noise(x / 9.5 - 2, z / 8.5 + 5);
  const brokenHill = Math.max(0, scatter * 0.72 + gap * 0.28 - 0.22);
  const foothillRise = mass + foothillBand * brokenHill * 0.24;
  return range.height * foothillRise * ridge * broken * pass * (1 - gullyCut * mass);
}

export function createTerrain(preset) {
  validatePreset(preset);
  const { seed, terrain: t, base: b, gully: g } = preset;
  const noise = createNoise2D(randomFromSeed(seed));
  const half = b.size / 2;
  const bounds = { minX: -t.width / 2, maxX: t.width / 2, minZ: -t.depth / 2, maxZ: t.depth / 2 };
  const road = createRoadProfile(preset.mainRoad, bounds, b, t);
  const crossing = createRoadCrossing(preset.roadCrossing, road, b, noise);
  const angle = t.duneDirection * Math.PI / 180;
  const duneX = Math.cos(angle), duneZ = Math.sin(angle);
  const gAngle = g.direction * Math.PI / 180;
  const gX = Math.cos(gAngle), gZ = Math.sin(gAngle);
  const rockAngle = t.rockGrainDirection * Math.PI / 180;
  const rockX = Math.cos(rockAngle), rockZ = Math.sin(rockAngle);
  const duneWavelength = t.duneWidth / t.duneFrequency;
  const detail = 1 - t.smoothing;
  let routeGrade;

  const centerX = b.centerX ?? 0, centerZ = b.centerZ ?? 0;
  function baseDistance(x, z) {
    return Math.max(Math.abs(x - centerX), Math.abs(z - centerZ)) - half;
  }

  function gullyProfile(u) {
    const center = g.meander * (0.50 * Math.sin(u * 2 * Math.PI / g.wavelength) +
      0.44 * noise(u / 63, 23.5) + 0.12 * noise(u / 26, -19.2));
    const halfWidth = g.width / 2 * (1 + 0.26 * noise(u / 35, -7.5) + 0.13 * Math.sin(u / 17));
    const depth = g.depth * (0.84 + 0.24 * noise(u / 60, 11) + 0.11 * Math.sin(u / 21));
    return { center, halfWidth, depth };
  }

  function channel(x, z, fromBase = baseDistance(x, z)) {
    const dx = x - g.centerX, dz = z - g.centerZ;
    const u = dx * gX + dz * gZ;
    const v = -dx * gZ + dz * gX;
    if (Math.abs(u) >= g.length / 2 || fromBase <= b.transitionWidth * 0.55 ||
        Math.abs(v) > g.meander * 1.12 + g.width * 1.4) return 0;
    const { center, halfWidth, depth } = gullyProfile(u);
    const bank = v - center;
    const asymmetric = halfWidth * (1 + Math.sign(bank) * 0.23 * noise(u / 59, -17.2));
    const brokenEdge = g.bankErosion * (3.4 * noise(u / 11, v / 8) + 1.7 * noise(u / 5, v / 4));
    const edge = Math.abs(bank + brokenEdge) / asymmetric;
    const profile = 1 - smooth(0.23, 1.23, edge);
    const ends = 1 - smooth(g.length * 0.40, g.length * 0.5, Math.abs(u));
    return depth * profile * ends * smooth(b.transitionWidth * 0.55, b.transitionWidth * 1.1, fromBase);
  }

  function crestAt(phase, windward) {
    const cycle = phase - Math.floor(phase);
    return cycle < windward ? smooth(0, windward, cycle) : 1 - smooth(windward, 1, cycle);
  }

  function exposedRock(x, z) {
    return smooth(-0.02, 0.64, noise(x / t.rockFieldScale - 38, z / t.rockFieldScale + 35));
  }

  function elevationAt(x, z) {
    const fromBase = baseDistance(x, z);
    if (fromBase <= 0) return b.elevation;
    const broad = 0.73 * noise(x / 245 + 71, z / 245) + 0.21 * noise(x / 113 - 27, z / 113 + 9) +
      0.06 * noise(x / 53, z / 53 - 11);
    const sandField = smooth(-0.45, 0.58, noise(x / t.duneFieldScale + 38, z / t.duneFieldScale - 67));
    const u = x * duneX + z * duneZ, v = -x * duneZ + z * duneX;
    const phase = u / duneWavelength + 0.27 * noise(x / 145, z / 145 + 78) + 0.21 * noise(v / 94, 34);
    const longCrest = crestAt(u / t.highDuneWidth + 0.31 * noise(v / 161, 52), 0.74);
    const highField = sandField * smooth(-0.5, 0.57, noise(u / 239 + 36, v / 181));
    const rockField = exposedRock(x, z);
    let duneScale = 1;
    for (const zone of t.duneZones ?? []) {
      const radius = Math.hypot((x - zone.centerX) / zone.radiusX, (z - zone.centerZ) / zone.radiusZ);
      duneScale *= lerp(zone.heightFactor, 1, smooth(0, 1, radius));
    }
    const dune = duneScale * (t.duneHeight * (0.07 + 0.80 * sandField) *
      (0.65 + 0.35 * noise(u / 130 + 36, v / 125)) * crestAt(phase, 0.69) +
      t.highDuneHeight * highField * longCrest) * (1 - 0.60 * rockField);

    const along = x * rockX + z * rockZ;
    const across = -x * rockZ + z * rockX;
    const fold = noise(along / 74 + 96, across / 19 + 0.26 * noise(along / 31, across / 43));
    const ledge = 0.65 * smooth(0.20, 0.77, fold) + 0.35 * smooth(-0.38, 0.16, fold);
    const broken = 0.7 + 0.3 * noise(along / 14, across / 6.5 + 11);
    const erosion = smooth(0.35, 0.82, noise(along / 18, across / 7.4 - 5));
    const outcrop = t.rockIntensity * rockField * ledge * broken * (1 - 0.22 * erosion) *
      (0.78 + 0.22 * noise(along / 23, across / 8 + 21));
    const hollow = -0.16 * detail * smooth(0.42, 0.86, noise(x / 46 + 8, z / 51 - 3));
    const wind = 0.12 * detail * noise(v / 34, u / 88 + 17);
    const groundDetail = detail * (t.surfaceRoughness * noise(x / 18 + 13, z / 18) +
      t.smallDetail * (0.7 * noise(x / 7, z / 7) + 0.3 * noise(x / 3.2, z / 3.2))) + hollow + wind;
    const natural = t.elevation + t.largeScaleRelief * broad + dune + outcrop + groundDetail;
    const ring = 1 - smooth(b.transitionWidth, b.transitionWidth * 1.7, fromBase);
    const raisedGround = lerp(natural, Math.max(natural, b.elevation + b.perimeterRise), ring);
    const integrated = lerp(b.elevation, raisedGround, smooth(0, b.transitionWidth, fromBase));
    const cut = channel(x, z, fromBase);
    // Flow cuts through the dunes. Keep the low-frequency relief in the bed, but suppress dune crests.
    const duneRemoval = cut > 0 ? 0.88 * dune * smooth(0, 0.80, cut / g.depth) : 0;
    const naturalHeight = integrated - cut - duneRemoval + mazeRise(preset.maze, x, z) + rangeRise(preset.range, x, z, noise);
    const graded = road ? road.gradeGround(x, z, naturalHeight) : naturalHeight;
    const washed = graded - (crossing?.cut(x, z, fromBase) ?? 0);
    const apron = gateApron(preset.gates, x, z);
    const padded = apron > 0 ? lerp(washed, b.elevation, apron) : washed;
    return clamp(routeGrade ? routeGrade(x, z, padded) : padded, t.minElevation, t.maxElevation);
  }

  function surfaceAt(x, z, height, slope) {
    const fromBase = baseDistance(x, z);
    if (fromBase <= 0) return [1, 0, 0];
    const boundary = b.transitionWidth * (0.61 + 0.15 * noise(x / 40 - 53, z / 39 + 16));
    const dirt = 1 - smooth(0, boundary, fromBase);
    const cut = Math.max(channel(x, z, fromBase) / g.depth,
      crossing ? crossing.cut(x, z, fromBase) / crossing.spec.depth : 0);
    const sediment = smooth(0.14, 0.82, cut);
    const strata = exposedRock(x, z);
    const steep = smooth(0.20, 0.69, slope);
    const exposure = clamp((strata * (0.46 + 0.54 * steep) + 0.44 * steep *
      smooth(t.elevation, t.elevation + 16, height) + 0.48 * steep * smooth(0.04, 0.6, cut)) *
      (1 - 0.73 * sediment));
    const rock = exposure * (1 - dirt);
    return [dirt, rock, sediment * Math.max(0, 1 - dirt - rock)];
  }

  function previewWeightsAt(x, z, height) {
    const slope = Math.hypot(
      elevationAt(x + 1, z) - elevationAt(x - 1, z),
      elevationAt(x, z + 1) - elevationAt(x, z - 1),
    ) / 2;
    return [...surfaceAt(x, z, height, slope), noise(x / 13 + 19, z / 13)];
  }

  return { bounds, baseDistance, elevationAt, surfaceAt, previewWeightsAt, channel, road, crossing,
    setRouteGrade: (grade) => { routeGrade = grade; } };
}

export function generateHeightfield(preset, terrain = createTerrain(preset)) {
  const size = preset.terrain.resolution;
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const heights = new Float32Array(size * size);
  for (let z = 0; z < size; z++) {
    const worldZ = lerp(minZ, maxZ, z / (size - 1));
    for (let x = 0; x < size; x++) {
      heights[z * size + x] = terrain.elevationAt(lerp(minX, maxX, x / (size - 1)), worldZ);
    }
  }
  return heights;
}
