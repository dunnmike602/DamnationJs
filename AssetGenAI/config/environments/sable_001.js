export default {
  id: 'SABLE_001',
  name: 'Fort Sable Rocky Desert',
  seed: 647110,
  terrain: {
    width: 500, depth: 500, minElevation: -50, maxElevation: 50,
    resolution: 2048, previewSegments: 256,
    elevation: 8.5, largeScaleRelief: 7,
    duneHeight: 16, duneWidth: 54, duneFrequency: 1, duneDirection: 118,
    duneFieldScale: 170, highDuneHeight: 11, highDuneWidth: 108,
    rockIntensity: 8, rockFieldScale: 118, rockGrainDirection: 28,
    surfaceRoughness: 0.82, smallDetail: 0.28, smoothing: 0.42,
    duneZones: [
      { centerX: -120, centerZ: -150, radiusX: 90, radiusZ: 70, heightFactor: 1.55 },
      { centerX: -170, centerZ: -40, radiusX: 55, radiusZ: 80, heightFactor: 1.25 },
      { centerX: 20, centerZ: -40, radiusX: 70, radiusZ: 50, heightFactor: 0.35 },
      { centerX: -95, centerZ: -115, radiusX: 70, radiusZ: 70, heightFactor: 0.18 },
    ],
  },
  base: {
    size: 211, elevation: 4, transitionWidth: 28, perimeterRise: 2.4,
    centerX: 110, centerZ: 100,
  },
  gully: {
    centerX: -205, centerZ: 10, direction: 88, length: 280,
    width: 16, depth: 7, meander: 12, wavelength: 90, bankErosion: 0.3,
  },
  gates: [
    { x: 35, z: -8, radiusX: 14, radiusZ: 18 },
    { x: 220, z: 70, radiusX: 18, radiusZ: 14 },
  ],
  maze: {
    centerX: -95, centerZ: -115, size: 120, cell: 16, wall: 2.8, lane: 5, bermHeight: 4.2,
  },
  range: {
    eastFrom: 175, eastTo: 235, southFrom: -20, southTo: -210,
    southEastFrom: 90, height: 16, passZ: -70, passWidth: 14,
  },
  materials: {
    resolution: 2048,
    sand: { light: '#e0b56a', dark: '#b88845', roughness: 0.9, relief: 0.028 },
    rock: { light: '#c46a3a', dark: '#7a3d24', roughness: 0.84, relief: 0.12 },
    dirt: { light: '#b08962', dark: '#7d5c3e', roughness: 0.94, relief: 0.03 },
    sediment: { light: '#c4a078', dark: '#8a6848', roughness: 0.91, relief: 0.055 },
  },
  // Straight graded approach into the southwest gate. The curved tarmac is the driven road.
  mainRoad: {
    start: { x: -236, z: -62 },
    end: { x: 35, z: -1 },
    width: 5.3,
    grade: { startElevation: 3.2, endElevation: 4, levelAt: 252, flatApron: 3.5, shoulderWidth: 28 },
    material: { asphalt: '#494647', dust: '#b59a74', paint: '#cfc8ad', centreMarks: true },
  },
  roads: [
    { id: 'southwest-tarmac', type: 'secondary', width: 5.3, join: 'main-road',
      material: ['#4a4748', '#8d8478'],
      points: [{ x: -208.68346660806486, z: -55.85126001140944 }, { x: -170, z: -40 }, { x: -120, z: -55 },
        { x: -80, z: -36 }, { x: -30, z: -42 }, { x: 10, z: -28 }, { x: 28, z: -18 }, { x: 35, z: -16 }] },
    { id: 'east-tarmac', type: 'secondary', width: 5.3,
      material: ['#4a4748', '#8d8478'],
      points: [{ x: 221, z: 70 }, { x: 230, z: 54 }, { x: 240, z: 30 }, { x: 246, z: 12 }] },
    { id: 'maze-track', type: 'dirt', width: 3.6, join: 'southwest-tarmac',
      points: [{ x: -80, z: -36 }, { x: -88, z: -62 }, { x: -95, z: -88 }, { x: -95, z: -108 }] },
    { id: 'desert-track', type: 'dirt', width: 3.4, join: 'maze-track',
      points: [{ x: -88, z: -62 }, { x: -40, z: -78 }, { x: 10, z: -96 }, { x: 48, z: -130 }] },
  ],
  routeGrading: { maxGrade: 0.18, shoulder: 16, gradeLimit: 0.26 },
  rocks: {
    variants: 5, clusterCount: 16, roadBuffer: 0.75,
    counts: { stones: 520, rocks: 240, boulders: 90, outcrops: 28 },
  },
};
