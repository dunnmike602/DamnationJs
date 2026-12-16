import { describe, expect, it } from 'vitest';
import { lightCombinations, warmLightPrograms } from '../lightWarmup.js';

describe('lightCombinations', () => {
  it('lists every combination except all off', () => {
    expect(lightCombinations(0)).toEqual([]);
    expect(lightCombinations(1)).toEqual([[true]]);
    expect(lightCombinations(3)).toHaveLength(7);
    expect(lightCombinations(3)).not.toContainEqual([false, false, false]);
    expect(lightCombinations(3)).toContainEqual([true, false, true]);
  });
});

describe('warmLightPrograms', () => {
  it('shows each combination to the compile step and restores the lights at once', async () => {
    const head = [{ visible: false }, { visible: false }];
    const search = [{ visible: false }];
    const cabin = [{ visible: true }];
    const seen = [];

    const compiled = await warmLightPrograms({
      groups: [head, search, cabin],
      compile: () => {
        seen.push([head[0].visible, search[0].visible, cabin[0].visible]);
        // The compile call returns a promise. The lights are restored before it settles.
        return Promise.resolve();
      },
    });

    expect(compiled).toBe(7);
    expect(seen).toHaveLength(7);
    expect(new Set(seen.map((flags) => flags.join()))).toHaveLength(7);
    expect(seen).not.toContainEqual([false, false, false]);
    // Both lamps of a group switch together.
    expect(head.map((light) => light.visible)).toEqual([false, false]);
    expect(search[0].visible).toBe(false);
    expect(cabin[0].visible).toBe(true);
  });

  it('restores the lights before the compile promise settles', async () => {
    const lamp = { visible: false };
    let visibleWhilePending = null;
    await warmLightPrograms({
      groups: [[lamp]],
      compile: () => {
        const promise = new Promise((resolve) => {
          queueMicrotask(() => {
            visibleWhilePending = lamp.visible;
            resolve();
          });
        });
        return promise;
      },
    });
    expect(visibleWhilePending).toBe(false);
  });

  it('restores the lights when the compile step throws', async () => {
    const lamp = { visible: false };
    await expect(warmLightPrograms({
      groups: [[lamp]],
      compile: () => {
        throw new Error('compile failed');
      },
    })).rejects.toThrow('compile failed');
    expect(lamp.visible).toBe(false);
  });

  it('skips empty groups and stops when cancelled', async () => {
    const lamp = { visible: false };
    let calls = 0;
    const compiled = await warmLightPrograms({
      groups: [[], [lamp], []],
      compile: () => {
        calls += 1;
        return Promise.resolve();
      },
      cancelled: () => calls >= 1,
    });
    expect(calls).toBe(1);
    expect(compiled).toBe(1);
  });
});
