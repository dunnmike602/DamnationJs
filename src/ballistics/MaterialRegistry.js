import { DEFAULT_MATERIALS, createMaterialProperties } from './MaterialProperties.js';

/**
 * Central material classification: definitions + body handle → material/tags.
 */
export class MaterialRegistry {
  constructor(seed = DEFAULT_MATERIALS) {
    /** @type {Map<string, import('./MaterialProperties.js').MaterialProperties>} */
    this.materials = new Map();
    for (const [id, props] of Object.entries(seed)) {
      this.materials.set(id, props);
    }
    /** @type {Map<number, { materialId: string, tags: Set<string> }>} */
    this.bodies = new Map();
  }

  /**
   * @param {string} id
   * @param {Partial<import('./MaterialProperties.js').MaterialProperties>} overrides
   */
  define(id, overrides = {}) {
    const base = this.materials.get(id) || createMaterialProperties({ id });
    const next = createMaterialProperties({ ...base, ...overrides, id });
    this.materials.set(id, next);
    return next;
  }

  /**
   * @param {number} handle
   * @param {string} materialId
   * @param {string[] | Iterable<string>} [tags]
   */
  registerBody(handle, materialId, tags = []) {
    if (handle == null || !Number.isFinite(handle)) return;
    const tagSet = new Set(tags);
    const prev = this.bodies.get(handle);
    if (prev) {
      for (const tag of prev.tags) tagSet.add(tag);
    }
    this.bodies.set(handle, {
      materialId: materialId || prev?.materialId || 'default',
      tags: tagSet,
    });
  }

  /**
   * @param {number} handle
   * @param {string} tag
   */
  addTag(handle, tag) {
    if (handle == null || !Number.isFinite(handle)) return;
    const entry = this.bodies.get(handle);
    if (entry) {
      entry.tags.add(tag);
      return;
    }
    this.bodies.set(handle, { materialId: 'default', tags: new Set([tag]) });
  }

  /** @param {string} id */
  getMaterial(id) {
    return this.materials.get(id) || this.materials.get('default');
  }

  /**
   * @param {{ handle?: number } | null} body
   * @param {{ self?: boolean, movable?: boolean, materialId?: string }} [hints]
   */
  classify(body, hints = {}) {
    if (hints.self) {
      const materialId = hints.materialId || 'metal';
      return {
        materialId,
        material: this.getMaterial(materialId),
        tags: new Set(hints.movable ? ['movable'] : []),
        movable: !!hints.movable,
        self: true,
      };
    }

    const handle = body?.handle;
    const entry = handle != null ? this.bodies.get(handle) : null;
    const materialId = hints.materialId || entry?.materialId || 'default';
    const tags = new Set(entry?.tags || []);
    if (hints.movable) tags.add('movable');
    const movable = tags.has('movable') || !!hints.movable;

    return {
      materialId,
      material: this.getMaterial(materialId),
      tags,
      movable,
      building: tags.has('building'),
      ridable: tags.has('ridable'),
      self: false,
    };
  }

  clearBodies() {
    this.bodies.clear();
  }
}

/** Shared registry used by world builders and Gun. */
export const materialRegistry = new MaterialRegistry();
