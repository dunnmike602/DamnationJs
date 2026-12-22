import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calls, createGame, resetCalls, startPlaying } from './helpers/gameHarness.js';
import { HOTSPOT_SLOW } from '../PadAimCursor.js';
import { PAD_CURSOR_SPEED } from '../gameAim.js';

let current = null;

async function setup({ onFoot = true } = {}) {
  current = await createGame();
  startPlaying(current.game, { onFoot });
  resetCalls();
  return current;
}

afterEach(() => {
  current?.dispose();
  current = null;
});

function canvasOf(game) {
  return game.renderer.renderer.domElement;
}

describe('pad aim geometry', () => {
  it('uses the canvas rectangle as the bounds', async () => {
    const { game } = await setup();
    expect(game.padAimBounds()).toMatchObject({ left: 0, top: 0, width: 1280, height: 720 });
  });

  it('has no bounds for an empty canvas', async () => {
    const { game } = await setup();
    canvasOf(game).getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
    expect(game.padAimBounds()).toBeNull();
  });

  it('places the pip at the canvas centre', async () => {
    const { game } = await setup();
    game.resetPadAimToCentre();
    expect([game.padAimX, game.padAimY]).toEqual([640, 360]);
  });

  it('places the pip at the window centre when the canvas has no size', async () => {
    const { game } = await setup();
    canvasOf(game).getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
    game.resetPadAimToCentre();
    expect([game.padAimX, game.padAimY]).toEqual([640, 360]);
  });

  it('clamps the pip into the canvas', async () => {
    const { game } = await setup();
    game.padAimX = -50;
    game.padAimY = 9999;
    game.clampPadAimToCanvas();
    expect([game.padAimX, game.padAimY]).toEqual([0, 719]);
    game.padAimX = 5000;
    game.padAimY = -5;
    game.clampPadAimToCanvas();
    expect([game.padAimX, game.padAimY]).toEqual([1279, 0]);
  });

  it('converts the pip position to normalised device coordinates', async () => {
    const { game } = await setup();
    game.padAimX = 640;
    game.padAimY = 360;
    expect(game.padAimNdc()).toEqual({ x: 0, y: 0 });
    game.padAimX = 0;
    game.padAimY = 0;
    expect(game.padAimNdc()).toEqual({ x: -1, y: 1 });
    game.padAimX = 1280;
    game.padAimY = 720;
    expect(game.padAimNdc()).toEqual({ x: 1, y: -1 });
  });

  it('returns the centre when the pip has no position yet', async () => {
    const { game } = await setup();
    game.padAimX = null;
    game.padAimY = null;
    expect(game.padAimNdc()).toEqual({ x: 0, y: 0 });
  });

  it('writes the pip position to the cursor element and the page variables', async () => {
    const { game, dom } = await setup();
    game.padAimX = 100;
    game.padAimY = 200;
    game.applyPadAimDom();
    expect(game.centreCursor.style.left).toBe('100px');
    expect(game.centreCursor.style.top).toBe('200px');
    expect(dom.documentElement.style.setProperty).toHaveBeenCalledWith('--pad-aim-left', '100px');
    expect(dom.documentElement.style.setProperty).toHaveBeenCalledWith('--pad-aim-top', '200px');
  });

  it('converts a pointer event to normalised device coordinates', async () => {
    const { game } = await setup();
    expect(game.pointerToNdc({ clientX: 640, clientY: 360 })).toEqual({ x: 0, y: 0 });
    expect(game.pointerToNdc({ clientX: 0, clientY: 0 })).toEqual({ x: -1, y: 1 });
  });

  it('returns no coordinates for an empty canvas', async () => {
    const { game } = await setup();
    canvasOf(game).getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
    expect(game.pointerToNdc({ clientX: 1, clientY: 1 })).toBeNull();
  });
});

