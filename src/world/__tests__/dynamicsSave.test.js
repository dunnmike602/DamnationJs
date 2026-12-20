import { describe, it, expect, beforeEach } from 'vitest';
import { WorldState, validateSaveData } from '../WorldState.js';
import {
  normalizeDynamics,
  normalizeMovables,
  normalizeLoadout,
  normalizeHangarDoors,
  normalizeDummies,
} from '../dynamicsState.js';
import {
  createMovableBody,
  forgetMovable,
  resetMovables,
  restoreMovables,
  snapshotMovables,
  stashMovable,
  unlockMovable,
} from '../movable.js';
import { Combatant } from '../../combat/Combatant.js';
import { Weapon } from '../../combat/Weapon.js';

function fakePhysics() {
  const bodies = new Map();
  let next = 1;
  const chain = (target) => new Proxy(target, {
    get(object, key) {
      if (key in object) return object[key];
      return (...args) => {
        object.calls = object.calls || [];
        object.calls.push([key, args]);
        if (key === 'setTranslation') {
          object.translation = args.length === 3 ? { x: args[0], y: args[1], z: args[2] } : args[0];
        }
        if (key === 'setRotation') object.rotation = args[0];
        return chain(object);
      };
    },
  });
  const RAPIER = {
    RigidBodyDesc: { dynamic: () => chain({}) },
    ColliderDesc: { cuboid: () => chain({}) },
  };
  const world = {
    createRigidBody(desc) {
      const handle = next;
      next += 1;
      const body = {
        handle,
        position: { ...desc.translation },
        quaternion: { ...desc.rotation },
        translationLocked: false,
        groups: null,
        sleeping: false,
        translation() { return this.position; },
        rotation() { return this.quaternion; },
        setTranslation(value) { this.position = { ...value }; },
        setRotation(value) { this.quaternion = { ...value }; },
        setLinvel() {},
        setAngvel() {},
        lockTranslations(on) { this.translationLocked = on; },
        lockRotations() {},
        isSleeping() { return this.sleeping; },
        numColliders() { return 1; },
        collider: () => ({
          setCollisionGroups: (groups) => { body.groups = groups; },
          setSolverGroups() {},
        }),
      };
      bodies.set(handle, body);
      return body;
    },
    createCollider() {},
    getRigidBody: (handle) => bodies.get(handle) ?? null,
    removeRigidBody(body) { bodies.delete(body.handle); },
  };
  return { RAPIER, world };
}

const SIZE = { x: 0.5, y: 1, z: 0.5 };
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

describe('dynamics normalizers', () => {
  it('returns null for data that is not an object', () => {
    expect(normalizeDynamics(null)).toBeNull();
    expect(normalizeDynamics('text')).toBeNull();
  });

  it('drops bad movable rows and normalizes the rotation', () => {
    const rows = normalizeMovables([
      ['100:0:200', 1, 2, 3, 0, 0, 0, 2, 3],
      ['bad id', 1, 2, 3, 0, 0, 0, 1, 0],
      ['1:2:3', 1, 2, NaN, 0, 0, 0, 1, 0],
      ['1:2:3', 1, 2, 3, 0, 0, 0, 0, 0],
      ['1:2:3', 1, 2],
    ]);
    expect(rows).toEqual([['100:0:200', 1, 2, 3, 0, 0, 0, 1, 3]]);
  });

  it('clamps loadouts, doors and dummies', () => {
    expect(normalizeLoadout({ selected: 9, ammo: [5, -2, 'x'] })).toEqual({ selected: 2, ammo: [5, 0, 0] });
    expect(normalizeLoadout({ selected: 0 })).toBeNull();
    expect(normalizeHangarDoors({ t: 4, state: 'open', to: 1, from: 0.5, age: -1 }))
      .toEqual({ t: 1, state: 'open', from: 0.5, to: 1, age: 0 });
    expect(normalizeHangarDoors({ t: 'x' })).toBeNull();
    expect(normalizeDummies([[1, 0.5, 0, 0, 1], [1, 2]])).toBeNull();
    expect(normalizeDummies([[1, 0.5, 0, 0, 1]])).toEqual([[1, 0.5, 0, 0, 1]]);
  });
});

