// World metres. The compound centre inside its 1000 m square. The game uses the
// same offset in src/world/fortSableScale.js.
export const BASE_OFFSET = Object.freeze({ x: 270, z: 270 });

/** A point given relative to the compound centre. */
export const fromBase = (x, z) => ({ x: x + BASE_OFFSET.x, z: z + BASE_OFFSET.z });
