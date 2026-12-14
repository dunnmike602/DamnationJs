import { describe, it, expect, beforeEach } from 'vitest';
import { MaterialRegistry } from '../MaterialRegistry.js';
import { buildCollision } from '../CollisionDetection.js';
import { resolveCollision } from '../CollisionResolver.js';
import { isMovableCollision, movableStopResult } from '../MovableObjectHandler.js';
import { SimulationEventLogger } from '../SimulationEventLogger.js';
import * as THREE from 'three';

function fakeBody(handle) {
  return { handle };
}

function hitOn(body, { self = false, toi = 1 } = {}) {
  return {
    toi,
    body,
    self,
    normal: new THREE.Vector3(0, 1, 0),
  };
}

function classifyAndResolve(registry, logger, handle, materialId, tags = [], roundState = {}) {
  if (handle != null) registry.registerBody(handle, materialId, tags);
  const body = handle != null ? fakeBody(handle) : null;
  const origin = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3(0, 0, 1);
  const collision = buildCollision(hitOn(body), origin, direction, {
    registry,
    movableHint: tags.includes('movable'),
  });
  collision.movable = isMovableCollision(collision, body) || collision.tags.has('movable');

  let result;
  if (collision.movable) {
    result = movableStopResult(collision);
  } else {
    result = resolveCollision(collision, {
      bounces: 0,
      maxBounces: 3,
      speed: 200,
      ...roundState,
    }, { random: () => 0.5 });
  }

  logger.log({
    type: 'collision',
    materialId: result.materialId,
    action: result.action,
    movable: !!result.movable,
  });
  return { collision, result };
}

describe('material interaction', () => {
  /** @type {MaterialRegistry} */
  let registry;
  /** @type {SimulationEventLogger} */
  let logger;

  beforeEach(() => {
    registry = new MaterialRegistry();
    logger = new SimulationEventLogger();
  });

  it('1. collides with concrete as ricochet', () => {
    const { result } = classifyAndResolve(registry, logger, 1, 'concrete');
    expect(result.materialId).toBe('concrete');
    expect(result.action).toBe('ricochet');
  });

  it('2. collides with tarmac as ricochet', () => {
    const { result } = classifyAndResolve(registry, logger, 2, 'tarmac');
    expect(result.materialId).toBe('tarmac');
    expect(result.action).toBe('ricochet');
  });

  it('3. collides with metal as ricochet', () => {
    const { result } = classifyAndResolve(registry, logger, 3, 'metal');
    expect(result.materialId).toBe('metal');
    expect(result.action).toBe('ricochet');
    expect(result.spread).toBeLessThan(registry.getMaterial('concrete').spread);
  });

  it('4. collides with sand and stops', () => {
    const { result } = classifyAndResolve(registry, logger, 4, 'sand');
    expect(result.materialId).toBe('sand');
    expect(result.action).toBe('stop');
  });

  it('5. collides with vegetation and stops', () => {
    const { result } = classifyAndResolve(registry, logger, 5, 'vegetation');
    expect(result.materialId).toBe('vegetation');
    expect(result.action).toBe('stop');
  });

  it('6. collides with a generic movable object and stops', () => {
    const { result } = classifyAndResolve(registry, logger, 6, 'vegetation', ['movable']);
    expect(result.action).toBe('stop');
    expect(result.movable).toBe(true);
  });

  it('7. movable tag overrides metal material (priority stop)', () => {
    const { result, collision } = classifyAndResolve(registry, logger, 7, 'metal', ['movable']);
    expect(collision.materialId).toBe('metal');
    expect(result.action).toBe('stop');
    expect(result.movable).toBe(true);
  });

  it('8. multiple collision events are recorded separately', () => {
    classifyAndResolve(registry, logger, 10, 'concrete');
    classifyAndResolve(registry, logger, 11, 'sand');
    classifyAndResolve(registry, logger, 12, 'metal', ['movable']);
    expect(logger.size).toBe(3);
    expect(logger.list().map((e) => e.materialId)).toEqual(['concrete', 'sand', 'metal']);
  });

  it('9. collision event logging captures action and material', () => {
    classifyAndResolve(registry, logger, 20, 'tarmac');
    const [event] = logger.list();
    expect(event.type).toBe('collision');
    expect(event.materialId).toBe('tarmac');
    expect(event.action).toBe('ricochet');
    expect(event.movable).toBe(false);
  });

  it('10. identical inputs yield consistent resolve behaviour', () => {
    registry.registerBody(30, 'concrete');
    const origin = new THREE.Vector3(0, 1, 0);
    const direction = new THREE.Vector3(0, 0, 1);
    const body = fakeBody(30);
    const a = buildCollision(hitOn(body), origin, direction, { registry });
    const b = buildCollision(hitOn(body), origin, direction, { registry });
    const ra = resolveCollision(a, { bounces: 0, maxBounces: 3, speed: 200 }, { random: () => 0.5 });
    const rb = resolveCollision(b, { bounces: 0, maxBounces: 3, speed: 200 }, { random: () => 0.5 });
    expect(ra).toEqual(rb);
    expect(ra.action).toBe('ricochet');
    expect(ra.speedKeep).toBe(rb.speedKeep);
  });

  it('11. absorption + bullet tag stops with no ricochet', () => {
    const { result } = classifyAndResolve(registry, logger, 40, 'absorption', [], {
      bulletTags: ['bullet'],
    });
    expect(result.materialId).toBe('absorption');
    expect(result.action).toBe('stop');
    expect(result.absorbed).toBe(true);
  });

  it('12. absorption without bullet tag ignores absorb and ricochets', () => {
    const { result } = classifyAndResolve(registry, logger, 41, 'absorption', [], {
      bulletTags: [],
    });
    expect(result.materialId).toBe('absorption');
    expect(result.action).toBe('ricochet');
    expect(result.absorbed).toBeUndefined();
  });
});