describe('dynamics in the save file', () => {
  const dynamics = {
    hangarDoors: {
      hangar: { t: 1, state: 'open', from: null, to: null, age: 0 },
      'hangar-02': { t: 0.5, state: 'closed', from: 1, to: 0, age: 3 },
      'hangar-03': { t: 0, state: 'closed', from: null, to: null, age: 0 },
    },
    dummies: [[1, 1.57, 0, 0, 1], [0, 0, 0, 1, 0]],
    range: { shots: 12, hits: 3, elapsed: 41.5, running: true, delay: 0 },
    movables: [['10:20:30', 0.1, 0.2, 0.3, 0, 0, 0, 1, 2]],
    loadouts: { truck: { selected: 1, ammo: [100, 20] }, player: null },
    truck: {
      lin: [1, 0, 2],
      ang: [0, 0.5, 0],
      cruise: 8,
      gun: { yaw: 0.4, pitch: 0.1 },
      light: { on: true, spin: true, spinSign: 1, yaw: 1, pitch: 0.2 },
      cabin: { viewId: 1, zoom: 0.3, preference: true },
    },
    player: { running: true },
  };

  it('round trips through JSON', () => {
    const source = new WorldState({});
    source.captureDynamics(dynamics);
    const json = JSON.parse(JSON.stringify(source.toJSON()));
    expect(validateSaveData(json)).toBe(true);
    const target = new WorldState({});
    expect(target.applyJSON(json)).toBe(true);
    expect(target.dynamics).toEqual(dynamics);
  });

  it('loads an older save without dynamics', () => {
    const json = JSON.parse(JSON.stringify(new WorldState({}).toJSON()));
    delete json.dynamics;
    const target = new WorldState({});
    expect(target.applyJSON(json)).toBe(true);
    expect(target.dynamics).toBeNull();
  });

  it('assigns the old single-hangar state only to the original hangar', () => {
    const json = new WorldState({}).toJSON();
    json.dynamics = { ...dynamics, hangarDoors: dynamics.hangarDoors.hangar };
    const target = new WorldState({});
    expect(target.applyJSON(json)).toBe(true);
    expect(target.dynamics.hangarDoors).toEqual({ hangar: dynamics.hangarDoors.hangar });
  });
});

describe('weapon ammo in the save', () => {
  it('restores ammo and the selected weapon', () => {
    const combatant = new Combatant('Test');
    const a = combatant.addWeapon(new Weapon({ id: 'a', name: 'A', bulletType: 'test', startingAmmo: 10 }));
    const b = combatant.addWeapon(new Weapon({ id: 'b', name: 'B', bulletType: 'test', startingAmmo: 5 }));
    a.currentAmmo = 4;
    b.currentAmmo = 1;
    combatant.selectWeapon(b);
    const saved = combatant.snapshot();
    expect(saved).toEqual({ selected: 1, ammo: [4, 1] });

    combatant.resetLoadout();
    expect(combatant.restore(saved)).toBe(true);
    expect(a.currentAmmo).toBe(4);
    expect(b.currentAmmo).toBe(1);
    expect(combatant.selectedWeapon).toBe(b);
  });

  it('never gives more than the maximum ammo', () => {
    const combatant = new Combatant('Test');
    const a = combatant.addWeapon(new Weapon({ id: 'a', name: 'A', bulletType: 'test', startingAmmo: 10 }));
    combatant.restore({ selected: 0, ammo: [999] });
    expect(a.currentAmmo).toBe(10);
  });
});

describe('moved world objects in the save', () => {
  /** @type {ReturnType<typeof fakePhysics>} */
  let physics;

  beforeEach(() => {
    physics = fakePhysics();
    resetMovables(physics.world);
  });

  it('keeps an object that was not touched out of the save', () => {
    createMovableBody(physics, { x: 1, y: 0, z: 1 }, IDENTITY, SIZE);
    expect(snapshotMovables(physics.world)).toEqual([]);
  });

  it('saves the pose and puts the object back after a restore', () => {
    const body = createMovableBody(physics, { x: 5, y: 0, z: 7 }, IDENTITY, SIZE);
    unlockMovable(body);
    body.setTranslation({ x: 6.25, y: 0.1, z: 8 });
    const rows = snapshotMovables(physics.world);
    expect(rows).toHaveLength(1);
    expect(rows[0].slice(0, 4)).toEqual(['500:0:700', 6.25, 0.1, 8]);

    // A new game puts the object back at the spawn pose.
    resetMovables(physics.world);
    expect(body.position).toEqual({ x: 5, y: 0, z: 7 });
    expect(body.translationLocked).toBe(true);

    expect(restoreMovables(physics.world, rows)).toBe(1);
    expect(body.position).toEqual({ x: 6.25, y: 0.1, z: 8 });
    expect(body.translationLocked).toBe(false);
  });

  it('gives the saved pose to the body of a chunk that loads later', () => {
    const first = createMovableBody(physics, { x: 20, y: 0, z: 20 }, IDENTITY, SIZE);
    unlockMovable(first);
    first.setTranslation({ x: 22, y: 0, z: 21 });

    // The chunk unloads.
    stashMovable(first);
    forgetMovable(first.handle);
    physics.world.removeRigidBody(first);
    expect(snapshotMovables(physics.world)).toHaveLength(1);

    // The chunk loads again with a fresh body at the spawn pose.
    const second = createMovableBody(physics, { x: 20, y: 0, z: 20 }, IDENTITY, SIZE);
    expect(second.position).toEqual({ x: 22, y: 0, z: 21 });
    expect(second.translationLocked).toBe(false);
  });

  it('keeps the fallen state of an object', () => {
    const body = createMovableBody(physics, { x: 30, y: 0, z: 30 }, IDENTITY, SIZE);
    const rows = [['3000:0:3000', 31, 0.2, 30, 0.7071, 0, 0, 0.7071, 3]];
    restoreMovables(physics.world, rows);
    expect(body.groups).not.toBeNull();
    const again = snapshotMovables(physics.world);
    expect(again[0][8]).toBe(3);
  });
});
