import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  audioDetails,
  countObjects,
  failureContext,
  frameStatistics,
  rendererDetails,
  settingsDetails,
} from '../gameDiagnostics.js';

function makeGl(overrides = {}) {
  return {
    getSize: (target) => target.set(1280, 720),
    getContext: () => ({ isContextLost: () => false }),
    getPixelRatio: () => 2,
    capabilities: { isWebGL2: true, precision: 'highp', getMaxAnisotropy: () => 16 },
    shadowMap: { enabled: true },
    info: {
      memory: { geometries: 12, textures: 7 },
      programs: [1, 2, 3],
      render: { calls: 40, triangles: 9000 },
    },
    ...overrides,
  };
}

describe('countObjects', () => {
  it('counts the root and all children', () => {
    const root = new THREE.Object3D();
    const child = new THREE.Object3D();
    child.add(new THREE.Object3D());
    root.add(child, new THREE.Object3D());
    expect(countObjects(root)).toBe(4);
  });

  it('counts a single object', () => {
    expect(countObjects(new THREE.Object3D())).toBe(1);
  });
});

describe('rendererDetails', () => {
  it('returns an empty object without a renderer', () => {
    expect(rendererDetails(null, null)).toEqual({});
    expect(rendererDetails({}, null)).toEqual({});
  });

  it('reads the state of the renderer and the scene', () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.Object3D());
    const details = rendererDetails({ renderer: makeGl(), renderScale: 0.75 }, scene);
    expect(details).toEqual({
      'Context lost': false,
      'WebGL 2': true,
      'Shader precision': 'highp',
      'Max anisotropy': 16,
      'Canvas size': '1280x720',
      'Pixel ratio': 2,
      'Render scale': 0.75,
      'Shadow maps': true,
      'Geometries in memory': 12,
      'Textures in memory': 7,
      'Shader programs': 3,
      'Draw calls (last frame)': 40,
      'Triangles (last frame)': 9000,
      'Scene objects': 2,
    });
  });

  it('shows unknown for a missing scene and a missing program list', () => {
    const gl = makeGl();
    gl.info.programs = undefined;
    const details = rendererDetails({ renderer: gl, renderScale: 1 }, null);
    expect(details['Scene objects']).toBe('unknown');
    expect(details['Shader programs']).toBe('unknown');
  });

  it('returns the error text when the renderer throws', () => {
    const gl = makeGl({
      getContext: () => {
        throw new Error('lost');
      },
    });
    expect(rendererDetails({ renderer: gl }, null)).toEqual({ error: 'Error: lost' });
  });
});

describe('frameStatistics', () => {
  it('says that the stats are off', () => {
    const note = { note: 'Performance stats are off. Turn them on in the Debug options.' };
    expect(frameStatistics(null)).toEqual(note);
    expect(frameStatistics({ enabled: false })).toEqual(note);
  });

  it('rounds the frame times to one decimal', () => {
    const stats = {
      enabled: true,
      fps1: 59.96,
      fps5: 60.04,
      frameMs1: 16.666,
      frameMs5: 16.71,
      maxMs1: 33.34,
      maxMs5: 50.05,
      renderScaleAuto: 'on',
    };
    expect(frameStatistics(stats)).toEqual({
      'FPS (1 s, 5 s)': '60, 60',
      'Frame time ms (1 s, 5 s)': '16.7, 16.7',
      'Longest frame ms (1 s, 5 s)': '33.3, 50.1',
      'Auto quality': 'on',
    });
  });
});

describe('settingsDetails', () => {
  it('returns the video settings', () => {
    expect(settingsDetails(() => ({ shadows: 'high' }))).toEqual({ video: { shadows: 'high' } });
  });

  it('returns the error text when the settings cannot be read', () => {
    const load = vi.fn(() => {
      throw new Error('bad');
    });
    expect(settingsDetails(load)).toEqual({ error: 'Error: bad' });
  });
});

describe('audioDetails', () => {
  it('says that the audio did not start', () => {
    expect(audioDetails(null)).toEqual({ state: 'not started' });
  });

  it('reads the audio context', () => {
    expect(audioDetails({
      state: 'running',
      sampleRate: 48000,
      baseLatency: 0.01,
      outputLatency: 0.02,
    })).toEqual({
      state: 'running',
      'Sample rate': 48000,
      'Base latency (s)': 0.01,
      'Output latency (s)': 0.02,
    });
  });
});

describe('failureContext', () => {
  const base = {
    playing: true,
    paused: false,
    truck: {
      gear: 'D',
      engineOn: true,
      fuel: { amount: 55.555 },
      physics: { speed: 12.345, body: { translation: () => ({ x: 1.234, y: 2.345, z: 3.456 }) } },
    },
    player: { active: false },
    world: { time: { seconds: 100.126 } },
    cameraRig: { displayMode: 'exterior' },
    input: { profile: 'vehicle' },
    renderer: null,
    scene: null,
    perfStats: null,
    audioContext: null,
    loadVideo: () => ({ shadows: 'off' }),
  };

  it('collects the state of the game', () => {
    const context = failureContext(base);
    expect(context).toMatchObject({
      playing: true,
      paused: false,
      playerMode: 'vehicle',
      truckPosition: [1.23, 2.35, 3.46],
      truckGear: 'D',
      engineOn: true,
      fuelLitres: 55.56,
      speedMetresPerSecond: 12.35,
      gameSeconds: 100.13,
      displayMode: 'exterior',
      inputProfile: 'vehicle',
      'Game renderer': {},
      'Audio engine': { state: 'not started' },
      'Game settings': { video: { shadows: 'off' } },
    });
    expect(context['Frame statistics']).toHaveProperty('note');
  });

  it('shows the foot mode for an active player', () => {
    expect(failureContext({ ...base, player: { active: true } }).playerMode).toBe('foot');
  });

  it('shows unknown for parts that do not exist', () => {
    const context = failureContext({
      playing: false,
      paused: false,
      loadVideo: base.loadVideo,
    });
    expect(context).toMatchObject({
      playerMode: 'vehicle',
      truckPosition: 'unknown',
      fuelLitres: 'unknown',
      speedMetresPerSecond: 'unknown',
      gameSeconds: 'unknown',
    });
    expect(context.truckGear).toBeUndefined();
  });
});
