// World metres, surveyed from the existing game placements. These are surface
// finishes only. They do not change structures, the terrain grid or collisions.
const patches = [
  ['hq', 0, 51.5628314, 14.8, 4.1],
  ['hangar', -66.75, -4.5, 13.7, 3.8],
  ['armoury', 70.2842466, 58.5, 11.6, 3.3],
  ['barracks', 49.6622947, 3.1245505, 12.6, 3.4],
  ['medical', -66, -37.5, 16.4, 5, 'medical-apron'],
  ['helipad', 54, -58.5, 22.6, 5.6],
  ['bunker-01', 19.5117224, 51.5628314, 7.1, 2.8],
  ['bunker-02', 16.5, -79.5357409, 7.1, 2.8],
  ['generator', -4.5, 65.55, 4.05, 2.25, 'gen-pad'],
  ['transmitter', -66.75, 25.6008845, 4.1, 2.15, 'transmitter-pad'],
  ['control-tower', 74.3, -10.7, 11.5, 2.7],
];

export default {
  circles: patches.map(([id, x, z, radius, feather, replaceRibbon]) => ({
    id, x, z, radius, feather, ...(replaceRibbon ? { replaceRibbon } : {}),
  })),
  parade: { x: 0, z: 15, width: 72, depth: 48, feather: 1.65 },
  roadAppearance: { dark: '#6e5945', light: '#a48a6b', opacity: 0.88 },
  hardstands: [
    { id: 'satellite-array', x: 84.9, z: 91.25, width: 22, depth: 26.5, radius: 2.8, feather: 1.65 },
  ],
  softEdges: { cornerRadius: 16, sandReach: 12, approaches: ['east-service', 'west-desert'] },
};
