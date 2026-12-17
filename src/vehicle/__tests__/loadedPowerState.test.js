import { describe, it, expect } from 'vitest';
import { loadedPowerState } from '../loadedPowerState.js';

describe('loadedPowerState', () => {
  it('keeps the engine and the gear of the save when the restored tank has fuel', () => {
    expect(loadedPowerState({ engineOn: true, gear: 'D' }, false)).toEqual({ engineOn: true, gear: 'D' });
  });

  it('turns the engine off and parks the truck when the restored tank is empty', () => {
    expect(loadedPowerState({ engineOn: true, gear: 'D' }, true)).toEqual({ engineOn: false, gear: 'P' });
  });

  it('parks a truck whose engine was off in the save', () => {
    expect(loadedPowerState({ engineOn: false, gear: 'R' }, false)).toEqual({ engineOn: false, gear: 'P' });
  });

  it('uses Park for a missing or unknown gear', () => {
    expect(loadedPowerState({ engineOn: true }, false).gear).toBe('P');
    expect(loadedPowerState({ engineOn: true, gear: 'X' }, false).gear).toBe('P');
  });
});
