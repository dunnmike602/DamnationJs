export default {
  id: 'SABLE_001',
  name: 'Fort Sable Rocky Desert',
  seed: 647110,
  terrain: {
    width: 500, depth: 500, minElevation: -50, maxElevation: 50,
    resolution: 2048, previewSegments: 256,
    elevation: 11, largeScaleRelief: 11,
    duneHeight: 25, duneWidth: 59, duneFrequency: 1, duneDirection: 112,
    duneFieldScale: 180, highDuneHeight: 15, highDuneWidth: 115,
    rockIntensity: 10, rockFieldScale: 122, rockGrainDirection: 31,
    surfaceRoughness: 0.95, smallDetail: 0.32, smoothing: 0.38,
  },
  base: {
    size: 211, elevation: 4, transitionWidth: 38, perimeterRise: 4,
  },
  gully: {
    centerX: 0, centerZ: 186, direction: 6, length: 460,
    width: 27, depth: 14, meander: 23, wavelength: 167, bankErosion: 0.35,
  },
  materials: {
    resolution: 2048,
    sand: { light: '#d8b381', dark: '#ac8558', roughness: 0.88, relief: 0.025 },
    rock: { light: '#978779', dark: '#59524c', roughness: 0.83, relief: 0.115 },
    dirt: { light: '#b5a08a', dark: '#897761', roughness: 0.94, relief: 0.028 },
    sediment: { light: '#c4aa8e', dark: '#8a6e57', roughness: 0.91, relief: 0.061 },
  },
  // Surveyed from the game's drive ribbon, not the shorter ROAD.toZ terrain apron.
  mainRoad: {
    start: { x: 2.379525, z: -250 },
    end: { x: 2.379525, z: -14.25 },
    width: 5.3,
    grade: { startElevation: 2, endElevation: 4, levelAt: 144.5, flatApron: 3.5, shoulderWidth: 32 },
    material: { asphalt: '#494647', dust: '#b59a74', paint: '#cfc8ad', centreMarks: true },
  },
  roads: [
    { id: 'east-service', type: 'secondary', width: 4.7, join: 'main-road',
      points: [{ x: 2.379525, z: -168 }, { x: 43, z: -173 }, { x: 91, z: -159 },
        { x: 144, z: -137 }, { x: 171, z: -105 }] },
    { id: 'west-desert', type: 'dirt', width: 3.9, join: 'main-road',
      points: [{ x: 2.379525, z: -203 }, { x: -47, z: -213 }, { x: -99, z: -210 },
        { x: -153, z: -178 }, { x: -210, z: -156 }] },
    { id: 'western-vehicle-track', type: 'rough', width: 2.9, join: 'west-desert',
      points: [{ x: -153, z: -178 }, { x: -167, z: -143 }, { x: -199, z: -119 },
        { x: -213, z: -58 }, { x: -216, z: -31 }] },
    { id: 'east-patrol', type: 'patrol', width: 3.3, join: 'east-service',
      points: [{ x: 171, z: -105 }, { x: 157, z: -69 }, { x: 152, z: 2 },
        { x: 148, z: 70 }, { x: 130, z: 124 }, { x: 89, z: 140 }, { x: 31, z: 145 }] },
  ],
  rocks: {
    variants: 5, clusterCount: 18, roadBuffer: 0.75,
    counts: { stones: 650, rocks: 290, boulders: 105, outcrops: 32 },
  },
};
