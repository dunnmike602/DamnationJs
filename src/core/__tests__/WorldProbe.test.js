import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ASSIST_SAMPLES, ENTER_RANGE, PAD_ASSIST_RADIUS, WorldProbe } from '../WorldProbe.js';
import { fakeElement } from './helpers/fakeDom.js';

/**
 * A WorldProbe with a real camera and a real truck mesh, and with fake everything else.
 * The truck is a 2 x 2 x 6 box at the origin. The camera looks at it from +Z.
 */
function makeProbe({ onFoot = true } = {}) {
  const camera = new THREE.PerspectiveCamera(60, 1.7777777777777777, 0.1, 1000);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  const truckObject = new THREE.Object3D();
  const model = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 6), new THREE.MeshBasicMaterial());
  truckObject.add(model);
  truckObject.updateMatrixWorld(true);

  const player = {
    active: onFoot,
    at: { x: 0, y: 0, z: 8 },
    body: null,
  };
  player.body = { translation: () => player.at };

  const canvas = fakeElement();
  const centreCursor = fakeElement({ hidden: true });
  const mouseReticle = fakeElement({ hidden: true });
  const interactHint = fakeElement({ hidden: true });
  const session = { playing: true, leaving: false, blocked: false };
  const calls = [];
  const deps = {
    getCanvas: () => canvas,
    cameraRig: { camera, dragging: false },
    truck: { object: truckObject, model },
    player,
    world: { blockout: null },
    hud: { flash: vi.fn() },
    input: { activeDevice: 'mouse' },
    padAim: { active: false, x: null, y: null },
    centreCursor,
    mouseReticle,
    interactHint,
    isPlaying: () => session.playing,
    isLeaving: () => session.leaving,
    isBlocked: () => session.blocked,
    beginDrive: vi.fn(() => calls.push('beginDrive')),
    prompts: {
      hideEnter: vi.fn(() => calls.push('hideEnter')),
      hideReset: vi.fn(() => calls.push('hideReset')),
      hideStart: vi.fn(() => calls.push('hideStart')),
      showReset: vi.fn(() => calls.push('showReset')),
      showStart: vi.fn(() => calls.push('showStart')),
    },
  };
  return { probe: new WorldProbe(deps), deps, session, canvas, calls };
}

describe('WorldProbe.compute', () => {
  it('finds the truck when the player is close and the ray hits it', () => {
    const { probe } = makeProbe();
    expect(probe.compute(0, 0)).toBe('truck');
  });

  it('finds nothing when the player is further than the enter range', () => {
    const { probe, deps } = makeProbe();
    deps.player.at = { x: 0, y: 0, z: 3 + ENTER_RANGE + 1 };
    expect(probe.compute(0, 0)).toBeNull();
  });

  it('finds nothing when the ray misses the truck', () => {
    const { probe } = makeProbe();
    expect(probe.compute(0.9, 0.9)).toBeNull();
  });

  it('finds nothing in the truck or without a truck model', () => {
    const driving = makeProbe({ onFoot: false });
    expect(driving.probe.compute(0, 0)).toBeNull();
    const none = makeProbe();
    none.deps.truck.model = null;
    expect(none.probe.compute(0, 0)).toBeNull();
  });

  it('finds nothing when a wall is closer than the truck', () => {
    const { probe, deps } = makeProbe();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 0, 6);
    wall.updateMatrixWorld(true);
    deps.world.blockout = wall;
    expect(probe.compute(0, 0)).toBeNull();
  });

  it('ignores a wall that is behind the truck', () => {
    const { probe, deps } = makeProbe();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 0, -6);
    wall.updateMatrixWorld(true);
    deps.world.blockout = wall;
    expect(probe.compute(0, 0)).toBe('truck');
  });

  it('measures the reach of the truck once for each model', () => {
    const { probe, deps } = makeProbe();
    const first = probe.truckProbeReach();
    // Corner of a 2 x 2 x 6 box from its centre.
    expect(first).toBeCloseTo(Math.sqrt(1 + 1 + 9));
    const box = vi.spyOn(probe.enterBox, 'setFromObject');
    expect(probe.truckProbeReach()).toBe(first);
    expect(box).not.toHaveBeenCalled();
    deps.truck.model = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial());
    deps.truck.object.add(deps.truck.model);
    expect(probe.truckProbeReach()).toBeCloseTo(Math.sqrt(12));
  });

  it('ignores light beams and lights for truck clicks', () => {
    const { probe } = makeProbe();
    expect(probe.isTruckClickMesh(null)).toBe(false);
    expect(probe.isTruckClickMesh({ name: 'SPOT_BEAM' })).toBe(false);
    expect(probe.isTruckClickMesh({ name: 'HEAD_BEAM' })).toBe(false);
    expect(probe.isTruckClickMesh({ name: 'x', isLight: true })).toBe(false);
    expect(probe.isTruckClickMesh({ name: 'HULL' })).toBe(true);
  });
});