describe('syncPadAimCursor', () => {
  it('shows the aim pip at the centre when the pad is active on foot', async () => {
    const { game, dom } = await setup();
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    expect(game.padAimActive).toBe(true);
    expect(dom.documentElement.classes.has('is-pad-aim')).toBe(true);
    expect(game.centreCursor.hidden).toBe(false);
    expect(game.centreCursor.attributes['aria-hidden']).toBe('false');
    expect(canvasOf(game).style.cursor).toBe('none');
    expect([game.padAimX, game.padAimY]).toEqual([640, 360]);
  });

  it('hides the pip when the mouse becomes the active device', async () => {
    const { game, dom } = await setup();
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.input.activeDevice = 'mouse';
    game.syncPadAimCursor();
    expect(game.padAimActive).toBe(false);
    expect(dom.documentElement.classes.has('is-pad-aim')).toBe(false);
    expect(game.centreCursor.hidden).toBe(true);
    expect(game.centreCursor.attributes['aria-hidden']).toBe('true');
    expect(canvasOf(game).style.cursor).toBe('var(--cursor-rad)');
    expect(game.player.setPadMoveScale).toHaveBeenLastCalledWith(1);
  });

  it('restores the hand cursor on the canvas when the pad aim ends over a target', async () => {
    const { game } = await setup();
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.worldCursorHand = true;
    game.input.activeDevice = 'keyboard';
    game.syncPadAimCursor();
    expect(canvasOf(game).style.cursor).toBe('var(--cursor-hand)');
  });

  it('does not show the pip while the keyboard is active', async () => {
    const { game } = await setup();
    game.input.activeDevice = 'keyboard';
    game.syncPadAimCursor();
    expect(game.padAimActive).toBe(false);
    expect(game.centreCursor.hidden).toBe(true);
  });

  it('shows the same centre crosshair while driving', async () => {
    const { game, dom } = await setup({ onFoot: false });
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    expect(game.padAimActive).toBe(true);
    expect(dom.documentElement.classes.has('is-pad-aim')).toBe(true);
    expect(game.centreCursor.hidden).toBe(false);
    expect([game.padAimX, game.padAimY]).toEqual([640, 360]);
  });

  it('shows the truck cursor in the cockpit when the pad stick moves', async () => {
    const { game, dom } = await setup({ onFoot: false });
    game.cameraRig.displayMode = 'cockpit';
    game.input.activeDevice = 'mouse';
    game.input.lookStickX = 0.4;
    game.input.lookMag = 0.4;
    game.syncPadAimCursor();
    expect(game.padAimActive).toBe(true);
    expect(dom.documentElement.classes.has('is-pad-aim')).toBe(true);
    expect(game.centreCursor.hidden).toBe(false);
  });

  it('moves the truck cursor with the right stick', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.input.lookStickX = 1;
    game.input.lookStickY = -0.5;
    game.syncPadAimCursor(0.1);
    expect(game.padAimX).toBeCloseTo(640 + PAD_CURSOR_SPEED * 0.1);
    expect(game.padAimY).toBeCloseTo(360 - PAD_CURSOR_SPEED * 0.5 * 0.1);
  });

  it('holds the truck cursor while the right stick is clicked', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.padAimX = 200;
    game.padAimY = 180;
    game.input.lookStickX = 1;
    game.input.lookStickY = 1;
    game.input.rightStickClick = true;
    game.syncPadAimCursor(0.2);
    expect([game.padAimX, game.padAimY]).toEqual([200, 180]);
  });

  it('keeps the truck cursor inside the window', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.input.lookStickX = -1;
    game.input.lookStickY = -1;
    game.syncPadAimCursor(2);
    expect([game.padAimX, game.padAimY]).toEqual([0, 0]);
  });

  it('keeps the pad interact hint hidden while driving', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.activeDevice = 'gamepad';
    game.isWorldClickTargetAt = vi.fn(() => true);
    game.syncPadAimCursor();
    expect(game.centreCursor.classes.has('is-hand')).toBe(true);
    expect(game.interactHint.hidden).toBe(true);
  });

  it.each([
    ['paused', (game) => { game.gamePaused = true; }],
    ['leaving', (game) => { game.leaveSeq = { phase: 'open', age: 0 }; }],
    ['menu visible', (game) => { game.menu.visible = true; }],
    ['not playing', (game) => { game.playing = false; }],
  ])('does not show the pip while %s', async (_name, change) => {
    const { game } = await setup();
    game.input.activeDevice = 'gamepad';
    change(game);
    game.syncPadAimCursor();
    expect(game.padAimActive).toBe(false);
  });

  it('turns the pip off but leaves the shared cursor to the Field Kit when it opens', async () => {
    const { game, dom } = await setup();
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.gameUi.opened = true;
    game.syncPadAimCursor();
    expect(game.padAimActive).toBe(false);
    expect(dom.documentElement.classes.has('is-pad-aim')).toBe(false);
    expect(game.centreCursor.hidden).toBe(false);
  });

  it('clears the interact hint and the slow-down when the pip ends', async () => {
    const { game } = await setup();
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.padAimOverInteract = true;
    game.input.activeDevice = 'mouse';
    game.syncPadAimCursor();
    expect(game.padAimOverInteract).toBe(false);
    expect(game.padAim.moveScale()).toBe(1);
    expect(game.interactHint.hidden).toBe(true);
  });

  it('keeps the pip at the canvas centre on every frame', async () => {
    const { game } = await setup();
    game.input.activeDevice = 'gamepad';
    game.syncPadAimCursor();
    game.padAimX = 1;
    game.padAimY = 1;
    game.input.lookStickX = 1;
    game.input.lookStickY = 1;
    game.syncPadAimCursor(0.1);
    expect([game.padAimX, game.padAimY]).toEqual([640, 360]);
  });

  it('slows the walk when the aim reaches a target', async () => {
    const { game } = await setup();
    game.input.activeDevice = 'gamepad';
    game.isWorldClickTargetAt = vi.fn(() => true);
    game.syncPadAimCursor();
    expect(game.player.setPadMoveScale).toHaveBeenLastCalledWith(HOTSPOT_SLOW);
    expect(game.padAimOverInteract).toBe(true);
    game.syncPadAimCursor();
    expect(game.player.setPadMoveScale).toHaveBeenLastCalledWith(HOTSPOT_SLOW);
  });

  it('switches the world reticle and interact hint together as a target comes and goes', async () => {
    const { game } = await setup();
    game.input.activeDevice = 'gamepad';
    game.isWorldClickTargetAt = vi.fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);
    game.syncPadAimCursor();
    expect(game.centreCursor.classes.has('is-hand')).toBe(false);
    expect(game.interactHint.hidden).toBe(true);

    game.syncPadAimCursor();
    expect(game.centreCursor.classes.has('is-hand')).toBe(true);
    expect(game.interactHint.hidden).toBe(false);
    expect(game.interactHint.textContent).toBe('Interact · ✕');
    expect(game.interactHint.style.left).toBe('640px');
    expect(game.interactHint.style.top).toBe('360px');

    game.syncPadAimCursor();
    expect(game.centreCursor.classes.has('is-hand')).toBe(false);
    expect(game.interactHint.hidden).toBe(true);
    expect(game.centreCursor.hidden).toBe(false);
  });

  it('restores the walk speed when the aim leaves a target', async () => {
    const { game } = await setup();
    game.input.activeDevice = 'gamepad';
    game.isWorldClickTargetAt = vi.fn(() => true);
    game.syncPadAimCursor();
    game.isWorldClickTargetAt = vi.fn(() => false);
    game.syncPadAimCursor();
    expect(game.player.setPadMoveScale).toHaveBeenLastCalledWith(1);
    expect(game.padAimOverInteract).toBe(false);
  });
});

