import * as THREE from 'three';
import { vi } from 'vitest';
import { fakeElement } from './fakeDom.js';

/**
 * Fake collaborators of Game for tests. Every method call is added to `calls` as
 * "owner.method", so a test can check the order of the calls.
 */

/** @type {string[]} */
export const calls = [];

export function resetCalls() {
  calls.length = 0;
}

/**
 * A spy that records its label in `calls`.
 * @param {string} label
 * @param {(...args: any[]) => any} [impl]
 */
export function track(label, impl) {
  return vi.fn((...args) => {
    calls.push(label);
    return impl ? impl(...args) : undefined;
  });
}

/**
 * An object where every method that is not defined is a recorded spy.
 * Data fields must be listed in `data`, because an unknown name returns a spy.
 * @param {string} label
 * @param {Record<string, any>} [data]
 * @param {Record<string, (...args: any[]) => any>} [methods]
 */
export function fakeObject(label, data = {}, methods = {}) {
  const target = { ...data };
  return new Proxy(target, {
    get(object, name) {
      if (name in object) return object[name];
      if (typeof name === 'symbol' || name === 'then' || name === 'toJSON') return undefined;
      object[name] = track(`${label}.${name}`, methods[name]);
      return object[name];
    },
    set(object, name, value) {
      object[name] = value;
      return true;
    },
  });
}

/** A spy-based class: the constructor returns the fake object. */
export function fakeClass(make) {
  return class {
    constructor(...args) {
      return make(...args);
    }
  };
}

export class FakeRenderer {
  constructor(container, options) {
    this.options = options;
    this.renderScale = 1;
    this.renderer = {
      domElement: fakeElement(),
      compileAsync: vi.fn(async () => {}),
    };
    this.render = track('renderer.render');
    this.setView = track('renderer.setView');
    this.setDisplayMode = track('renderer.setDisplayMode');
    this.setRenderScale = track('renderer.setRenderScale');
    this.setShadowsEnabled = track('renderer.setShadowsEnabled');
    this.dispose = track('renderer.dispose', () => {
      this.renderer = null;
    });
  }
}

export function makeTime() {
  return {
    paused: false,
    seconds: 0,
    calendarDay: 0,
    advance: track('time.advance'),
    addHours: track('time.addHours'),
    resetCampaign: track('time.resetCampaign'),
    format: () => '12:00',
    formatDate: () => 'Day 1',
  };
}

export function makeWorld() {
  return {
    time: makeTime(),
    blockout: null,
    sky: null,
    weather: null,
    districtName: 'Fort Sable',
    loadProps: track('world.loadProps', async () => {}),
    refresh: track('world.refresh'),
    update: track('world.update'),
    setDetailTier: track('world.setDetailTier'),
  };
}

export class FakeWorld {
  constructor() {
    return makeWorld();
  }
}

export function makeCombatant(label) {
  const weapon = {
    reload: track(`${label}.weapon.reload`),
    canFire: vi.fn(() => true),
    tryConsume: track(`${label}.weapon.tryConsume`),
    emptyAmmoSound: 'click',
  };
  return {
    selectedWeapon: weapon,
    weapon,
    snapshot: track(`${label}.snapshot`, () => ({ owner: label })),
    restore: track(`${label}.restore`),
    resetLoadout: track(`${label}.resetLoadout`),
    cycleWeapon: track(`${label}.cycleWeapon`),
  };
}

export class FakeTruck {
  constructor() {
    this.object = new THREE.Object3D();
    this.tracers = new THREE.Object3D();
    this.model = new THREE.Object3D();
    this.model.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 6), new THREE.MeshBasicMaterial()));
    this.object.add(this.model);
    this.cargo = { maxCapacityKg: 1000 };
    this.inventory = null;
    this.name = 'Hellhound';
    this.label = 'Hellhound';
    this.isAcquired = true;
    this.engineOn = false;
    this.gear = 'P';
    this.headlightsOn = false;
    this.rpm = 0;
    this.odometerMiles = 0;
    this._wasLowFuel = false;
    this.cones = [];
    this.spots = [];
    this.searchlight = null;
    this.cabinView = null;
    this.gun = { stopSound: track('truck.gun.stopSound'), playEmptyClick: track('truck.gun.playEmptyClick'), aimPoint: () => null };
    this.engineAudio = { resume: track('truck.engineAudio.resume'), silence: track('truck.engineAudio.silence') };
    this.combatant = makeCombatant('truck.combatant');
    this.fuel = {
      amount: 100,
      odometerMetres: 0,
      isEmpty: false,
      isLow: false,
      setAmount: track('truck.fuel.setAmount', (value) => {
        this.fuel.amount = value;
        this.fuel.isEmpty = value <= 0;
      }),
      fill: track('truck.fuel.fill', () => {
        this.fuel.amount = 100;
        this.fuel.isEmpty = false;
      }),
    };
    this.physics = {
      currPos: { x: 10, y: 1, z: 20 },
      currQuat: { x: 0, y: 0, z: 0, w: 1 },
      speed: 0,
      body: { translation: () => ({ x: 10, y: 1, z: 20 }) },
      place: track('truck.physics.place'),
      placeOnGround: track('truck.physics.placeOnGround'),
      reset: track('truck.physics.reset'),
      halt: track('truck.physics.halt'),
      step: track('truck.physics.step'),
      right: track('truck.physics.right'),
      toggleCruise: track('truck.physics.toggleCruise'),
    };
    this.load = track('truck.load', async () => {});
    this.sync = track('truck.sync');
    this.openDriverDoor = track('truck.openDriverDoor');
    this.board = track('truck.board');
    this.fire = track('truck.fire');
    this.tryLeave = track('truck.tryLeave', () => true);
    this.setGear = track('truck.setGear', (gear) => {
      this.gear = gear;
      this.waitForDriveRelease = gear === 'P' || gear === 'N';
      if (gear === 'N' || gear === 'P') this.physics.cruise = null;
      return true;
    });
    this.setHeadlights = track('truck.setHeadlights', (on) => { this.headlightsOn = !!on; });
    this.setBrakeLights = track('truck.setBrakeLights');
    this.toggleHeadlights = track('truck.toggleHeadlights');
    this.toggleEngine = track('truck.toggleEngine', () => true);
    this.setCockpitPresentation = track('truck.setCockpitPresentation');
    this.syncExteriorInterior = track('truck.syncExteriorInterior');
    this.snapshotDynamics = track('truck.snapshotDynamics', () => ({ moving: false }));
    this.restoreDynamics = track('truck.restoreDynamics');
    this.updateFuelAndRpm = track('truck.updateFuelAndRpm');
    this.updateEngine = track('truck.updateEngine');
    this.updateGun = track('truck.updateGun');
    this.loadSpeedFactor = () => 1;
    this.loadAccelFactor = () => 1;
    this.loadBrakeFactor = () => 1;
    this.loadFuelMultiplier = () => 1;
  }
}