describe('WorldProbe.probe cache', () => {
  it.each([
    ['not playing', (s) => { s.playing = false; }],
    ['leaving', (s) => { s.leaving = true; }],
    ['blocked', (s) => { s.blocked = true; }],
  ])('returns nothing while %s', (_name, change) => {
    const { probe, session } = makeProbe();
    probe.compute = vi.fn(() => 'truck');
    change(session);
    expect(probe.probe(0, 0)).toBeNull();
    expect(probe.compute).not.toHaveBeenCalled();
  });

  it('reuses the result for the same inputs and computes again when one changes', () => {
    const { probe, deps } = makeProbe();
    probe.compute = vi.fn(() => 'truck');
    probe.probe(0.1, 0.2);
    probe.probe(0.1, 0.2);
    expect(probe.compute).toHaveBeenCalledTimes(1);
    probe.probe(0.3, 0.2);
    expect(probe.compute).toHaveBeenCalledTimes(2);
    deps.cameraRig.camera.position.x += 1;
    probe.probe(0.3, 0.2);
    expect(probe.compute).toHaveBeenCalledTimes(3);
    deps.truck.object.position.z += 1;
    probe.probe(0.3, 0.2);
    expect(probe.compute).toHaveBeenCalledTimes(4);
    deps.player.active = false;
    probe.probe(0.3, 0.2);
    expect(probe.compute).toHaveBeenCalledTimes(5);
    deps.player.at = { x: 1, y: 0, z: 8 };
    probe.probe(0.3, 0.2);
    expect(probe.compute).toHaveBeenCalledTimes(6);
  });

  it('computes again for a fresh probe and after a blocked frame', () => {
    const { probe, session } = makeProbe();
    probe.compute = vi.fn(() => 'start');
    probe.probe(0, 0);
    probe.probe(0, 0, { fresh: true });
    expect(probe.compute).toHaveBeenCalledTimes(2);
    session.blocked = true;
    probe.probe(0, 0);
    session.blocked = false;
    probe.probe(0, 0);
    expect(probe.compute).toHaveBeenCalledTimes(3);
  });

  it('says whether the pointer is over a target and ignores a drag', () => {
    const { probe, deps } = makeProbe();
    probe.compute = vi.fn(() => 'truck');
    expect(probe.isTarget({ clientX: 640, clientY: 360 })).toBe(true);
    deps.cameraRig.dragging = true;
    expect(probe.isTarget({ clientX: 640, clientY: 360 })).toBe(false);
  });
});

describe('WorldProbe.pointerToNdc', () => {
  it('maps the canvas corners and the centre', () => {
    const { probe } = makeProbe();
    expect(probe.pointerToNdc({ clientX: 640, clientY: 360 })).toEqual({ x: 0, y: 0 });
    expect(probe.pointerToNdc({ clientX: 0, clientY: 0 })).toEqual({ x: -1, y: 1 });
    expect(probe.pointerToNdc({ clientX: 1280, clientY: 720 })).toEqual({ x: 1, y: -1 });
  });

  it('returns null for an empty canvas', () => {
    const { probe, canvas } = makeProbe();
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
    expect(probe.pointerToNdc({ clientX: 1, clientY: 1 })).toBeNull();
  });
});

