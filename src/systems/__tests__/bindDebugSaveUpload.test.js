import { describe, expect, it, vi } from 'vitest';
import { bindDebugSaveUpload } from '../bindDebugSaveUpload.js';

function makeRoot() {
  const listeners = { button: {}, input: {} };
  const button = {
    addEventListener: (type, fn) => { listeners.button[type] = fn; },
    removeEventListener: (type) => { delete listeners.button[type]; },
  };
  const input = {
    files: /** @type {any[]} */ ([]),
    value: 'C:\\fakepath\\save.json',
    click: vi.fn(),
    addEventListener: (type, fn) => { listeners.input[type] = fn; },
    removeEventListener: (type) => { delete listeners.input[type]; },
  };
  const status = { textContent: '' };
  const root = {
    querySelector: (selector) => ({
      '[data-debug-upload]': button,
      '[data-debug-upload-file]': input,
      '[data-debug-upload-status]': status,
    })[selector] ?? null,
  };
  return { root, listeners, input, status };
}

describe('bindDebugSaveUpload', () => {
  it('opens the file chooser when the button is clicked', () => {
    const { root, listeners, input, status } = makeRoot();
    status.textContent = 'old';
    bindDebugSaveUpload(root, () => ({ ok: true, message: '' }));
    listeners.button.click();
    expect(input.click).toHaveBeenCalled();
    expect(status.textContent).toBe('');
  });

  it('runs the text of the chosen file and shows the message', async () => {
    const { root, listeners, input, status } = makeRoot();
    const run = vi.fn(() => ({ ok: false, message: 'Not a save.' }));
    bindDebugSaveUpload(root, run);
    input.files = [{ name: 'save.json', text: async () => 'FILE TEXT' }];
    await listeners.input.change();
    expect(run).toHaveBeenCalledWith('FILE TEXT');
    expect(status.textContent).toBe('Not a save.');
    expect(input.value).toBe('');
  });

  it('shows a message when the file cannot be read', async () => {
    const { root, listeners, input, status } = makeRoot();
    bindDebugSaveUpload(root, () => ({ ok: true, message: '' }));
    input.files = [{ name: 'a.json', text: async () => { throw new Error('denied'); } }];
    await listeners.input.change();
    expect(status.textContent).toContain('denied');
  });

  it('shows a message when running the save throws', async () => {
    const { root, listeners, input, status } = makeRoot();
    bindDebugSaveUpload(root, () => { throw new Error('boom'); });
    input.files = [{ name: 'a.json', text: async () => 'x' }];
    await listeners.input.change();
    expect(status.textContent).toContain('boom');
  });

  it('does nothing when no file is chosen', async () => {
    const { root, listeners } = makeRoot();
    const run = vi.fn();
    bindDebugSaveUpload(root, run);
    await listeners.input.change();
    expect(run).not.toHaveBeenCalled();
  });

  it('removes the listeners', () => {
    const { root, listeners } = makeRoot();
    const unbind = bindDebugSaveUpload(root, () => ({ ok: true, message: '' }));
    unbind();
    expect(listeners.button.click).toBeUndefined();
    expect(listeners.input.change).toBeUndefined();
  });

  it('accepts a missing root', () => {
    expect(() => bindDebugSaveUpload(null, () => ({ ok: true, message: '' }))()).not.toThrow();
  });
});