export class FakePlayer {
  constructor() {
    this.name = 'Soldier';
    this.active = false;
    this.body = null;
    this.yaw = 0;
    this.pitch = 0;
    this.running = false;
    this.combatant = makeCombatant('player.combatant');
    this.at = { x: 0, y: 1, z: 0 };
    this.spawnAt = track('player.spawnAt', (pose) => {
      this.active = true;
      this.at = { x: pose.x, y: pose.y ?? 1, z: pose.z };
      this.yaw = pose.yaw ?? 0;
      this.body = { translation: () => this.at };
    });
    this.spawn = track('player.spawn', () => {
      this.spawnAt({ x: 5, z: 5, yaw: 0 });
    });
    this.standDown = track('player.standDown', () => {
      this.active = false;
    });
    this.step = track('player.step');
    this.look = track('player.look');
    this.jump = track('player.jump');
    this.togglePace = track('player.togglePace');
    this.levelLook = track('player.levelLook');
    this.setPadMoveScale = track('player.setPadMoveScale');
    this.eye = track('player.eye', (target) => target.set(this.at.x, this.at.y + 1.6, this.at.z));
  }
}

export class FakeCamera {
  static fitCabinViewport(width, height) {
    return { width, height, offsetX: 0, offsetY: 0, containerWidth: width, containerHeight: height };
  }

  constructor() {
    this.camera = new THREE.PerspectiveCamera(60, 1.7777777777777777, 0.1, 1000);
    this.dispose = track('cameraRig.dispose');
    this.look = new THREE.Vector3();
    this.displayMode = 'exterior';
    this.mode = 'third';
    this.review = 'follow';
    this.onFoot = false;
    this.chaseYaw = 0;
    this.pitch = 0.38;
    this.distance = 14;
    this.placed = false;
    this.dragging = false;
    this.smoothLookX = 0;
    this.smoothLookY = 0;
    this.setDisplayMode = track('cameraRig.setDisplayMode', (mode) => {
      this.displayMode = mode;
      this.review = 'follow';
      this.mode = 'third';
    });
    this.resize = track('cameraRig.resize');
    this.follow = track('cameraRig.follow');
    this.frameExitDoor = track('cameraRig.frameExitDoor');
    this.followPlayer = track('cameraRig.followPlayer');
    this.recenter = track('cameraRig.recenter');
    this.addLookStick = track('cameraRig.addLookStick');
    this.aim = track('cameraRig.aim');
    this.cycleReview = track('cameraRig.cycleReview');
    this.resetFov = track('cameraRig.resetFov');
  }
}

export function makeHud() {
  return fakeObject('hud', {
    dashSize: 'full',
    targetActive: false,
    terrainMap: null,
    wantsHudWorldMap: () => false,
  });
}

export function makeControls() {
  return fakeObject('controls', { chromeHidden: false });
}

export function makeMenu(label, options) {
  const menu = fakeObject(label, { visible: false, options }, {});
  menu.show = track(`${label}.show`, () => { menu.visible = true; });
  menu.hide = track(`${label}.hide`, () => { menu.visible = false; });
  return menu;
}

export function makeGameUi(hooks) {
  const ui = fakeObject('gameUi', { hooks, opened: false, screen: 'inventory' }, {});
  ui.isOpen = () => ui.opened;
  ui.isLocalMapOpen = () => false;
  ui.handleKey = () => false;
  ui.open = track('gameUi.open', (screen) => { ui.opened = true; ui.screen = screen; });
  ui.setScreen = track('gameUi.setScreen', (screen) => { ui.screen = screen; });
  ui.close = track('gameUi.close', () => {
    ui.opened = false;
    hooks.onClose?.();
  });
  return ui;
}

export function makeMapRendering() {
  return fakeObject('mapRendering', {
    localOpen: false,
    renderer: {
      setHiddenObjects: track('mapRendering.renderer.setHiddenObjects'),
      invalidate: track('mapRendering.renderer.invalidate'),
      compileAsync: vi.fn(async () => {}),
    },
  });
}

export function makePerfStats() {
  return fakeObject('perfStats', {});
}

export function makeAudioMixer() {
  return fakeObject('audioMixer', { context: null }, { toggleMute: () => ({ muted: true }) });
}
