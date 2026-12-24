import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FlyerPathFollower, computeFreeFlightCeiling, createFortSableFlightGrid } from '../../ai/flyerNavigation.js';
import { terrainHeight } from '../../environment/terrainHeight.js';
import { BUILDING_GROUPS, GROUND_GROUPS, Membership } from '../CollisionProtocol.js';
import {
  BASE_OFFSET, COMPOUND, HANGAR_BAYS, HANGAR_FRONT, LAYOUT_SCALE, PARADE_AT, PLACEMENTS,
} from '../fortSableLayout.js';
import {
  DRONE_ALTITUDE,
  DRONE_HIT_RADIUS,
  DRONE_MAX_SPEED,
  DRONE_PATROL_SPEED,
  PATROL_DURATION,
  SPIN_UP_TIME,
  START_DWELL,
  TAKEOFF_SPEED,
  dronesOverlap,
  fortSableDroneContacts,
  hasLineOfSight,
  hasTruckLineOfSight,
  isBuildingCollider,
  landingPad,
  PARADE_SQUARE_LAPS,
  paradeSquareCorners,
  patrolMetresPerProgress,
  patrolPose,
  passOffset,
  probeBuildingDirection,
  resetFortSableDrones,
  updateFortSableDrones,
} from '../fortSableDrones.js';

/** The same flight grid and limits as the live drone. */
function openNav() {
  const grid = createFortSableFlightGrid(COMPOUND, PLACEMENTS, {
    margin: 40,
    cellSize: 4,
    inflate: DRONE_HIT_RADIUS + 0.4,
    hangarBays: HANGAR_BAYS,
  });
  return new FlyerPathFollower(grid, {
    arriveDist: 2.4,
    freeFlightCeiling: computeFreeFlightCeiling(PLACEMENTS, COMPOUND.elevation),
    cruiseY: (x, z) => terrainHeight(x, z) + DRONE_ALTITUDE,
  });
}

function advanceDrones(group, seconds, context = { obstacles: [] }, step = 1 / 60) {
  const steps = Math.max(1, Math.ceil(seconds / step));
  for (let i = 0; i < steps; i += 1) updateFortSableDrones(group, step, context);
}

function makeDroneState(root, eye, overrides = {}) {
  return {
    root,
    eye,
    prop1: null,
    prop2: null,
    phase: 0,
    padIndex: 0,
    progress: 0.1,
    mode: 'patrol',
    started: true,
    speed: DRONE_PATROL_SPEED,
    maxSpeed: DRONE_MAX_SPEED,
    takeoffSpeed: TAKEOFF_SPEED,
    passDistance: 0,
    patrolTimer: 0,
    groundTimer: 0,
    spinTimer: 0,
    flightCount: 1,
    cooldown: 10,
    losTimer: 10,
    resume: null,
    land: null,
    nav: openNav(),
    navArrived: false,
    patrolGoal: null,
    passPhase: null,
    ...overrides,
  };
}

describe('patrolPose', () => {
  it('flies a square around the parade ground', () => {
    const corners = paradeSquareCorners();
    const paradeHalfW = (PARADE_AT.width * LAYOUT_SCALE) * 0.5;
    const paradeHalfD = (PARADE_AT.depth * LAYOUT_SCALE) * 0.5;
    const paradeZ = PARADE_AT.z * LAYOUT_SCALE + BASE_OFFSET.z;
    expect(corners).toHaveLength(4);
    for (const corner of corners) {
      expect(Math.abs(corner.x)).toBeGreaterThan(paradeHalfW);
      expect(corner.z < paradeZ - paradeHalfD || corner.z > paradeZ + paradeHalfD).toBe(true);
    }

    for (const phase of [0, 0.25]) {
      const a = patrolPose(0, phase);
      const b = patrolPose(1, phase);
      expect(a.x).toBeCloseTo(b.x, 5);
      expect(a.z).toBeCloseTo(b.z, 5);
    }

    const south = patrolPose(0.1, 0);
    expect(south.z).toBeCloseTo(corners[0].z, 5);
    const east = patrolPose(0.4, 0);
    expect(east.x).toBeCloseTo(corners[1].x, 5);
    expect(COMPOUND.maxX).toBeGreaterThan(corners[1].x);
  });

  it('keeps altitude at 10 m above the ground', () => {
    const heights = Array.from({ length: 20 }, (_, i) => {
      const pose = patrolPose(i / 20, 0);
      return pose.y - terrainHeight(pose.x, pose.z);
    });
    expect(DRONE_ALTITUDE).toBe(10);
    expect(Math.min(...heights)).toBeCloseTo(DRONE_ALTITUDE, 5);
    expect(Math.max(...heights)).toBeCloseTo(DRONE_ALTITUDE, 5);
  });
});

