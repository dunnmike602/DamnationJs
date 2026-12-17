import { describe, expect, it } from 'vitest';
import { MAX_SAVE_TEXT_LENGTH, parseSaveText } from '../saveImport.js';
import { SAVE_MARKER, buildSaveFile } from '../../core/fatalErrorReport.js';
import { WorldState } from '../../world/WorldState.js';
import { SaveSystem } from '../SaveSystem.js';

function worldData() {
  return new WorldState(new SaveSystem(null)).toJSON();
}

describe('parseSaveText', () => {
  it('reads the world data of a save', () => {
    const result = parseSaveText(JSON.stringify(worldData()));
    expect(result.ok).toBe(true);
  });

  it('reads a crash save file, pretty or compact', () => {
    const file = buildSaveFile(worldData());
    expect(parseSaveText(file.text).ok).toBe(true);
    expect(parseSaveText(file.compactText).ok).toBe(true);
    const result = parseSaveText(file.text);
    expect(result.ok && result.data.version).toBe(worldData().version);
  });

  it('reads a save slot', () => {
    const slot = { id: 'a', name: 'QuickSave_0001', data: worldData() };
    expect(parseSaveText(JSON.stringify(slot)).ok).toBe(true);
  });

  it('reads the save below the marker of a failure mail', () => {
    const file = buildSaveFile(worldData());
    const mail = `DUSTLINE FAILURE\n\nError: x\n\n${SAVE_MARKER}\n${file.compactText}\n`;
    expect(parseSaveText(mail).ok).toBe(true);
  });

  it('ignores a byte order mark', () => {
    expect(parseSaveText(`\uFEFF${JSON.stringify(worldData())}`).ok).toBe(true);
  });

  it('refuses an empty file', () => {
    expect(parseSaveText('')).toMatchObject({ ok: false });
    expect(parseSaveText('   \n')).toMatchObject({ ok: false });
    expect(parseSaveText(/** @type {any} */ (null))).toMatchObject({ ok: false });
  });

  it('refuses text that is not JSON', () => {
    const result = parseSaveText('hello');
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('not valid JSON');
  });

  it('refuses JSON that is not a save', () => {
    for (const text of ['[]', '5', 'null', '{}', '{"version":1}', '{"data":{"a":1}}']) {
      expect(parseSaveText(text)).toMatchObject({ ok: false });
    }
  });

  it('refuses a save of a wrong version', () => {
    const data = { ...worldData(), version: -5 };
    expect(parseSaveText(JSON.stringify(data))).toMatchObject({ ok: false });
  });

  it('refuses a file that is too large', () => {
    expect(parseSaveText('x'.repeat(MAX_SAVE_TEXT_LENGTH + 1))).toMatchObject({ ok: false });
  });
});