describe('WorldProbe cursor and hint', () => {
  it('shows the hand cursor and the click hint for the mouse', () => {
    const { probe, canvas, deps } = makeProbe();
    probe.setCursor(true, { clientX: 10, clientY: 20 });
    expect(canvas.style.cursor).toBe('var(--cursor-hand)');
    expect(probe.worldCursorHand).toBe(true);
    expect(deps.interactHint.hidden).toBe(false);
    expect(deps.interactHint.textContent).toBe('Interact · Click');
    expect(deps.interactHint.style.left).toBe('10px');
    expect(deps.interactHint.style.top).toBe('20px');
    probe.setCursor(false);
    expect(canvas.style.cursor).toBe('var(--cursor-rad)');
    expect(deps.interactHint.hidden).toBe(true);
    expect(deps.interactHint.getAttribute('aria-hidden')).toBe('true');
  });

  it('does not touch the canvas cursor while the pad aim is active', () => {
    const { probe, canvas, deps } = makeProbe();
    deps.padAim.active = true;
    deps.input.activeDevice = 'gamepad';
    deps.padAim.x = 640;
    deps.padAim.y = 360;
    probe.setCursor(true);
    expect(canvas.style.cursor).toBe('');
    expect(deps.centreCursor.classes.has('is-hand')).toBe(true);
    expect(deps.interactHint.textContent).toBe('Interact · ✕');
    expect(deps.interactHint.style.left).toBe('640px');
    probe.setCursor(false);
    expect(deps.centreCursor.classes.has('is-hand')).toBe(false);
  });

  it('keeps the pad interact hint hidden in the truck', () => {
    const { probe, deps } = makeProbe({ onFoot: false });
    deps.padAim.active = true;
    deps.input.activeDevice = 'gamepad';
    deps.padAim.x = 640;
    deps.padAim.y = 360;
    probe.setCursor(true);
    expect(deps.centreCursor.classes.has('is-hand')).toBe(true);
    expect(deps.interactHint.hidden).toBe(true);
  });

  it('leaves the shared cursor alone when the pad aim is not active', () => {
    const { probe, deps } = makeProbe();
    deps.centreCursor.classList.add('is-hand');
    probe.setCursor(false);
    expect(deps.centreCursor.classes.has('is-hand')).toBe(true);
  });

  it('places the hint at the last mouse position when there is no pointer', () => {
    const { probe, deps } = makeProbe();
    probe.updateHover({ clientX: 33, clientY: 44 });
    probe.syncHint(true);
    expect(deps.interactHint.style.left).toBe('33px');
    expect(deps.interactHint.style.top).toBe('44px');
  });

  it('works without a hint element and without a canvas', () => {
    const { probe, deps } = makeProbe();
    deps.interactHint = null;
    deps.getCanvas = () => null;
    expect(() => {
      probe.setCursor(true);
      probe.setCursor(false);
    }).not.toThrow();
  });
});