describe('landingPad', () => {
  it('parks on the parade apron facing hangar 1', () => {
    const pad = landingPad(0);
    expect(pad.x).toBeLessThan(PARADE_AT.x * LAYOUT_SCALE + BASE_OFFSET.x);
    expect(pad.x).toBeGreaterThan(HANGAR_FRONT.x);
    expect(Math.abs(pad.z - HANGAR_FRONT.z)).toBeLessThan(1);
  });
});

describe('drone speeds', () => {
  it('exposes a 12 m/s max, 4 m/s cruise, and 2 m/s takeoff speed', () => {
    expect(DRONE_MAX_SPEED).toBe(12);
    expect(DRONE_PATROL_SPEED).toBe(4);
    expect(TAKEOFF_SPEED).toBe(2);
    expect(PATROL_DURATION).toBe(120);
    expect(START_DWELL).toBe(2);
    expect(SPIN_UP_TIME).toBe(2);
    expect(DRONE_PATROL_SPEED).toBeLessThanOrEqual(DRONE_MAX_SPEED);
  });

  it('advances about 4 metres per second along the base circuit', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    root.add(eye);
    group.add(root);
    const start = patrolPose(0.1, 0);
    root.position.set(start.x, start.y, start.z);
    group.userData.drones = [makeDroneState(root, eye)];

    updateFortSableDrones(group, 1, { obstacles: [] });
    const moved = Math.hypot(
      root.position.x - start.x,
      root.position.z - start.z,
    );
    expect(moved).toBeGreaterThan(3.2);
    expect(moved).toBeLessThan(4.8);
    expect(group.userData.drones[0].maxSpeed).toBe(12);
    expect(group.userData.drones[0].speed).toBe(4);
    expect(patrolMetresPerProgress(0.1)).toBeGreaterThan(10);
  });

  it('takes off from the hangar pad, flies the parade square once, then lands and stays shut down', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    root.add(eye);
    group.add(root);
    const pad = landingPad(0);
    root.position.set(pad.x, pad.groundY, pad.z);
    group.userData.drones = [
      makeDroneState(root, eye, {
        mode: 'grounded',
        started: false,
        flightCount: 0,
        groundTimer: 0,
        land: pad,
        squareStep: 0,
        squareLaps: 0,
        cooldown: 10,
        losTimer: 10,
      }),
    ];

    const corners = paradeSquareCorners();
    const seen = new Set();
    let maxLaps = 0;
    let landed = false;
    for (let i = 0; i < 2400; i += 1) {
      updateFortSableDrones(group, 0.25, { obstacles: [] });
      const drone = group.userData.drones[0];
      maxLaps = Math.max(maxLaps, drone.squareLaps ?? 0);
      for (let c = 0; c < corners.length; c += 1) {
        // The drone turns within 2.4 m of the middle of the nearest free 4 m cell.
        if (Math.hypot(root.position.x - corners[c].x, root.position.z - corners[c].z) < 5.3) {
          seen.add(c);
        }
      }
      if (drone.mode === 'grounded' && drone.flightCount > 0) {
        landed = true;
        break;
      }
    }

    const drone = group.userData.drones[0];
    expect(landed).toBe(true);
    expect(seen.size).toBe(4);
    expect(maxLaps).toBe(PARADE_SQUARE_LAPS);
    expect(drone.mode).toBe('grounded');
    expect(drone.started).toBe(false);
    expect(root.position.x).toBeCloseTo(pad.x, 5);
    expect(root.position.z).toBeCloseTo(pad.z, 5);
    expect(root.position.y).toBeCloseTo(pad.groundY, 2);

    for (let i = 0; i < 200; i += 1) {
      updateFortSableDrones(group, 0.25, { obstacles: [] });
    }
    expect(drone.mode).toBe('grounded');
    expect(drone.started).toBe(false);
    expect(drone.flightCount).toBe(1);
    expect(root.position.x).toBeCloseTo(pad.x, 5);
    expect(root.position.z).toBeCloseTo(pad.z, 5);
    expect(root.position.y).toBeCloseTo(pad.groundY, 2);
  });
});

