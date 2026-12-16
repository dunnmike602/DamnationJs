import { describe, it, expect } from 'vitest';
import {
  WorldState,
  validateSaveData,
  normalizeCameraState,
  normalizePlayerMode,
  normalizePlayerPose,
} from '../WorldState.js';

function state() {
  return new WorldState({});
}

describe('player mode, pose and camera in the save', () => {
  it('records an on-foot actor and writes it to JSON', () => {
    const world = state();
    world.captureActor({
      mode: 'foot',
      pose: { x: 10, y: 3, z: -4, yaw: 1.2, pitch: 0.1 },
      camera: { displayMode: 'exterior', review: 'top', chaseYaw: 0.5, pitch: 0.6, distance: 20, fov: 50 },
    });
    const json = world.toJSON();
    expect(json.playerMode).toBe('foot');
    expect(json.playerPose).toEqual({ x: 10, y: 3, z: -4, yaw: 1.2, pitch: 0.1 });
    expect(json.camera).toEqual({
      displayMode: 'exterior',
      review: 'top',
      chaseYaw: 0.5,
      pitch: 0.6,
      distance: 20,
      fov: 50,
    });
  });

  it('restores the same actor from JSON', () => {
    const source = state();
    source.captureActor({
      mode: 'vehicle',
      pose: { x: 1, y: null, z: 2, yaw: 0.3 },
      camera: { displayMode: 'cockpit', review: 'follow', chaseYaw: 0, pitch: 0.38, distance: 14, fov: 58 },
    });
    const json = JSON.parse(JSON.stringify(source.toJSON()));
    expect(validateSaveData(json)).toBe(true);
    const target = state();
    expect(target.applyJSON(json)).toBe(true);
    expect(target.playerMode).toBe('vehicle');
    expect(target.playerPose).toEqual({ x: 1, y: null, z: 2, yaw: 0.3, pitch: 0 });
    expect(target.camera?.displayMode).toBe('cockpit');
  });

  it('loads a save without the new fields as driving the truck', () => {
    const source = state();
    const json = JSON.parse(JSON.stringify(source.toJSON()));
    delete json.playerMode;
    delete json.playerPose;
    delete json.camera;
    expect(validateSaveData(json)).toBe(true);
    const target = state();
    expect(target.applyJSON(json)).toBe(true);
    expect(target.playerMode).toBe('vehicle');
    expect(target.playerPose).toBeNull();
    expect(target.camera).toBeNull();
  });

  it('starts a new campaign on foot', () => {
    const world = state();
    world.captureActor({ mode: 'vehicle' });
    world.beginNewGame();
    expect(world.playerMode).toBe('foot');
    expect(world.playerPose).toBeNull();
  });

  it('rejects invalid values', () => {
    expect(normalizePlayerMode('flying')).toBe('vehicle');
    expect(normalizePlayerPose({ x: NaN, z: 1 })).toBeNull();
    expect(normalizePlayerPose({ x: 1, z: 2, yaw: 'a' })).toEqual({
      x: 1, y: null, z: 2, yaw: 0, pitch: 0,
    });
    const camera = normalizeCameraState({
      displayMode: 'x', review: 'x', pitch: 99, distance: 0, fov: 500,
    });
    expect(camera).toEqual({
      displayMode: 'exterior',
      review: 'follow',
      chaseYaw: 0,
      pitch: 1.52,
      distance: 2.2,
      fov: 75,
    });
    expect(normalizeCameraState(null)).toBeNull();
  });
});