describe('WorldProbe hover', () => {
  it('moves the mouse reticle and switches its shape and label together', () => {
    const { probe, deps, canvas } = makeProbe();
    probe.isTarget = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValueOnce(false);
    probe.updateHover({ clientX: 45, clientY: 62, pointerType: 'mouse' });
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(false);
    expect(canvas.classList.contains('has-mouse-reticle')).toBe(true);
    expect(deps.mouseReticle.style.left).toBe('45px');
    expect(deps.mouseReticle.style.top).toBe('62px');
    expect(deps.mouseReticle.classList.contains('is-hand')).toBe(false);

    probe.updateHover({ clientX: 46, clientY: 63, pointerType: 'mouse' });
    probe.flushHover();
    expect(deps.mouseReticle.classList.contains('is-hand')).toBe(true);
    expect(deps.interactHint.textContent).toBe('Interact · Click');
    expect(deps.interactHint.hidden).toBe(false);

    probe.updateHover({ clientX: 80, clientY: 63, pointerType: 'mouse' });
    probe.flushHover();
    expect(deps.mouseReticle.classList.contains('is-hand')).toBe(false);
    expect(deps.interactHint.hidden).toBe(true);
  });

  it('hides the mouse reticle while the game UI or controller owns the cursor', () => {
    const { probe, deps, session, canvas } = makeProbe();
    probe.bind();
    canvas.emit('pointerenter', { clientX: 60, clientY: 80, pointerType: 'mouse' });
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(false);
    session.blocked = true;
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(true);
    session.blocked = false;
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(false);
    deps.input.activeDevice = 'gamepad';
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(true);
    expect(canvas.classList.contains('has-mouse-reticle')).toBe(false);

    deps.input.activeDevice = 'mouse';
    probe.flushHover();
    canvas.emit('pointerleave');
    expect(deps.mouseReticle.hidden).toBe(true);
  });

  it('keeps the mouse reticle while the pointer is over the exterior dashboard', () => {
    const { probe, deps, canvas } = makeProbe();
    const dash = fakeElement({ hidden: false });
    dash.contains = (node) => node === dash || node?.parent === dash;
    deps.hud = {
      dashboard: dash,
      displayMode: 'exterior',
      root: { hidden: false, dataset: { displayMode: 'exterior' } },
    };
    probe.bind();
    canvas.emit('pointerenter', { clientX: 40, clientY: 50, pointerType: 'mouse' });
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(false);

    canvas.emit('pointerleave', { relatedTarget: dash });
    expect(deps.mouseReticle.hidden).toBe(false);
    probe.onSurfacePointer({ target: dash, clientX: 80, clientY: 90, pointerType: 'mouse' });
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(false);
    expect(deps.mouseReticle.style.left).toBe('80px');
    expect(deps.mouseReticle.style.top).toBe('90px');

    probe.onChromeLeave({ target: dash, relatedTarget: null });
    expect(deps.mouseReticle.hidden).toBe(true);
    probe.unbind();
  });

  it('keeps the same mouse reticle over the side panel and minimap controls', () => {
    const { probe, deps, canvas } = makeProbe();
    const panel = fakeElement({ hidden: false });
    const nav = fakeElement({ hidden: false });
    panel.contains = (node) => node === panel;
    nav.contains = (node) => node === nav;
    const previous = globalThis.document;
    globalThis.document = {
      querySelector: (selector) => (selector === '#touch-controls' ? panel : selector === '#nav-hud' ? nav : null),
      documentElement: fakeElement(),
      addEventListener() {},
      removeEventListener() {},
    };
    try {
      probe.bind();
      canvas.emit('pointerenter', { clientX: 20, clientY: 30, pointerType: 'mouse' });
      probe.flushHover();
      canvas.emit('pointerleave', { relatedTarget: panel });
      expect(deps.mouseReticle.hidden).toBe(false);
      probe.onSurfacePointer({ target: nav, clientX: 640, clientY: 40, pointerType: 'mouse' });
      probe.isTarget = vi.fn(() => true);
      probe.flushHover();
      expect(deps.mouseReticle.hidden).toBe(false);
      expect(deps.mouseReticle.style.left).toBe('640px');
      expect(deps.mouseReticle.classList.contains('is-hand')).toBe(false);
      probe.onChromeLeave({ target: nav, relatedTarget: null });
      expect(deps.mouseReticle.hidden).toBe(true);
      probe.unbind();
    } finally {
      if (previous === undefined) delete globalThis.document;
      else globalThis.document = previous;
    }
  });

  it('does not show a mouse reticle for touch input', () => {
    const { probe, deps } = makeProbe();
    probe.updateHover({ clientX: 45, clientY: 62, pointerType: 'touch' });
    probe.flushHover();
    expect(deps.mouseReticle.hidden).toBe(true);
  });

  it('queues the hover and runs the probe once in the frame', () => {
    const { probe } = makeProbe();
    probe.isTarget = vi.fn(() => true);
    probe.updateHover({ clientX: 5, clientY: 6 });
    probe.updateHover({ clientX: 7, clientY: 8 });
    expect(probe.isTarget).not.toHaveBeenCalled();
    probe.flushHover();
    probe.flushHover();
    expect(probe.isTarget).toHaveBeenCalledTimes(1);
    expect(probe.isTarget).toHaveBeenCalledWith({ clientX: 7, clientY: 8 });
    expect(probe.worldCursorHand).toBe(true);
  });

  it('does not queue a hover while the pad aim is active', () => {
    const { probe, deps } = makeProbe();
    deps.padAim.active = true;
    probe.updateHover({ clientX: 5, clientY: 6 });
    expect(probe.hoverPending).toBe(false);
    expect([probe.hoverCursorX, probe.hoverCursorY]).toEqual([5, 6]);
    probe.hoverPending = true;
    probe.isTarget = vi.fn();
    probe.flushHover();
    expect(probe.isTarget).not.toHaveBeenCalled();
  });

  it('listens to the pointer on the canvas and clears the hand when the pointer leaves', () => {
    const { probe, canvas } = makeProbe();
    probe.bind();
    expect(canvas.listeners.pointermove).toHaveLength(1);
    expect(canvas.listeners.pointerleave).toHaveLength(1);
    probe.setCursor(true);
    probe.hoverPending = true;
    canvas.emit('pointerleave');
    expect(probe.hoverPending).toBe(false);
    expect(probe.worldCursorHand).toBe(false);
  });

  it('keeps the pad cursor when the pointer leaves during the pad aim', () => {
    const { probe, canvas, deps } = makeProbe();
    probe.bind();
    deps.padAim.active = true;
    probe.setCursor(true);
    canvas.emit('pointerleave');
    expect(probe.worldCursorHand).toBe(true);
  });

  it('does nothing in bind without a canvas', () => {
    const { probe, deps } = makeProbe();
    deps.getCanvas = () => null;
    expect(() => probe.bind()).not.toThrow();
  });

  it('removes the canvas listeners in unbind', () => {
    const { probe, canvas } = makeProbe();
    probe.bind();
    probe.worldCursorHand = true;
    probe.unbind();
    expect(canvas.listeners.pointermove || []).toHaveLength(0);
    expect(canvas.listeners.pointerleave || []).toHaveLength(0);
    expect(probe.worldCursorHand).toBe(false);
    expect(() => probe.unbind()).not.toThrow();
  });
});