describe('world cursor and interact hint', () => {
  it('sets the hand cursor on the canvas for the mouse', async () => {
    const { game } = await setup();
    game.setWorldCursor(true, { clientX: 10, clientY: 20 });
    expect(canvasOf(game).style.cursor).toBe('var(--cursor-hand)');
    expect(game.worldCursorHand).toBe(true);
    game.setWorldCursor(false);
    expect(canvasOf(game).style.cursor).toBe('var(--cursor-rad)');
  });

  it('shows the click hint beside the mouse', async () => {
    const { game } = await setup();
    game.setWorldCursor(true, { clientX: 10, clientY: 20 });
    expect(game.interactHint.hidden).toBe(false);
    expect(game.interactHint.textContent).toBe('Interact · Click');
    expect(game.interactHint.style.left).toBe('10px');
    expect(game.interactHint.style.top).toBe('20px');
    game.setWorldCursor(false);
    expect(game.interactHint.hidden).toBe(true);
  });

  it('does not change the canvas cursor while the pad aim is active', async () => {
    const { game } = await setup();
    game.padAimActive = true;
    canvasOf(game).style.cursor = 'none';
    game.setWorldCursor(true, { clientX: 1, clientY: 2 });
    expect(canvasOf(game).style.cursor).toBe('none');
    expect(game.centreCursor.classes.has('is-hand')).toBe(true);
  });

  it('refreshes the hint text when the input device changes', async () => {
    const { game } = await setup();
    game.setWorldCursor(true, { clientX: 1, clientY: 2 });
    expect(game.interactHint.textContent).toBe('Interact · Click');
    game.input.activeDevice = 'gamepad';
    game.input.setActiveDevice('keyboard', { force: true });
    game.input.setActiveDevice('gamepad', { force: true });
    expect(game.interactHint.textContent).toBe('Interact · ✕');
  });

  it('queues the mouse hover probe and runs it once in the frame', async () => {
    const { game } = await setup();
    game.worldProbe.isTarget = vi.fn(() => true);
    game.updateWorldHoverCursor({ clientX: 5, clientY: 6 });
    game.updateWorldHoverCursor({ clientX: 7, clientY: 8 });
    expect(game.worldProbe.isTarget).not.toHaveBeenCalled();
    game.flushWorldHover();
    game.flushWorldHover();
    expect(game.worldProbe.isTarget).toHaveBeenCalledTimes(1);
    expect(game.worldProbe.isTarget).toHaveBeenCalledWith({ clientX: 7, clientY: 8 });
    expect(canvasOf(game).style.cursor).toBe('var(--cursor-hand)');
  });

  it('does not queue a hover probe while the pad aim is active', async () => {
    const { game } = await setup();
    game.padAimActive = true;
    game.updateWorldHoverCursor({ clientX: 5, clientY: 6 });
    expect(game.hoverPending).toBe(false);
    expect([game.hoverCursorX, game.hoverCursorY]).toEqual([5, 6]);
  });

  it('listens to the pointer on the canvas', async () => {
    const { game } = await setup();
    const canvas = canvasOf(game);
    expect(canvas.listeners.pointermove).toHaveLength(1);
    expect(canvas.listeners.pointerleave).toHaveLength(1);
    game.hoverPending = true;
    canvas.emit('pointerleave');
    expect(game.hoverPending).toBe(false);
  });

  it('runs the hover flush and the pad aim sync in the world cursor update', async () => {
    const { game } = await setup();
    game.flushWorldHover = vi.fn();
    game.syncPadAimCursor = vi.fn();
    game.syncWorldCursor(0.5);
    expect(game.flushWorldHover).toHaveBeenCalledTimes(1);
    expect(game.syncPadAimCursor).toHaveBeenCalledWith(0.5);
  });
});

