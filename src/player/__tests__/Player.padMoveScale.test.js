import { describe, expect, it, vi } from 'vitest';
import { Player } from '../Player.js';

function makePlayer() {
  const player = new Player({});
  const requests = [];
  player.active = true;
  player.collider = { handle: 1, setEnabled: vi.fn() };
  player.body = {
    translation: () => ({ x: 0, y: 1, z: 0 }),
    setNextKinematicTranslation: vi.fn(),
  };
  player.controller = {
    disableSnapToGround: vi.fn(),
    enableSnapToGround: vi.fn(),
    computeColliderMovement: (_collider, request) => requests.push(request),
    computedMovement: () => ({ x: 0, y: 0, z: 0 }),
    computedGrounded: () => true,
  };
  player.grounded = true;
  return { player, requests };
}

const PAD_FORWARD = {
  activeDevice: 'gamepad',
  moveX: 0,
  moveY: 1,
  sprintHeld: false,
  down: () => false,
  consume: () => false,
};

/** Return the distance requested in the last step, after movement has settled. */
function stepDistance(scale, input = PAD_FORWARD) {
  const { player, requests } = makePlayer();
  player.setPadMoveScale(scale);
  for (let i = 0; i < 120; i += 1) player.step(1 / 60, input);
  const last = requests.at(-1);
  return Math.hypot(last.x, last.z);
}

it.each([[false, 5], [true, 25]])('uses %s sprint input to reach %s mph', (sprintHeld, mph) => {
  const metresPerSecond = stepDistance(1, { ...PAD_FORWARD, sprintHeld }) * 60;
  expect(metresPerSecond / 0.44704).toBeCloseTo(mph, 3);
});

it('keeps a pad walk / run toggle after the sprint button is released', () => {
  const { player } = makePlayer();
  player.togglePace();
  for (let i = 0; i < 120; i += 1) player.step(1 / 60, PAD_FORWARD);
  expect(player.running).toBe(true);
  player.togglePace();
  player.step(1 / 60, { ...PAD_FORWARD, sprintHeld: true });
  expect(player.running).toBe(true);
  player.step(1 / 60, PAD_FORWARD);
  expect(player.running).toBe(false);
});

describe('Player pad move scale', () => {
  it('starts at the full scale', () => {
    expect(new Player({}).padMoveScale).toBe(1);
  });

  it('keeps the value between zero and one, and ignores a value that is not a number', () => {
    const { player } = makePlayer();
    player.setPadMoveScale(2);
    expect(player.padMoveScale).toBe(1);
    player.setPadMoveScale(-1);
    expect(player.padMoveScale).toBe(0);
    player.setPadMoveScale(NaN);
    expect(player.padMoveScale).toBe(1);
  });

  it('walks slower by the scale when the stick is fully forward', () => {
    const full = stepDistance(1);
    const slow = stepDistance(0.3);
    expect(full).toBeGreaterThan(0);
    expect(slow / full).toBeCloseTo(0.3, 2);
  });

  it('does not change the walk of the keyboard', () => {
    const { player, requests } = makePlayer();
    player.setPadMoveScale(0.3);
    const keyboard = {
      activeDevice: 'keyboard',
      down: (code) => code === 'KeyW',
      consume: () => false,
    };
    const reference = makePlayer();
    for (let i = 0; i < 120; i += 1) {
      player.step(1 / 60, keyboard);
      reference.player.step(1 / 60, keyboard);
    }
    expect(Math.hypot(requests.at(-1).x, requests.at(-1).z)).toBeGreaterThan(0);
    expect(requests.at(-1)).toEqual(reference.requests.at(-1));
  });

  it('goes back to the full scale on a new spawn', () => {
    const { player } = makePlayer();
    player.setPadMoveScale(0.3);
    player.standDown();
    expect(player.padMoveScale).toBe(1);
  });
});
