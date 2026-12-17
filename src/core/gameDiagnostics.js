import * as THREE from 'three';
import { loadVideoSettings } from '../systems/VideoSettings.js';

/**
 * Details for the fatal error report. Each function reads only its input.
 * A part that cannot be read gives an error text instead of an error.
 */

/** Count the objects in a scene graph. */
export function countObjects(root) {
  let count = 0;
  root.traverse(() => {
    count += 1;
  });
  return count;
}

const round = (value) => Math.round(value * 100) / 100;

/**
 * Details of the live Three.js renderer.
 * @param {{ renderer?: any, renderScale?: number } | null | undefined} renderer  Wrapper of the renderer.
 * @param {THREE.Object3D | null | undefined} scene
 */
export function rendererDetails(renderer, scene) {
  try {
    const gl = renderer?.renderer;
    if (!gl) return {};
    const size = gl.getSize(new THREE.Vector2());
    const info = gl.info;
    return {
      'Context lost': gl.getContext().isContextLost(),
      'WebGL 2': gl.capabilities.isWebGL2,
      'Shader precision': gl.capabilities.precision,
      'Max anisotropy': gl.capabilities.getMaxAnisotropy(),
      'Canvas size': `${size.x}x${size.y}`,
      'Pixel ratio': gl.getPixelRatio(),
      'Render scale': renderer.renderScale,
      'Shadow maps': gl.shadowMap.enabled,
      'Geometries in memory': info.memory.geometries,
      'Textures in memory': info.memory.textures,
      'Shader programs': info.programs?.length ?? 'unknown',
      'Draw calls (last frame)': info.render.calls,
      'Triangles (last frame)': info.render.triangles,
      'Scene objects': scene ? countObjects(scene) : 'unknown',
    };
  } catch (error) {
    return { error: String(error) };
  }
}

/**
 * Frame times from the performance overlay. It records them only when it is switched on.
 * @param {any} stats
 */
export function frameStatistics(stats) {
  if (!stats?.enabled) return { note: 'Performance stats are off. Turn them on in the Debug options.' };
  const fixed = (value) => Math.round(value * 10) / 10;
  return {
    'FPS (1 s, 5 s)': `${fixed(stats.fps1)}, ${fixed(stats.fps5)}`,
    'Frame time ms (1 s, 5 s)': `${fixed(stats.frameMs1)}, ${fixed(stats.frameMs5)}`,
    'Longest frame ms (1 s, 5 s)': `${fixed(stats.maxMs1)}, ${fixed(stats.maxMs5)}`,
    'Auto quality': stats.renderScaleAuto,
  };
}

/**
 * The video options, as they matter for a graphics failure.
 * @param {() => object} [load]
 */
export function settingsDetails(load = loadVideoSettings) {
  try {
    return { video: load() };
  } catch (error) {
    return { error: String(error) };
  }
}

/**
 * @param {{ state: string, sampleRate: number, baseLatency: number, outputLatency: number } | null | undefined} context
 */
export function audioDetails(context) {
  if (!context) return { state: 'not started' };
  return {
    state: context.state,
    'Sample rate': context.sampleRate,
    'Base latency (s)': context.baseLatency,
    'Output latency (s)': context.outputLatency,
  };
}

/**
 * State of the game for the fatal error report.
 * @param {{
 *   playing: boolean,
 *   paused: boolean,
 *   truck?: any,
 *   player?: any,
 *   world?: any,
 *   cameraRig?: any,
 *   input?: any,
 *   renderer?: any,
 *   scene?: any,
 *   perfStats?: any,
 *   audioContext?: any,
 *   loadVideo?: () => object,
 * }} game
 */
export function failureContext(game) {
  const { truck, player, world, cameraRig, input } = game;
  const body = truck?.physics?.body;
  const at = body?.translation();
  return {
    playing: game.playing,
    paused: game.paused,
    playerMode: player?.active ? 'foot' : 'vehicle',
    truckPosition: at ? [round(at.x), round(at.y), round(at.z)] : 'unknown',
    truckGear: truck?.gear,
    engineOn: truck?.engineOn,
    fuelLitres: truck?.fuel ? round(truck.fuel.amount) : 'unknown',
    speedMetresPerSecond: truck?.physics ? round(truck.physics.speed) : 'unknown',
    gameSeconds: world?.time ? round(world.time.seconds) : 'unknown',
    displayMode: cameraRig?.displayMode,
    inputProfile: input?.profile,
    'Game renderer': rendererDetails(game.renderer, game.scene),
    'Frame statistics': frameStatistics(game.perfStats),
    'Game settings': settingsDetails(game.loadVideo),
    'Audio engine': audioDetails(game.audioContext),
  };
}
