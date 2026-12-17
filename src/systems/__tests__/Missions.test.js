import { describe, expect, it } from 'vitest';
import { Missions } from '../Missions.js';

const RECON = {
  id: 'recon',
  title: 'Perimeter Recon',
  description: 'Walk the fence.',
};

describe('Missions', () => {
  it('starts with no active mission and no completed list', () => {
    const missions = new Missions();
    expect(missions.active).toBeNull();
    expect(missions.completed).toEqual([]);
    expect(missions.label).toBe('No active job');
  });

  it('starts a mission and shows its title', () => {
    const missions = new Missions();
    missions.start(RECON);
    expect(missions.active).toBe(RECON);
    expect(missions.label).toBe('Perimeter Recon');
  });

  it('ignores a start with no mission', () => {
    const missions = new Missions();
    missions.start(RECON);
    missions.start(null);
    expect(missions.active).toBe(RECON);
  });

  it('moves the active mission to the completed list', () => {
    const missions = new Missions();
    missions.start(RECON);
    missions.completeActive();
    expect(missions.active).toBeNull();
    expect(missions.completed).toEqual([RECON]);
    expect(missions.label).toBe('No active job');
  });

  it('does nothing when completeActive has no active mission', () => {
    const missions = new Missions();
    missions.completeActive();
    expect(missions.completed).toEqual([]);
  });

  it('clears the active and completed lists on reset', () => {
    const missions = new Missions();
    missions.start(RECON);
    missions.completeActive();
    missions.start({ id: 'next', title: 'Next' });
    missions.reset();
    expect(missions.active).toBeNull();
    expect(missions.completed).toEqual([]);
  });

  it('update is safe with and without an active mission', () => {
    const missions = new Missions();
    expect(() => missions.update({})).not.toThrow();
    missions.start(RECON);
    expect(() => missions.update({})).not.toThrow();
    expect(missions.active).toBe(RECON);
  });
});