describe('probeWorldAt', () => {
  it.each([
    ['not playing', (game) => { game.playing = false; }],
    ['leaving', (game) => { game.leaveSeq = { phase: 'open', age: 0 }; }],
    ['paused', (game) => { game.gamePaused = true; }],
    ['menu visible', (game) => { game.menu.visible = true; }],
    ['Field Kit open', (game) => { game.gameUi.opened = true; }],
  ])('returns nothing while %s', async (_name, change) => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => 'truck');
    change(game);
    expect(game.probeWorldAt(0, 0)).toBeNull();
    expect(game.worldProbe.compute).not.toHaveBeenCalled();
  });

  it('reuses the result while the inputs are the same', async () => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => 'truck');
    expect(game.probeWorldAt(0.1, 0.2)).toBe('truck');
    expect(game.probeWorldAt(0.1, 0.2)).toBe('truck');
    expect(game.worldProbe.compute).toHaveBeenCalledTimes(1);
  });

  it('probes again when the aim changes', async () => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => 'truck');
    game.probeWorldAt(0.1, 0.2);
    game.probeWorldAt(0.3, 0.2);
    expect(game.worldProbe.compute).toHaveBeenCalledTimes(2);
  });

  it('probes again when the camera moves', async () => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => null);
    game.probeWorldAt(0, 0);
    game.cameraRig.camera.position.x += 1;
    game.probeWorldAt(0, 0);
    expect(game.worldProbe.compute).toHaveBeenCalledTimes(2);
  });

  it('probes again when the truck moves or the player mode changes', async () => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => null);
    game.probeWorldAt(0, 0);
    game.truck.object.position.z += 1;
    game.probeWorldAt(0, 0);
    game.player.active = false;
    game.probeWorldAt(0, 0);
    expect(game.worldProbe.compute).toHaveBeenCalledTimes(3);
  });

  it('probes again for a click even when the inputs are the same', async () => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => 'start');
    game.probeWorldAt(0, 0);
    game.probeWorldAt(0, 0, { fresh: true });
    expect(game.worldProbe.compute).toHaveBeenCalledTimes(2);
  });

  it('forgets the cache while the probe is blocked', async () => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => 'truck');
    game.probeWorldAt(0, 0);
    game.gamePaused = true;
    expect(game.probeWorldAt(0, 0)).toBeNull();
    game.gamePaused = false;
    game.probeWorldAt(0, 0);
    expect(game.worldProbe.compute).toHaveBeenCalledTimes(2);
  });

  it('says whether the pointer is over a target', async () => {
    const { game } = await setup();
    game.worldProbe.compute = vi.fn(() => 'truck');
    expect(game.isWorldClickTarget({ clientX: 640, clientY: 360 })).toBe(true);
    game.cameraRig.dragging = true;
    expect(game.isWorldClickTarget({ clientX: 640, clientY: 360 })).toBe(false);
  });
});

