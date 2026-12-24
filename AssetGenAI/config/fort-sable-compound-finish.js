import { BASE_OFFSET, fromBase } from './fort-sable-site.js';

// World metres, surveyed from the existing game placements. These are surface
// finishes only. They do not change structures, the terrain grid or collisions.
const barracksAdditions = [
  ['barracks-02', 24.5626664],
  ['barracks-03', 46.0007823],
];

const patches = [
  ['hq', 0, 51.5628314, 14.8, 4.1],
  ['hangar', -66.75, -4.5, 13.7, 3.8],
  ['hangar-02', -66.75, 25.6008845, 13.7, 3.8, 'transmitter-pad'],
  ['hangar-03', -66.75, 50.8699097, 13.7, 3.8],
  ['armoury', 70.2842466, 58.5, 11.6, 3.3],
  ['barracks', 49.6622947, 3.1245505, 12.6, 3.4],
  ...barracksAdditions.map(([id, z]) => [id, 49.6622947, z, 12.6, 3.4]),
  ['medical', -66, -37.5, 16.4, 5, 'medical-apron'],
  ['medical-02', -78.9552716, -30.75, 12.5, 3.6],
  ['helipad', 54, -58.5, 22.6, 5.6],
  ['mess', -41.6, 69.6, 16.5, 3.4],
  ['bunker-01', 19.5117224, 51.5628314, 7.1, 2.8],
  ['bunker-02', 16.5, -79.5357409, 7.1, 2.8],
  ['generator', -4.5, 65.55, 4.05, 2.25, 'gen-pad'],
  ['generator-02', -9, 65.55, 4.05, 2.25],
  ['generator-03', 0, 65.55, 4.05, 2.25],
  ['control-tower', 74.3, -10.7, 11.5, 2.7],
];

export default {
  circles: patches.map(([id, x, z, radius, feather, replaceRibbon]) => ({
    id, x: x + BASE_OFFSET.x, z: z + BASE_OFFSET.z, radius, feather, ...(replaceRibbon ? { replaceRibbon } : {}),
  })),
  parade: { x: BASE_OFFSET.x, z: 15 + BASE_OFFSET.z, width: 72, depth: 48, feather: 1.65 },
  roadAppearance: { dark: '#6e5945', light: '#a48a6b', opacity: 0.88 },
  // Overlap faded ends at joins and paint the new barracks approaches. These strips affect the surface maps
  // only; the road survey, ribbons and masks still use the original routes.
  roadStitches: [
    { width: 5.3, from: fromBase(-75, -102.2), to: fromBase(-75, -98.6) },
    { width: 5.4815015, from: fromBase(-71.83, -100.5), to: fromBase(-65.38, -100.5) },
    { width: 5.3, from: fromBase(102.4, -30), to: fromBase(98.2, -30) },
    { width: 5.4815015, from: fromBase(100.5, -26.83), to: fromBase(100.5, -20.38) },
    { width: 4.5, from: { x: 2.4 + BASE_OFFSET.x, z: -79.5357409 + BASE_OFFSET.z }, to: { x: 6.6 + BASE_OFFSET.x, z: -79.5357409 + BASE_OFFSET.z } },
    { width: 4.5, from: { x: -39 + BASE_OFFSET.x, z: -16.25 + BASE_OFFSET.z }, to: { x: -39 + BASE_OFFSET.x, z: -12 + BASE_OFFSET.z } },
    { width: 4.5, from: { x: -39 + BASE_OFFSET.x, z: -26.25 + BASE_OFFSET.z }, to: { x: -39 + BASE_OFFSET.x, z: -31.25 + BASE_OFFSET.z } },
    ...barracksAdditions.map(([, z]) => ({ width: 4.5, from: { x: 37.5 + BASE_OFFSET.x, z: z + BASE_OFFSET.z }, to: { x: 48 + BASE_OFFSET.x, z: z + BASE_OFFSET.z } })),
  ],
  hardstands: [
    { id: 'satellite-array', x: 84.9 + BASE_OFFSET.x, z: 91.25 + BASE_OFFSET.z, width: 22, depth: 26.5, radius: 2.8, feather: 1.65 },
  ],
  softEdges: { cornerRadius: 16, sandReach: 12, approaches: ['east-tarmac', 'southwest-tarmac'] },
};
