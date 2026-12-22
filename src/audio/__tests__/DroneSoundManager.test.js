import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdGameAudio, releaseAllGameAudio } from '../AudioMixer.js';
import { DroneSoundManager } from '../DroneSoundManager.js';

afterEach(() => {
  releaseAllGameAudio();
});

function fakeSound() {
  return {
    isPlaying: false,
    buffer: null,
    loop: false,
    volume: 0,
    parent: null,
    gain: { gain: { value: 0 } },
    setBuffer(buffer) { this.buffer = buffer; },
    setLoop(value) { this.loop = value; },
    setVolume(value) { this.volume = value; this.gain.gain.value = value; },
    setRefDistance() {},
    setRolloffFactor() {},
    setDistanceModel() {},
    setMaxDistance() {},
    play() {
      if (this.isPlaying) throw new Error('already playing');
      this.isPlaying = true;
    },
    stop() { this.isPlaying = false; },
    disconnect() {},
  };
}

function fakeParent() {
  const children = [];
  return {
    children,
    add(child) {
      children.push(child);
      child.parent = this;
    },
    remove(child) {
      const index = children.indexOf(child);
      if (index >= 0) children.splice(index, 1);
      if (child.parent === this) child.parent = null;
    },
  };
}

function harness(options = {}) {
  const drone = fakeParent();
  const camera = fakeParent();
  const sounds = { start: fakeSound(), loop: fakeSound(), land: fakeSound() };
  const context = {
    state: options.contextState ?? 'running',
    resume: vi.fn(async () => { context.state = 'running'; }),
  };
  const listener = {
    context,
    parent: null,
    setMasterVolume: vi.fn(),
  };
  const loader = {
    load(url, onLoad, _progress, onError) {
      if (options.failUrl && url.includes(options.failUrl)) {
        onError(new Error(`missing ${url}`));
        return;
      }
      onLoad({ url });
    },
  };
  const manager = new DroneSoundManager({
    drone,
    camera,
    listener,
    loader,
    sounds,
    target: null,
    urls: {
      start: '/sounds/Effects/drone1start.mp3',
      loop: '/sounds/Effects/drone1.mp3',
      land: '/sounds/Effects/drone1land.mp3',
    },
  });
  return { manager, drone, camera, sounds, context, listener };
}

describe('DroneSoundManager', () => {
  it('attaches positional clips to the drone and the listener to the camera', async () => {
    const { manager, drone, camera, sounds, listener } = harness();
    await manager.load();
    expect(drone.children).toEqual([sounds.start, sounds.loop, sounds.land]);
    expect(camera.children).toEqual([listener]);
    expect(sounds.loop.loop).toBe(true);
    manager.dispose();
  });

  it('plays the start clip once, then fades the loop in', async () => {
    const { manager, sounds } = harness();
    await manager.load();
    manager.startDrone();
    manager.startDrone();
    expect(sounds.start.isPlaying).toBe(true);
    expect(sounds.loop.isPlaying).toBe(false);

    sounds.start.onEnded();
    expect(sounds.loop.isPlaying).toBe(true);
    expect(sounds.loop.gain.gain.value).toBe(0);
    manager.update(1.25);
    expect(sounds.loop.gain.gain.value).toBe(1);

    manager.startDrone();
    expect(sounds.start.isPlaying).toBe(false);
    expect(sounds.loop.isPlaying).toBe(true);
    manager.dispose();
  });

  it('fades the loop out and plays the landing clip once', async () => {
    const { manager, sounds } = harness();
    await manager.load();
    manager.startDrone();
    sounds.start.onEnded();
    manager.update(1.25);
    manager.landDrone();
    manager.landDrone();
    expect(sounds.land.isPlaying).toBe(false);
    manager.update(0.2);
    expect(sounds.loop.isPlaying).toBe(true);
    expect(sounds.loop.gain.gain.value).toBeLessThan(1);
    manager.update(0.4);
    expect(sounds.loop.isPlaying).toBe(false);
    expect(sounds.land.isPlaying).toBe(true);
    manager.landDrone();
    expect(sounds.land.isPlaying).toBe(true);
    sounds.land.onEnded();
    expect(manager.phase).toBe('idle');
    manager.dispose();
  });

  it('does not start the loop while landing audio is still playing', async () => {
    const { manager, sounds } = harness();
    await manager.load();
    manager.startDrone();
    sounds.start.onEnded();
    manager.landDrone();
    manager.update(1);
    sounds.land.isPlaying = true;
    manager.startDrone();
    expect(sounds.start.isPlaying).toBe(false);
    expect(sounds.loop.isPlaying).toBe(false);
    sounds.land.onEnded();
    manager.startDrone();
    expect(sounds.start.isPlaying).toBe(true);
    manager.dispose();
  });

  it('applies setVolume to the flying loop', async () => {
    const { manager, sounds } = harness();
    await manager.load();
    manager.startDrone();
    sounds.start.onEnded();
    manager.update(1.25);
    manager.setVolume(0.4);
    expect(sounds.loop.gain.gain.value).toBeCloseTo(0.4);
    manager.dispose();
  });

  it('keeps going when a clip fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, sounds } = harness({ failUrl: 'drone1start' });
    await manager.load();
    expect(warn).toHaveBeenCalled();
    manager.startDrone();
    expect(sounds.loop.isPlaying).toBe(true);
    manager.dispose();
    warn.mockRestore();
  });

  it('waits for a user gesture before starting a suspended context', async () => {
    const { manager, sounds, context } = harness({ contextState: 'suspended' });
    await manager.load();
    manager.startDrone();
    expect(sounds.start.isPlaying).toBe(false);
    manager.unlock();
    await Promise.resolve();
    expect(context.resume).toHaveBeenCalled();
    expect(sounds.start.isPlaying).toBe(true);
    manager.dispose();
  });

  it('does not unlock the drone context while game audio is held', async () => {
    const { manager, sounds, context } = harness({ contextState: 'suspended' });
    await manager.load();
    holdGameAudio({ listener: { context } });
    manager.unlock();
    await Promise.resolve();
    expect(context.resume).not.toHaveBeenCalled();
    expect(sounds.start.isPlaying).toBe(false);
    manager.dispose();
  });

  it('stops playback and detaches audio when the drone is removed', async () => {
    const { manager, drone, camera, sounds, listener } = harness();
    await manager.load();
    manager.startDrone();
    sounds.start.onEnded();
    manager.dispose();
    expect(sounds.loop.isPlaying).toBe(false);
    expect(drone.children).toEqual([]);
    expect(camera.children).toEqual([]);
    expect(listener.parent).toBe(null);
    manager.startDrone();
    expect(sounds.start.isPlaying).toBe(false);
  });
});