describe('computeWorldProbe near the truck', () => {
  function aimAtTruck(game) {
    game.truck.object.position.set(0, 0, 0);
    game.truck.object.updateMatrixWorld(true);
    game.cameraRig.camera.position.set(0, 0, 10);
    game.cameraRig.camera.lookAt(0, 0, 0);
    game.cameraRig.camera.updateMatrixWorld(true);
    game.player.at = { x: 0, y: 0, z: 8 };
    game.player.body = { translation: () => game.player.at };
  }

  it('finds the truck when the player is close and the ray hits it', async () => {
    const { game } = await setup();
    aimAtTruck(game);
    expect(game.computeWorldProbe(0, 0)).toBe('truck');
  });

  it('finds nothing when the player is too far from the truck', async () => {
    const { game } = await setup();
    aimAtTruck(game);
    game.player.at = { x: 0, y: 0, z: 80 };
    expect(game.computeWorldProbe(0, 0)).toBeNull();
  });

  it('finds nothing when the ray misses the truck', async () => {
    const { game } = await setup();
    aimAtTruck(game);
    expect(game.computeWorldProbe(0.9, 0.9)).toBeNull();
  });

  it('finds nothing in the truck', async () => {
    const { game } = await setup({ onFoot: false });
    aimAtTruck(game);
    expect(game.computeWorldProbe(0, 0)).toBeNull();
  });

  it('measures the reach of the truck model once for each model', async () => {
    const { game } = await setup();
    const first = game.truckProbeReach();
    expect(first).toBeGreaterThan(3);
    const box = vi.spyOn(game.worldProbe.enterBox, 'setFromObject');
    expect(game.truckProbeReach()).toBe(first);
    expect(box).not.toHaveBeenCalled();
  });

  it('ignores light beams and lights for truck clicks', async () => {
    const { game } = await setup();
    expect(game.isTruckClickMesh(null)).toBe(false);
    expect(game.isTruckClickMesh({ name: 'SPOT_BEAM' })).toBe(false);
    expect(game.isTruckClickMesh({ name: 'HEAD_BEAM' })).toBe(false);
    expect(game.isTruckClickMesh({ name: 'x', isLight: true })).toBe(false);
    expect(game.isTruckClickMesh({ name: 'HULL' })).toBe(true);
  });

  it('is blocked when something in the fort is closer than the truck', async () => {
    const { game } = await setup();
    aimAtTruck(game);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 0, 6);
    wall.updateMatrixWorld(true);
    game.world.blockout = wall;
    expect(game.computeWorldProbe(0, 0)).toBeNull();
  });
});

