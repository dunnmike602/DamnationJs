/**
 * World interaction tags (collision protocol).
 *
 * BUILDING — fixed; truck and player collide; cannot be moved.
 * MOVABLE  — tipped by truck and weapons; player walks through.
 * PICKABLE — the player can push it by walking into it. It can later enter the inventory.
 * RIDABLE  — truck drives over; player must jump / climb.
 * Unmarked — no collider for truck or player (walk / drive through).
 */

export const WorldTag = Object.freeze({
  BUILDING: 'building',
  MOVABLE: 'movable',
  RIDABLE: 'ridable',
  PICKABLE: 'pickable',
});

/** Rapier membership bits (high 16 of collision groups). */
export const Membership = Object.freeze({
  TRUCK: 0x0001,
  MOVABLE: 0x0002,
  PLAYER: 0x0004,
  BUILDING: 0x0008,
  RIDABLE: 0x0010,
  GROUND: 0x0020,
  PICKABLE: 0x0040,
});

/**
 * @param {number} membership
 * @param {number} filter
 */
export function interactionGroups(membership, filter) {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

/** The chassis collides with the world, not the player character. */
export const TRUCK_GROUPS = interactionGroups(
  Membership.TRUCK,
  0xffff & ~(Membership.RIDABLE | Membership.PLAYER),
);

/** Only the character's movement queries use the full truck shell. */
export const TRUCK_PLAYER_HULL_GROUPS = interactionGroups(Membership.TRUCK, Membership.PLAYER);

/** Player ignores MOVABLE (walks through tipped plants). */
export const PLAYER_GROUPS = interactionGroups(
  Membership.PLAYER,
  0xffff & ~Membership.MOVABLE,
);

/** Fort walls, sandstone, and other hard blockers. */
export const BUILDING_GROUPS = interactionGroups(Membership.BUILDING, 0xffff);

/** rock1 / rock2 / pebbles — solid for player only. */
export const RIDABLE_GROUPS = interactionGroups(
  Membership.RIDABLE,
  0xffff & ~Membership.TRUCK,
);

/** Cactus and other tippables — truck and weapons, not player. */
export const MOVABLE_GROUPS = interactionGroups(
  Membership.MOVABLE,
  0xffff & ~Membership.PLAYER & ~Membership.MOVABLE,
);

/**
 * Pickable objects collide with the player, the truck, the ground, buildings, and other pickable objects.
 * They do not collide with ordinary movable objects.
 */
export const PICKABLE_GROUPS = interactionGroups(
  Membership.PICKABLE,
  0xffff & ~Membership.MOVABLE,
);

/** Fallen movable: rest on ground, ignore truck. */
export const MOVABLE_FALLEN_GROUPS = interactionGroups(
  Membership.MOVABLE,
  0xffff & ~Membership.PLAYER & ~Membership.MOVABLE & ~Membership.TRUCK,
);

/** Terrain surface. */
export const GROUND_GROUPS = interactionGroups(Membership.GROUND, 0xffff);

/** Terrain can be a heightfield or a triangle mesh. Structures also use triangle meshes. */
export function isTerrainCollider(collider, RAPIER) {
  const shape = collider.shapeType();
  return shape === RAPIER.ShapeType.HeightField ||
    (shape === RAPIER.ShapeType.TriMesh && collider.collisionGroups?.() === GROUND_GROUPS);
}

/**
 * @param {string | null | undefined} tag
 * @returns {number | null} Rapier groups, or null when unmarked (no collider).
 */
export function groupsForTag(tag) {
  if (tag === WorldTag.BUILDING) return BUILDING_GROUPS;
  if (tag === WorldTag.MOVABLE) return MOVABLE_GROUPS;
  if (tag === WorldTag.RIDABLE) return RIDABLE_GROUPS;
  if (tag === WorldTag.PICKABLE) return PICKABLE_GROUPS;
  return null;
}

/**
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function normalizeWorldTag(value) {
  if (value === WorldTag.BUILDING || value === WorldTag.MOVABLE || value === WorldTag.RIDABLE
    || value === WorldTag.PICKABLE) {
    return value;
  }
  return null;
}
