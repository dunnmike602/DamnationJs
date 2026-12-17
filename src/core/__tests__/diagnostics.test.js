import { describe, it, expect } from 'vitest';
import { collectAsyncDiagnostics, collectDiagnostics, installConsoleCapture } from '../diagnostics.js';

describe('diagnostics', () => {
  it('returns sections of text values and never throws without a browser', () => {
    const sections = collectDiagnostics();
    expect(typeof sections).toBe('object');
    for (const section of Object.values(sections)) {
      for (const value of Object.values(section)) expect(typeof value).toBe('string');
    }
  });

  it('keeps recent console warnings and errors', () => {
    installConsoleCapture();
    console.warn('diagnostic test warning');
    console.error(new Error('diagnostic test error'));
    const log = collectDiagnostics()['Recent console warnings and errors'];
    const lines = Object.values(log).join('\n');
    expect(lines).toContain('warn: diagnostic test warning');
    expect(lines).toContain('error: Error: diagnostic test error');
  });

  it('keeps only the last 30 console messages', () => {
    installConsoleCapture();
    for (let index = 0; index < 40; index += 1) console.warn(`overflow ${index}`);
    const log = collectDiagnostics()['Recent console warnings and errors'];
    expect(Object.keys(log)).toHaveLength(30);
    expect(Object.values(log).at(-1)).toContain('overflow 39');
  });

  it('finishes the promise based details without a browser', async () => {
    const extra = await collectAsyncDiagnostics();
    expect(typeof extra).toBe('object');
  });
});