describe('passOffset', () => {
  it('moves along the flyby and peaks overhead in the middle', () => {
    expect(passOffset(0)).toEqual({ along: 0, overhead: 0 });
    expect(passOffset(1).along).toBeCloseTo(1, 5);
    expect(passOffset(1).overhead).toBeCloseTo(0, 5);
    expect(passOffset(0.5).overhead).toBeCloseTo(1, 5);
    expect(passOffset(0.25).along).toBeGreaterThan(0);
    expect(passOffset(0.25).along).toBeLessThan(passOffset(0.75).along);
  });
});

describe('land and takeoff cycle', () => {
  it('lands on the hangar-1 pad and stays shut down', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    root.add(eye);
    group.add(root);
    const pose = patrolPose(0.1, 0);
    root.position.set(pose.x, pose.y, pose.z);
    const pad = landingPad(0);
    const corners = paradeSquareCorners();
    root.position.set(corners[0].x, pose.y, corners[0].z);
    group.userData.drones = [
      makeDroneState(root, eye, {
        squareStep: 4,
        squareLaps: PARADE_SQUARE_LAPS - 1,
        cooldown: 10,
        losTimer: 10,
        flightCount: 1,
      }),
    ];

    updateFortSableDrones(group, 0.05, { obstacles: [] });
    expect(group.userData.drones[0].mode).toBe('landApproach');

    for (let i = 0; i < 1800; i += 1) {
      updateFortSableDrones(group, 1 / 60, { obstacles: [] });
      if (group.userData.drones[0].mode === 'landing') break;
    }
    expect(group.userData.drones[0].mode).toBe('landing');
    expect(root.position.x).toBeCloseTo(pad.x, 0);
    expect(root.position.z).toBeCloseTo(pad.z, 0);

    const heightBefore = root.position.y;
    advanceDrones(group, 1);
    expect(heightBefore - root.position.y).toBeCloseTo(TAKEOFF_SPEED, 1);

    for (let i = 0; i < 720; i += 1) {
      updateFortSableDrones(group, 1 / 60, { obstacles: [] });
      if (group.userData.drones[0].mode === 'grounded') break;
    }
    expect(group.userData.drones[0].mode).toBe('grounded');
    expect(group.userData.drones[0].started).toBe(false);
    expect(root.position.y).toBeCloseTo(pad.groundY, 2);
    expect(root.position.x).toBeCloseTo(pad.x, 5);
    expect(root.position.z).toBeCloseTo(pad.z, 5);

    updateFortSableDrones(group, 30, { obstacles: [] });
    expect(group.userData.drones[0].mode).toBe('grounded');
    expect(group.userData.drones[0].started).toBe(false);
    expect(root.position.y).toBeCloseTo(pad.groundY, 2);
  });

  it('covers a long takeoff frame in short climb slices', () => {
    const makeClimb = () => {
      const group = new THREE.Group();
      const root = new THREE.Object3D();
      const eye = new THREE.Object3D();
      root.add(eye);
      group.add(root);
      const pad = landingPad(0);
      root.position.set(pad.x, pad.groundY + 3, pad.z);
      group.userData.drones = [
        makeDroneState(root, eye, {
          mode: 'takeoff',
          started: true,
          flightCount: 0,
          land: pad,
          climbSpeed: TAKEOFF_SPEED,
          cooldown: 10,
          losTimer: 10,
        }),
      ];
      return { group, root };
    };

    const hitched = makeClimb();
    const before = hitched.root.position.y;
    updateFortSableDrones(hitched.group, 0.1, { obstacles: [] });
    const climbed = hitched.root.position.y - before;
    expect(climbed).toBeCloseTo(TAKEOFF_SPEED * 0.1, 5);

    const stepped = makeClimb();
    advanceDrones(stepped.group, 0.1);
    expect(stepped.root.position.y - before).toBeCloseTo(climbed, 5);
  });

  it('resets mid-flight drones back to the hangar-1 pad for a new campaign', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    root.add(eye);
    group.add(root);
    const pose = patrolPose(0.4, 0);
    root.position.set(pose.x, pose.y, pose.z);
    const pad = landingPad(0);
    group.userData.drones = [
      makeDroneState(root, eye, {
        mode: 'patrol',
        started: true,
        flightCount: 3,
        patrolTimer: 40,
        groundTimer: 5,
        progress: 0.4,
        land: null,
      }),
    ];
    resetFortSableDrones(group);
    const drone = group.userData.drones[0];
    expect(drone.mode).toBe('grounded');
    expect(drone.started).toBe(false);
    expect(drone.flightCount).toBe(0);
    expect(drone.patrolTimer).toBe(0);
    expect(drone.groundTimer).toBe(0);
    expect(root.position.x).toBeCloseTo(pad.x, 5);
    expect(root.position.y).toBeCloseTo(pad.groundY, 5);
    expect(root.position.z).toBeCloseTo(pad.z, 5);
  });

  it('spins up after a short first hold when cold-started on the pad', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    root.add(eye);
    group.add(root);
    const pad = landingPad(0);
    root.position.set(pad.x, pad.groundY, pad.z);
    group.userData.drones = [
      makeDroneState(root, eye, {
        mode: 'grounded',
        started: false,
        flightCount: 0,
        groundTimer: 0,
        land: pad,
        cooldown: 10,
        losTimer: 10,
      }),
    ];
    updateFortSableDrones(group, START_DWELL, { obstacles: [] });
    expect(group.userData.drones[0].mode).toBe('spinUp');
    expect(group.userData.drones[0].started).toBe(true);

    updateFortSableDrones(group, SPIN_UP_TIME, { obstacles: [] });
    expect(group.userData.drones[0].mode).toBe('takeoff');
    expect(root.position.y).toBeCloseTo(pad.groundY, 5);

    const takeoffStart = root.position.y;
    const takeoffX = root.position.x;
    const takeoffZ = root.position.z;
    advanceDrones(group, 1);
    const firstClimb = root.position.y - takeoffStart;
    expect(firstClimb).toBeGreaterThan(0.2);
    expect(firstClimb).toBeLessThan(TAKEOFF_SPEED);
    expect(root.position.x).toBeCloseTo(takeoffX, 5);
    expect(root.position.z).toBeCloseTo(takeoffZ, 5);

    for (let i = 0; i < 720; i += 1) {
      updateFortSableDrones(group, 1 / 60, { obstacles: [] });
      if (group.userData.drones[0].mode === 'patrol') break;
    }
    expect(group.userData.drones[0].mode).toBe('patrol');
    expect(group.userData.drones[0].patrolTimer).toBe(0);
    expect(group.userData.drones[0].started).toBe(true);
  });
});