describe('WorldProbe.activate', () => {
  it('does nothing when the game is not playing or the player leaves the truck', () => {
    const { probe, session } = makeProbe();
    probe.probe = vi.fn(() => 'truck');
    session.playing = false;
    probe.activate(0, 0);
    session.playing = true;
    session.leaving = true;
    probe.activate(0, 0);
    expect(probe.probe).not.toHaveBeenCalled();
  });

  it('boards the truck at once', () => {
    const { probe, calls } = makeProbe();
    probe.probe = vi.fn(() => 'truck');
    probe.activate(0, 0);
    expect(probe.probe).toHaveBeenCalledWith(0, 0, { fresh: true });
    expect(calls).toEqual(['hideEnter', 'hideReset', 'hideStart', 'beginDrive']);
  });

  it('asks to start the exercise', () => {
    const { probe, calls } = makeProbe();
    probe.probe = vi.fn(() => 'start');
    probe.activate(0, 0);
    expect(calls).toEqual(['hideEnter', 'hideReset', 'showStart']);
  });

  it('asks to reset the range', () => {
    const { probe, calls } = makeProbe();
    probe.probe = vi.fn(() => 'reset');
    probe.activate(0, 0);
    expect(calls).toEqual(['hideEnter', 'hideStart', 'showReset']);
  });

  it('shows the far message only with the far flag and a clear ray', () => {
    const { probe, deps, calls } = makeProbe();
    probe.probe = vi.fn(() => null);
    probe.isTruckRayUnobstructed = vi.fn(() => true);
    probe.activate(0, 0);
    expect(deps.hud.flash).not.toHaveBeenCalled();
    probe.activate(0, 0, { flashFar: true });
    expect(deps.hud.flash).toHaveBeenCalledWith('Too Far Away!');
    expect(calls).toEqual(['hideEnter']);
    deps.hud.flash.mockClear();
    probe.isTruckRayUnobstructed = vi.fn(() => false);
    probe.activate(0, 0, { flashFar: true });
    expect(deps.hud.flash).not.toHaveBeenCalled();
  });

  it('shows no far message in the truck', () => {
    const { probe, deps } = makeProbe({ onFoot: false });
    probe.probe = vi.fn(() => null);
    probe.isTruckRayUnobstructed = vi.fn(() => true);
    probe.activate(0, 0, { flashFar: true });
    expect(deps.hud.flash).not.toHaveBeenCalled();
  });

  it('activates the target of a canvas tap, but not during the pad aim', () => {
    const { probe, deps } = makeProbe();
    probe.activate = vi.fn();
    probe.handleTap({ clientX: 640, clientY: 360 });
    expect(probe.activate).toHaveBeenCalledWith(0, 0, { flashFar: true });
    probe.activate.mockClear();
    deps.padAim.active = true;
    probe.handleTap({ clientX: 640, clientY: 360 });
    expect(probe.activate).not.toHaveBeenCalled();
  });
});