describe('activateWorldAt', () => {
  it('does nothing when the game is not playing or the player leaves the truck', async () => {
    const { game } = await setup();
    game.worldProbe.probe = vi.fn(() => 'truck');
    game.playing = false;
    game.activateWorldAt(0, 0);
    game.playing = true;
    game.leaveSeq = { phase: 'open', age: 0 };
    game.activateWorldAt(0, 0);
    expect(game.worldProbe.probe).not.toHaveBeenCalled();
  });

  it('starts boarding the truck without an enter prompt', async () => {
    const { game } = await setup();
    game.worldProbe.probe = vi.fn(() => 'truck');
    game.resetPrompt.hidden = false;
    game.startPrompt.hidden = false;
    game.activateWorldAt(0, 0);
    expect(game.worldProbe.probe).toHaveBeenCalledWith(0, 0, { fresh: true });
    expect(game.truck.openDriverDoor).toHaveBeenCalled();
    expect(game.leaveSeq?.phase).toBe('board-open');
    expect(game.enterPrompt.hidden).toBe(true);
    expect(game.resetPrompt.hidden).toBe(true);
    expect(game.startPrompt.hidden).toBe(true);
  });

  it('asks to start the exercise', async () => {
    const { game } = await setup();
    game.worldProbe.probe = vi.fn(() => 'start');
    game.enterPrompt.hidden = false;
    game.activateWorldAt(0, 0);
    expect(game.startPrompt.hidden).toBe(false);
    expect(game.enterPrompt.hidden).toBe(true);
  });

  it('asks to reset the range', async () => {
    const { game } = await setup();
    game.worldProbe.probe = vi.fn(() => 'reset');
    game.activateWorldAt(0, 0);
    expect(game.resetPrompt.hidden).toBe(false);
  });

  it('shows a message when the truck is too far away', async () => {
    const { game } = await setup();
    game.worldProbe.probe = vi.fn(() => null);
    game.worldProbe.isTruckRayUnobstructed = vi.fn(() => true);
    game.enterPrompt.hidden = false;
    game.activateWorldAt(0, 0, { flashFar: true });
    expect(game.hud.flash).toHaveBeenCalledWith('Too Far Away!');
    expect(game.enterPrompt.hidden).toBe(true);
  });

  it('shows no message without the far flag', async () => {
    const { game } = await setup();
    game.worldProbe.probe = vi.fn(() => null);
    game.worldProbe.isTruckRayUnobstructed = vi.fn(() => true);
    game.activateWorldAt(0, 0);
    expect(game.hud.flash).not.toHaveBeenCalled();
  });

  it('activates the target of a canvas tap', async () => {
    const { game } = await setup();
    game.worldProbe.activate = vi.fn();
    game.handleWorldTap({ clientX: 640, clientY: 360 });
    expect(game.worldProbe.activate).toHaveBeenCalledWith(0, 0, { flashFar: true });
  });

  it('ignores a canvas tap while the pad aim is active', async () => {
    const { game } = await setup();
    game.worldProbe.activate = vi.fn();
    game.padAimActive = true;
    game.handleWorldTap({ clientX: 640, clientY: 360 });
    expect(game.worldProbe.activate).not.toHaveBeenCalled();
  });

  it('uses the pad interact action at the aim point', async () => {
    const { game } = await setup();
    game.padAimActive = true;
    game.padAimX = 640;
    game.padAimY = 360;
    game.activateWorldAt = vi.fn();
    game.input.padActions.interact = true;
    game.input.pollGamepad = vi.fn();
    game.syncPadAimCursor = vi.fn();
    game.tickBody(0.1);
    expect(game.activateWorldAt).toHaveBeenCalledWith(0, 0, { flashFar: true });
  });
});

