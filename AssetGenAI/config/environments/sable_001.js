import { BASE_OFFSET, fromBase } from '../fort-sable-site.js';

// The berm maze keeps its pattern at 1.5 times the first 120 m version. Its
// nearest corner is 200 m from the south-west fence corner.
const MAZE = { centerX: -50, centerZ: -81.1, size: 180, cell: 24, wall: 4.2, lane: 7.5, bermHeight: 4.2 };

export default {
  id: 'SABLE_001',
  name: 'Fort Sable Rocky Desert',
  seed: 647110,
  terrain: {
    width: 1000, depth: 1000, minElevation: -50, maxElevation: 50,
    resolution: 2048, previewSegments: 512,
    elevation: 8.5, largeScaleRelief: 7,
    duneHeight: 16, duneWidth: 54, duneFrequency: 1, duneDirection: 118,
    duneFieldScale: 170, highDuneHeight: 11, highDuneWidth: 108,
    rockIntensity: 8, rockFieldScale: 118, rockGrainDirection: 28,
    surfaceRoughness: 0.82, smallDetail: 0.28, smoothing: 0.42,
    duneZones: [
      { centerX: -170, centerZ: -280, radiusX: 220, radiusZ: 150, heightFactor: 1.55 },
      { centerX: -330, centerZ: 60, radiusX: 130, radiusZ: 190, heightFactor: 1.25 },
      { centerX: 130, centerZ: 70, radiusX: 150, radiusZ: 110, heightFactor: 0.35 },
      { centerX: MAZE.centerX, centerZ: MAZE.centerZ, radiusX: 105, radiusZ: 105, heightFactor: 0.18 },
    ],
  },
  base: {
    size: 211, elevation: 4, transitionWidth: 28, perimeterRise: 2.4,
    centerX: BASE_OFFSET.x, centerZ: BASE_OFFSET.z,
  },
  gully: {
    centerX: -385, centerZ: 40, direction: 88, length: 480,
    width: 16, depth: 7, meander: 12, wavelength: 90, bankErosion: 0.3,
  },
  gates: [
    { ...fromBase(-75, -108), radiusX: 14, radiusZ: 18 },
    { ...fromBase(110, -30), radiusX: 18, radiusZ: 14 },
  ],
  maze: MAZE,
  // Mountains along the north and east edges, 50 m clear of the fence. They turn
  // the south-east corner and fade out before the open ground to the south.
  range: {
    eastFoot: 425, northFoot: 425, southFoot: -425, southFrom: 170, southTo: 330,
    rise: 46, height: 16, passZ: 130, passWidth: 14,
  },
  materials: {
    resolution: 3072,
    sand: { light: '#e0b56a', dark: '#b88845', roughness: 0.9, relief: 0.028 },
    rock: { light: '#c46a3a', dark: '#7a3d24', roughness: 0.84, relief: 0.12 },
    dirt: { light: '#b08962', dark: '#7d5c3e', roughness: 0.94, relief: 0.03 },
    sediment: { light: '#c4a078', dark: '#8a6848', roughness: 0.91, relief: 0.055 },
  },
  // Straight graded approach into the southwest gate. The curved tarmac is the driven road.
  mainRoad: {
    start: fromBase(-173, -123),
    end: fromBase(-75, -101),
    width: 5.3,
    grade: { startElevation: 5, endElevation: 4, levelAt: 64, startBlend: 40, flatApron: 3.5, shoulderWidth: 28 },
    material: { asphalt: '#494647', dust: '#b59a74', paint: '#cfc8ad', centreMarks: true },
  },
  roads: [
    { id: 'southwest-tarmac', type: 'secondary', width: 5.3,
      material: ['#4a4748', '#8d8478'],
      points: [{ x: -496, z: 44 }, { x: -420, z: 66 }, { x: -330, z: 50 }, { x: -230, z: 82 },
        { x: -130, z: 62 }, { x: -30, z: 88 }, { x: 60, z: 82 }, { x: 130, z: 112 },
        fromBase(-92, -134), fromBase(-78, -122), fromBase(-75, -108.7)] },
    { id: 'east-tarmac', type: 'secondary', width: 5.3,
      material: ['#4a4748', '#8d8478'],
      points: [fromBase(111, -30), { x: 398, z: 222 }, { x: 420, z: 176 }, { x: 452, z: 142 }, { x: 493, z: 126 }] },
    { id: 'maze-track', type: 'dirt', width: 3.6, join: 'southwest-tarmac',
      points: [{ x: -30, z: 88 }, { x: -34, z: 42 }, { x: -46, z: 0 }, { x: -50, z: -36 }, { x: -50, z: -70 }] },
    { id: 'desert-track', type: 'dirt', width: 3.4, join: 'maze-track',
      points: [{ x: -34, z: 42 }, { x: 40, z: 28 }, { x: 100, z: -40 }, { x: 140, z: -140 }, { x: 205, z: -230 }] },
  ],
  routeGrading: { maxGrade: 0.18, shoulder: 16, gradeLimit: 0.26 },
  rocks: {
    variants: 5, clusterCount: 16, roadBuffer: 0.75,
    counts: { stones: 520, rocks: 240, boulders: 90, outcrops: 28 },
  },
};
