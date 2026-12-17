import { describe, it, expect } from 'vitest';
import {
  buildMailto,
  describeError,
  formatFailureReport,
  FAILURE_EMAIL,
  FAILURE_SUBJECT,
  MAILTO_MAX_LENGTH,
} from '../fatalErrorReport.js';

const NOW = new Date('2026-12-16T21:00:00.000Z');

describe('describeError', () => {
  it('reads an Error', () => {
    const error = new TypeError('bad value');
    const entry = describeError(error, 'game loop', NOW);
    expect(entry).toMatchObject({
      source: 'game loop',
      name: 'TypeError',
      message: 'bad value',
      time: '2026-12-16T21:00:00.000Z',
    });
    expect(entry.stack).toContain('bad value');
  });

  it('reads values that are not Error objects', () => {
    expect(describeError('plain text', 'a', NOW).message).toBe('plain text');
    expect(describeError({ message: 'from object' }, 'a', NOW).message).toBe('from object');
    expect(describeError({ code: 5 }, 'a', NOW).message).toBe('{"code":5}');
    expect(describeError(42, 'a', NOW).message).toBe('42');
    expect(describeError(undefined, 'a', NOW).message).toBe('No message was given.');
  });

  it('does not fail on an object that cannot be converted to JSON', () => {
    const loop = {};
    loop.self = loop;
    expect(describeError(loop, 'a', NOW).message).toBe('[object Object]');
  });
});

describe('formatFailureReport', () => {
  const main = describeError(new Error('main failure'), 'game loop', NOW);
  const later = describeError('second', 'window error', NOW);

  it('holds the error, the environment and the game state', () => {
    const text = formatFailureReport([main], { gear: 'D', truckPosition: [1, 2, 3] }, { Browser: 'Test' });
    expect(text).toContain('Error: Error: main failure');
    expect(text).toContain('Source: game loop');
    expect(text).toContain('Browser: Test');
    expect(text).toContain('gear: D');
    expect(text).toContain('truckPosition: [1,2,3]');
  });

  it('writes an object value as its own titled block', () => {
    const text = formatFailureReport(
      [main],
      { gear: 'D', 'Game renderer': { 'Draw calls': 12, Shadows: true } },
      { Page: 'http://test', Graphics: { Renderer: 'Test GPU' }, Empty: {} },
    );
    expect(text).toContain('Environment:\n  Page: http://test');
    expect(text).toContain('Graphics:\n  Renderer: Test GPU');
    expect(text).toContain('Game state:\n  gear: D');
    expect(text).toContain('Game renderer:\n  Draw calls: 12\n  Shadows: true');
    expect(text).not.toContain('Empty:');
  });

  it('lists later errors', () => {
    const text = formatFailureReport([main, later], null, {});
    expect(text).toContain('Later errors (1)');
    expect(text).toContain('window error: Error: second');
    expect(text).not.toContain('Game state:');
  });
});

describe('buildMailto', () => {
  it('uses the address and the subject of the failure report', () => {
    const { url, truncated } = buildMailto('short body');
    expect(truncated).toBe(false);
    expect(url).toBe(
      `mailto:${FAILURE_EMAIL}?subject=${encodeURIComponent(FAILURE_SUBJECT)}&body=short%20body`,
    );
    expect(FAILURE_EMAIL).toBe('dunnmike602@hotmail.com');
    expect(FAILURE_SUBJECT).toBe('DUSTLINE failure');
  });

  it('cuts a long report to fit the limit', () => {
    const { url, truncated } = buildMailto('line of text\n'.repeat(1000));
    expect(truncated).toBe(true);
    expect(url.length).toBeLessThanOrEqual(MAILTO_MAX_LENGTH);
    expect(decodeURIComponent(url)).toContain('complete report is on the clipboard');
  });

  it('does not fail on unpaired surrogate characters', () => {
    expect(() => buildMailto(`bad \uD800 text ${'x'.repeat(5000)}`)).not.toThrow();
    expect(() => buildMailto('bad \uDC00 text')).not.toThrow();
  });
});