describe('hasLineOfSight', () => {
  it('reports a clear path when nothing blocks the eye ray to the focus', () => {
    const eye = new THREE.Object3D();
    eye.position.set(0, 30, 0);
    eye.updateMatrixWorld(true);

    const truck = new THREE.Group();
    truck.name = 'hellhound';
    truck.position.set(40, 0, 0);
    truck.add(new THREE.Mesh(new THREE.BoxGeometry(4, 2, 6), new THREE.MeshBasicMaterial()));
    truck.updateMatrixWorld(true);

    expect(hasTruckLineOfSight(eye, truck, [truck])).toBe(true);
    expect(hasLineOfSight(eye, { x: 40, y: 0, z: 0, object: truck }, [truck])).toBe(true);
  });

  it('reports blocked when another mesh sits between the eye and the focus', () => {
    const eye = new THREE.Object3D();
    eye.position.set(0, 10, 0);
    eye.updateMatrixWorld(true);

    const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 20, 20), new THREE.MeshBasicMaterial());
    wall.position.set(20, 10, 0);
    wall.updateMatrixWorld(true);

    expect(hasLineOfSight(eye, { x: 40, y: 0, z: 0 }, [wall])).toBe(false);
  });
});

describe('fortSableDroneContacts', () => {
  it('returns red-spot positions for each drone', () => {
    const group = new THREE.Group();
    const a = new THREE.Object3D();
    a.name = 'drone-a';
    a.position.set(12, 14, -3);
    const b = new THREE.Object3D();
    b.name = 'drone-b';
    b.position.set(-8, 11, 20);
    group.userData.drones = [{ root: a }, { root: b }];
    expect(fortSableDroneContacts(group)).toEqual([
      { id: 'drone-a', x: 12, y: 14, z: -3, kind: 'enemy' },
      { id: 'drone-b', x: -8, y: 11, z: 20, kind: 'enemy' },
    ]);
  });
});