describe('WorldProbe aim assist', () => {
  // The front face of the truck covers y from -0.25 to 0.25 and x from -0.14 to 0.14 in NDC.
  it('finds nothing next to the truck without an assist', () => {
    const { probe } = makeProbe();
    expect(probe.compute(0, 0.3)).toBeNull();
    expect(probe.compute(0.17, 0)).toBeNull();
  });

  it('finds the truck close to its edge with an assist, above and beside it', () => {
    const { probe } = makeProbe();
    expect(probe.compute(0, 0.3, PAD_ASSIST_RADIUS)).toBe('truck');
    expect(probe.compute(0, -0.3, PAD_ASSIST_RADIUS)).toBe('truck');
    expect(probe.compute(0.17, 0, PAD_ASSIST_RADIUS)).toBe('truck');
    expect(probe.compute(-0.17, 0, PAD_ASSIST_RADIUS)).toBe('truck');
  });

  it('finds nothing when the target is outside the assist area', () => {
    const { probe } = makeProbe();
    expect(probe.compute(0, 0.6, PAD_ASSIST_RADIUS)).toBeNull();
  });

  it('checks the aim point first and casts only one ray when it hits', () => {
    const { probe } = makeProbe();
    const spy = vi.spyOn(probe, 'computeAt');
    expect(probe.compute(0, 0, PAD_ASSIST_RADIUS)).toBe('truck');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('casts the aim point and every sample when there is no target', () => {
    const { probe } = makeProbe();
    const spy = vi.spyOn(probe, 'computeAt');
    probe.compute(0, 0.9, PAD_ASSIST_RADIUS);
    expect(spy).toHaveBeenCalledTimes(1 + ASSIST_SAMPLES.length);
  });

  it('keeps the samples inside the radius', () => {
    for (const sample of ASSIST_SAMPLES) {
      expect(sample.fraction).toBeGreaterThan(0);
      expect(sample.fraction).toBeLessThanOrEqual(1);
    }
  });

  it('uses the assist for the controller aim only', () => {
    const { probe, deps } = makeProbe();
    deps.padAim.active = false;
    expect(probe.assistRadius()).toBe(0);
    expect(probe.probe(0, 0.3)).toBeNull();
    deps.padAim.active = true;
    expect(probe.assistRadius()).toBe(PAD_ASSIST_RADIUS);
    // The cache must not return the answer of the mouse.
    expect(probe.probe(0, 0.3)).toBe('truck');
    expect(probe.isTargetAt(0, 0.3)).toBe(true);
  });

  it('finds the truck for the pad Interact action next to the aim point', () => {
    const { probe, deps, calls } = makeProbe();
    deps.padAim.active = true;
    probe.activate(0, 0.3, { flashFar: true });
    expect(calls).toContain('beginDrive');
  });
});