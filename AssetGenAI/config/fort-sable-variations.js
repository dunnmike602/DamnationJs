import baseline from './environments/sable_001.js';
import compoundFinish from './fort-sable-compound-finish.js';

export const variationRoot = 'exports/fort-sable/terrain';

// World-space survey of the existing Dustline road footprints. These are stored
// here so the standalone exporter has no game dependency.
const campFootprints = [
  ['gate-pad', 6.3928585, -100.5, 6.451667, 5.4815015],
  ['gen-pad', -4.5, 65.55, 4.8, 4.8],
  ['transmitter-pad', -66.75, 25.6008845, 4.8, 4.8],
  ['parade-road-s', 7.5, -12, 97.5, 4.5],
  ['parade-road-n', 0, 42, 82.5, 4.5],
  ['parade-road-w', -39, 15, 4.5, 58.5],
  ['parade-road-e', 39, 15, 4.5, 58.5],
  ['spur-hq', 0, 43.65, 4.5, 7.8],
  ['spur-hangar', -49.2432145, -4.5, 24.986429, 4.5],
  ['spur-armoury-n', 39, 50.25, 4.5, 21],
  ['spur-armoury', 51.859589, 58.5, 30.2191781, 4.5],
  ['spur-helipad', 54, -29.15625, 4.5, 38.8125],
  ['spur-bunker-01', 19.5117224, 44.2706748, 4.5, 9.0413496],
  ['spur-bunker-02', 9.0477716, -79.5357409, 9.3614932, 4.5],
  ['spur-barracks', 42.375, 3.1245505, 11.25, 4.5],
  ['spur-medical-n', -39, -21.375, 4.5, 14.25],
  ['spur-medical', -45.75, -30.75, 18, 4.5],
  ['spur-transmitter', -50.7, 25.6008845, 27.9, 4.5],
  ['medical-apron', -66, -30.75, 27, 21],
];
const campRoads = campFootprints.map(([id, x, z, width, depth]) => ({
  id, type: 'secondary', allowCompound: true, exactEdges: true,
  width: Math.min(width, depth), material: ['#856d54', '#ab906c'],
  points: width >= depth ? [{ x: x - width / 2, z }, { x: x + width / 2, z }]
    : [{ x, z: z - depth / 2 }, { x, z: z + depth / 2 }],
}));

const satelliteSpur = {
  id: 'spur-satellite-array', type: 'secondary', allowCompound: true, surfaceOnly: true,
  width: 4.5, join: 'spur-armoury-n',
  points: [{ x: 39, z: 60.75 }, { x: 43, z: 69 }, { x: 56, z: 75.5 },
    { x: 69, z: 76.5 }, { x: 77.5, z: 80.5 }],
};

const controlSpur = {
  id: 'spur-control-1', type: 'secondary', allowCompound: true, surfaceOnly: true,
  width: 4.5, join: 'parade-road-s',
  points: [{ x: 56.25, z: -12 }, { x: 61, z: -12 }, { x: 67, z: -10.7 }, { x: 70.5, z: -10.7 }],
};

const messSpur = {
  id: 'spur-mess', type: 'secondary', allowCompound: true, surfaceOnly: true,
  width: 3.5, join: 'parade-road-n',
  points: [{ x: -39, z: 42 }, { x: -41.6, z: 60.6 }],
};

export const fortSableVariants = new Map([
  ['SABLE_001', 'Balanced desert', 9181011, 9, 92, 3.3, 5.6, 3.1, 2.65, 6.7, 440, 10, 52],
  ['SABLE_002', 'Slightly more rugged', 9182077, 12, 81, 4.2, 7.1, 4.6, 2.95, 8.8, 515, 15, 60],
  ['SABLE_003', 'Softer desert', 9183109, 7, 125, 2.3, 4.9, 2.1, 2.4, 5.9, 360, 7, 66],
].map(([id, name, seed, duneHeight, duneWidth, highDuneHeight, largeScaleRelief, rockIntensity,
  crossingDepth, rearDepth, stones, outcrops, patches]) => [id, {
  ...baseline, id, name: `Fort Sable — ${name}`, seed,
  terrain: {
    ...baseline.terrain, elevation: 8.3, duneHeight, duneWidth, highDuneHeight, largeScaleRelief, rockIntensity,
    highDuneWidth: 154, surfaceRoughness: 0.67, smallDetail: 0.24, smoothing: 0.52,
  },
  base: { ...baseline.base, perimeterRise: 1.65 },
  gully: { ...baseline.gully, depth: rearDepth, width: 35, meander: 14, bankErosion: 0.27 },
  roadCrossing: { station: 26, width: 48, length: 310, depth: crossingDepth, meander: 13 },
  routeGrading: { maxGrade: 0.19, shoulder: 17, gradeLimit: 0.26 },
  mainRoad: { ...baseline.mainRoad, material: {
    asphalt: '#82694e', dust: '#ba9b71', paint: '#cfc8ad', centreMarks: false, earth: true,
    wornTarmac: id === 'SABLE_001'
      ? { asphalt: '#383839', dust: '#9a8161', agedAggregate: true, centreLine: { width: 0.14, paint: '#e5e2d7' } }
      : { asphalt: '#323235', dust: '#9a8161' },
  } },
  roads: [...baseline.roads, ...campRoads, ...(id === 'SABLE_001' ? [satelliteSpur, controlSpur, messSpur] : [])],
  materials: {
    ...baseline.materials,
    weatheredGround: true,
    ...(id === 'SABLE_001' ? { compoundFinish } : {}),
    dirt: { ...baseline.materials.dirt, light: '#b7a089', dark: '#8b7660', stones: true },
    sediment: { ...baseline.materials.sediment, light: '#ac9071', dark: '#735d47' },
  },
  rocks: { ...baseline.rocks, clusterCount: 14, maxOutcropRadius: 2.15, maxBoulderRadius: 1.65,
    counts: { stones, rocks: Math.floor(stones * 0.33), boulders: outcrops * 2, outcrops } },
  scrub: {
    desertPatches: patches, campPatches: 9, roadBuffer: 2.2,
    // Whitelist only surveyed unused strips near the perimeter. The parade,
    // buildings, drive, helipad, firing range and other inner areas are excluded.
    campZones: [
      { minX: -99, maxX: -88, minZ: 5, maxZ: 56 },
      { minX: -86, maxX: -41, minZ: 87, maxZ: 98 },
      { minX: 38, maxX: 85, minZ: 88, maxZ: 98 },
      { minX: 90, maxX: 99, minZ: -32, maxZ: 29 },
      { minX: -96, maxX: -83, minZ: -83, maxZ: -57 },
    ],
  },
}]));