describe('prop spin', () => {
  it('rotates PROP_1 and PROP_2 when started is true', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    const prop1 = new THREE.Object3D();
    const prop2 = new THREE.Object3D();
    prop1.name = 'PROP_1';
    prop2.name = 'PROP_2';
    root.add(eye, prop1, prop2);
    group.add(root);
    const q1 = prop1.quaternion.clone();
    const q2 = prop2.quaternion.clone();
    group.userData.drones = [
      makeDroneState(root, eye, { prop1, prop2, started: true, cooldown: 10, losTimer: 10 }),
    ];
    updateFortSableDrones(group, 0.1, { obstacles: [] });
    expect(prop1.quaternion.equals(q1)).toBe(false);
    expect(prop2.quaternion.equals(q2)).toBe(false);
    expect(prop1.quaternion.z).not.toBe(prop2.quaternion.z);
  });

  it('leaves props still when started is false', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    const prop1 = new THREE.Object3D();
    prop1.name = 'PROP_1';
    root.add(eye, prop1);
    group.add(root);
    const q1 = prop1.quaternion.clone();
    group.userData.drones = [
      makeDroneState(root, eye, { prop1, prop2: null, started: false, cooldown: 10, losTimer: 10 }),
    ];
    updateFortSableDrones(group, 0.1, { obstacles: [] });
    expect(prop1.quaternion.equals(q1)).toBe(true);
  });
});

