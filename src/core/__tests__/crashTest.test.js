import { describe, expect, it } from 'vitest';
import { crashTestRequested, throwIfCrashTest } from '../crashTest.js';

describe('crash test trigger', () => {
  it('is off without the query flag', () => {
    expect(crashTestRequested('')).toBe(false);
    expect(crashTestRequested('?other=1')).toBe(false);
    expect(() => throwIfCrashTest('a control', '')).not.toThrow();
  });

  it('is on with the query flag', () => {
    expect(crashTestRequested('?crashtest')).toBe(true);
    expect(crashTestRequested('?a=1&crashtest=1')).toBe(true);
    expect(() => throwIfCrashTest('the Save button', '?crashtest'))
      .toThrow('Test failure from the Save button.');
  });
});
