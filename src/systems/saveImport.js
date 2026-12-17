import { SAVE_MARKER } from '../core/fatalErrorReport.js';
import { validateSaveData } from '../world/WorldState.js';

/** Largest save text that the game reads. A real save is about 6 KB. */
export const MAX_SAVE_TEXT_LENGTH = 5 * 1024 * 1024;

/**
 * Read the text of a save file for the debug upload.
 * These forms are accepted:
 * - A crash save file of the game (`format` is `dustline-crash-save`).
 * - The world data of a save, as `WorldState.toJSON` gives it.
 * - A save slot (an object with a `data` field).
 * - A failure mail text. The save follows the `<<<<<<SAVE GAME FOLLOWS>>>>>>>` line.
 * @param {string} text
 * @returns {{ ok: true, data: object } | { ok: false, message: string }}
 */
export function parseSaveText(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, message: 'The file is empty.' };
  }
  if (text.length > MAX_SAVE_TEXT_LENGTH) {
    return { ok: false, message: 'The file is too large to be a save game.' };
  }
  let body = text.replace(/^\uFEFF/, '');
  const markerAt = body.lastIndexOf(SAVE_MARKER);
  if (markerAt >= 0) body = body.slice(markerAt + SAVE_MARKER.length);

  let parsed;
  try {
    parsed = JSON.parse(body.trim());
  } catch {
    return { ok: false, message: 'The file does not hold a save game. It is not valid JSON.' };
  }
  const data = unwrap(parsed);
  if (!validateSaveData(data)) {
    return { ok: false, message: 'The file is JSON, but it is not a valid save game for this version.' };
  }
  return { ok: true, data };
}

/** @param {any} value */
function unwrap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // A crash save file and a save slot both keep the world data in `data`.
  if (value.version === undefined && value.data && typeof value.data === 'object') return value.data;
  return value;
}
