import { ensureMovable, forgetMovable, stashMovable } from './movable.js';

export const CHUNK_SIZE = 64;
export const CHUNK_RADIUS = 140;

export function chunkKeyAt(x, z) {
  return `${Math.floor(x / CHUNK_SIZE)}:${Math.floor(z / CHUNK_SIZE)}`;
}

export function chunkCenter(key) {
  const [x, z] = key.split(':').map(Number);
  return { x: (x + 0.5) * CHUNK_SIZE, z: (z + 0.5) * CHUNK_SIZE };
}

export function chunkBounds(key) {
  const [x, z] = key.split(':').map(Number);
  return {
    minX: x * CHUNK_SIZE,
    maxX: (x + 1) * CHUNK_SIZE,
    minZ: z * CHUNK_SIZE,
    maxZ: (z + 1) * CHUNK_SIZE,
  };
}

function keysNear(district, x, z) {
  const keys = new Set();
  const minX = Math.floor(district.minX / CHUNK_SIZE);
  const maxX = Math.floor((district.maxX - 0.001) / CHUNK_SIZE);
  const minZ = Math.floor(district.minZ / CHUNK_SIZE);
  const maxZ = Math.floor((district.maxZ - 0.001) / CHUNK_SIZE);
  for (let cx = minX; cx <= maxX; cx += 1) {
    for (let cz = minZ; cz <= maxZ; cz += 1) {
      const key = `${cx}:${cz}`;
      const center = chunkCenter(key);
      if (Math.hypot(center.x - x, center.z - z) <= CHUNK_RADIUS) keys.add(key);
    }
  }
  return keys;
}

export class ChunkStream {
  constructor(physics, parent, build, bounds) {
    this.physics = physics;
    this.parent = parent;
    this.build = build;
    this.bounds = bounds;
    this.loaded = new Map();
    this.meshes = new Map();
    this.focus = { x: 0, y: 0, z: 0 };
  }

  wanted(x, z) {
    return this.bounds ? keysNear(this.bounds, x, z) : new Set();
  }

  update(position) {
    this.focus = { x: position.x, y: position.y, z: position.z };
    const wanted = this.wanted(position.x, position.z);
    for (const key of this.loaded.keys()) {
      if (!wanted.has(key)) this.unload(key);
    }
    for (const key of wanted) {
      if (!this.loaded.has(key)) this.load(key);
    }
  }

  load(key) {
    const built = this.build(key);
    ensureMovable(built.group);
    this.parent.add(built.group);
    this.loaded.set(key, built);
    for (const entry of built.named) this.meshes.set(entry.id, entry.mesh);
  }

  unload(key) {
    const built = this.loaded.get(key);
    if (!built) return;
    this.parent.remove(built.group);
    built.group.traverse((child) => {
      if (child.isMesh && child.geometry && !child.userData.sharedGeometry) child.geometry.dispose();
    });
    for (const body of built.bodies) {
      // Drop movable bookkeeping first so a reused handle never maps to a removed body.
      stashMovable(body);
      forgetMovable(body.handle);
      this.physics.world.removeRigidBody(body);
    }
    for (const entry of built.named) this.meshes.delete(entry.id);
    this.loaded.delete(key);
  }

  reload() {
    for (const key of [...this.loaded.keys()]) this.unload(key);
    this.update(this.focus);
  }

  hide(id) {
    const mesh = this.meshes.get(id);
    if (!mesh) return;
    mesh.visible = false;
  }
}