describe('building collision', () => {
  it('recognises BUILDING membership the same way the player protocol does', () => {
    expect(isBuildingCollider({ collisionGroups: () => BUILDING_GROUPS })).toBe(true);
    expect(isBuildingCollider({ collisionGroups: () => GROUND_GROUPS })).toBe(false);
    expect(((BUILDING_GROUPS >>> 16) & Membership.BUILDING) !== 0).toBe(true);
  });

  it('calls castShape with maxToi and a building predicate (not a missing-arg shift)', () => {
    let args = null;
    const building = { collisionGroups: () => BUILDING_GROUPS };
    const ground = { collisionGroups: () => GROUND_GROUPS };
    const physics = {
      RAPIER: {
        Ball: class {
          constructor() {}
        },
        QueryFilterFlags: { EXCLUDE_SENSORS: 1 },
      },
      world: {
        castShape: (...rest) => {
          args = rest;
          return { time_of_impact: 0.4, collider: building };
        },
      },
    };

    const hit = probeBuildingDirection({ x: 0, y: 5, z: 0 }, 1, 0, 0, 2, physics);
    expect(hit?.toi).toBe(0.4);
    expect(args).not.toBeNull();
    // targetDistance, maxToi, stopAtPenetration — maxToi must be the travel distance.
    expect(args[4]).toBe(0);
    expect(args[5]).toBeCloseTo(2.02, 5);
    expect(args[6]).toBe(true);
    expect(typeof args[11]).toBe('function');
    expect(args[11](building)).toBe(true);
    expect(args[11](ground)).toBe(false);

    // Ground-shaped hits must not count even if the world returns them.
    physics.world.castShape = () => ({ time_of_impact: 0.1, collider: ground });
    expect(probeBuildingDirection({ x: 0, y: 5, z: 0 }, 1, 0, 0, 2, physics)).toBeNull();
  });

  it('knocks a drone to the ground and stops it when a building is hit', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    root.add(eye);
    group.add(root);
    const start = patrolPose(0.1, 0);
    root.position.set(start.x, start.y, start.z);
    group.userData.drones = [
      makeDroneState(root, eye, {
        progress: 0.1,
        cooldown: 10,
        losTimer: 10,
      }),
    ];

    const physics = {
      RAPIER: {
        Ball: class {
          constructor() {}
        },
        QueryFilterFlags: { EXCLUDE_SENSORS: 1 },
      },
      world: {
        castShape: () => ({
          time_of_impact: 0.2,
          collider: { collisionGroups: () => BUILDING_GROUPS },
        }),
      },
    };

    updateFortSableDrones(group, 0.05, { physics, obstacles: [] });
    expect(group.userData.drones[0].mode).toBe('crashed');
    expect(group.userData.drones[0].speed).toBe(0);

    const yBefore = root.position.y;
    updateFortSableDrones(group, 1, { physics, obstacles: [] });
    expect(root.position.y).toBeLessThan(yBefore);

    for (let i = 0; i < 30; i += 1) {
      updateFortSableDrones(group, 0.5, { physics, obstacles: [] });
    }
    expect(group.userData.drones[0].mode).toBe('crashed');
    expect(root.position.y).toBeCloseTo(terrainHeight(root.position.x, root.position.z), 2);
  });

  it('knocks both drones out when they hit each other', () => {
    const group = new THREE.Group();
    const rootA = new THREE.Object3D();
    const rootB = new THREE.Object3D();
    const eyeA = new THREE.Object3D();
    const eyeB = new THREE.Object3D();
    rootA.add(eyeA);
    rootB.add(eyeB);
    group.add(rootA, rootB);

    const mid = patrolPose(0, 0);
    rootA.position.set(mid.x, mid.y, mid.z);
    rootB.position.set(mid.x + DRONE_HIT_RADIUS, mid.y, mid.z);
    expect(dronesOverlap({ root: rootA }, { root: rootB })).toBe(true);

    group.userData.drones = [
      makeDroneState(rootA, eyeA, { padIndex: 0, progress: 0, cooldown: 10, losTimer: 10 }),
      makeDroneState(rootB, eyeB, { padIndex: 1, progress: 0.25, cooldown: 10, losTimer: 10 }),
    ];

    updateFortSableDrones(group, 0.05, { obstacles: [] });
    expect(group.userData.drones[0].mode).toBe('crashed');
    expect(group.userData.drones[1].mode).toBe('crashed');
    expect(group.userData.drones[0].speed).toBe(0);
    expect(group.userData.drones[1].speed).toBe(0);
  });
});

describe('updateFortSableDrones', () => {
  it('holds the parade square while the player is nearby', () => {
    const group = new THREE.Group();
    const root = new THREE.Object3D();
    const eye = new THREE.Object3D();
    eye.name = 'EYE';
    eye.position.set(0, 0.5, 0.4);
    root.add(eye);
    group.add(root);

    const pose = patrolPose(0.1, 0);
    root.position.set(pose.x, pose.y, pose.z);
    root.updateMatrixWorld(true);

    group.userData.drones = [
      makeDroneState(root, eye, {
        cooldown: 0,
        losTimer: 0,
        squareStep: 1,
        squareLaps: 0,
      }),
    ];

    const focus = { x: pose.x + 30, y: 0, z: pose.z };
    updateFortSableDrones(group, 0.05, { focus, playerActive: true, obstacles: [] });
    expect(group.userData.drones[0].mode).toBe('patrol');
    expect(group.userData.drones[0].squareStep).toBe(1);
  });
});