describe('look slow-down over a target', () => {
  it('uses the full look stick when the aim is not over a target', async () => {
    const { game } = await setup();
    game.input.pollGamepad = vi.fn();
    game.input.lookX = 1;
    game.input.lookY = -0.5;
    game.tickBody(0.1);
    expect(game.cameraRig.addLookStick).toHaveBeenLastCalledWith(1, -0.5, 0.1);
  });

  it('slows the look stick while the aim is over a target', async () => {
    const { game } = await setup();
    game.input.pollGamepad = vi.fn();
    game.syncPadAimCursor = vi.fn();
    game.padAimOverInteract = true;
    game.input.lookX = 1;
    game.input.lookY = -0.5;
    game.tickBody(0.1);
    expect(game.cameraRig.addLookStick).toHaveBeenLastCalledWith(HOTSPOT_SLOW, -0.5 * HOTSPOT_SLOW, 0.1);
  });

  it('does not ignore the look stick, so the aim can still move off the target', async () => {
    const { game } = await setup();
    game.input.pollGamepad = vi.fn();
    game.syncPadAimCursor = vi.fn();
    game.padAimOverInteract = true;
    game.input.lookX = 1;
    game.input.lookMag = 1;
    game.tickBody(0.1);
    const [x] = game.cameraRig.addLookStick.mock.calls.at(-1);
    expect(x).toBeGreaterThan(0);
  });

  it('leaves the truck camera still while the controller moves the cursor', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.pollGamepad = vi.fn();
    game.input.activeDevice = 'gamepad';
    game.input.lookX = 1;
    game.input.lookY = -0.5;
    game.tickBody(0.1);
    expect(game.cameraRig.addLookStick).toHaveBeenLastCalledWith(0, 0, 0.1);
  });

  it('orbits the truck camera while the right stick is clicked', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.pollGamepad = vi.fn();
    game.input.activeDevice = 'gamepad';
    game.input.rightStickClick = true;
    game.input.lookX = 1;
    game.input.lookY = -0.5;
    game.tickBody(0.1);
    expect(game.cameraRig.addLookStick).toHaveBeenLastCalledWith(1, -0.5, 0.1);
  });

  it('leaves the truck camera on the mouse look stick path', async () => {
    const { game } = await setup({ onFoot: false });
    game.input.pollGamepad = vi.fn();
    game.input.activeDevice = 'mouse';
    game.input.lookX = 1;
    game.input.lookY = -0.5;
    game.tickBody(0.1);
    expect(game.cameraRig.addLookStick).toHaveBeenLastCalledWith(1, -0.5, 0.1);
  });
});

describe('call log', () => {
  it('records no unexpected calls while idle on foot', async () => {
    const { game } = await setup();
    game.syncPadAimCursor();
    expect(calls).toEqual([]);
  });
});
