/**
 * Pure helpers for the fatal error report. They use no DOM, so they can be tested.
 */

export const FAILURE_EMAIL = 'dunnmike602@hotmail.com';
export const FAILURE_SUBJECT = 'DUSTLINE failure';

/**
 * Largest length of the mail link. Mail programs on Windows refuse longer links.
 * The complete report is copied to the clipboard when the link is cut.
 */
export const MAILTO_MAX_LENGTH = 1900;

const TRUNCATION_NOTE = '\n\n[This report was cut to fit the mail link. The complete report is on the clipboard. Paste it here.]';
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * @typedef {object} FatalEntry
 * @property {string} source  Where the error was caught, for example "game loop".
 * @property {string} name
 * @property {string} message
 * @property {string} stack
 * @property {string} time  ISO time.
 */

/**
 * Convert any thrown value to a plain description.
 * @param {unknown} error
 * @param {string} source
 * @param {Date} [now]
 * @returns {FatalEntry}
 */
export function describeError(error, source, now = new Date()) {
  let name = 'Error';
  let message = '';
  let stack = '';
  if (error instanceof Error) {
    name = error.name || 'Error';
    message = error.message || '';
    stack = error.stack || '';
  } else if (typeof error === 'string') {
    message = error;
  } else if (error && typeof error === 'object') {
    const value = /** @type {Record<string, unknown>} */ (error);
    if (typeof value.message === 'string') message = value.message;
    else message = safeJson(error);
    if (typeof value.name === 'string') name = value.name;
    if (typeof value.stack === 'string') stack = value.stack;
  } else if (error != null) {
    message = String(error);
  }
  if (!message) message = 'No message was given.';
  return { source, name, message, stack, time: now.toISOString() };
}

function safeJson(value) {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** @param {unknown} value */
function isSection(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Format key and value pairs. A value that is an object becomes its own block with the key as title.
 * All other values are listed together under the default title.
 * @param {Record<string, unknown> | null | undefined} data
 * @param {string} defaultTitle
 * @returns {string[]}
 */
function formatBlocks(data, defaultTitle) {
  if (!data) return [];
  const entries = Object.entries(data);
  const plain = entries.filter(([, value]) => !isSection(value));
  const lines = [];
  if (plain.length > 0) {
    lines.push('', `${defaultTitle}:`);
    for (const [key, value] of plain) {
      lines.push(`  ${key}: ${typeof value === 'string' ? value : safeJson(value)}`);
    }
  }
  for (const [title, section] of entries) {
    if (!isSection(section)) continue;
    const rows = Object.entries(/** @type {Record<string, unknown>} */ (section));
    if (rows.length === 0) continue;
    lines.push('', `${title}:`);
    for (const [key, value] of rows) {
      lines.push(`  ${key}: ${typeof value === 'string' ? value : safeJson(value)}`);
    }
  }
  return lines;
}

/**
 * Build the text of the report.
 * @param {FatalEntry[]} entries  The first entry is the main failure.
 * @param {Record<string, unknown> | null} context  State of the game when the failure happened.
 * @param {Record<string, unknown>} environment  Page, system and graphics details.
 * @returns {string}
 */
export function formatFailureReport(entries, context, environment) {
  const [main, ...later] = entries;
  const lines = [FAILURE_SUBJECT.toUpperCase(), ''];
  if (main) {
    lines.push(
      `Time: ${main.time}`,
      `Source: ${main.source}`,
      `Error: ${main.name}: ${main.message}`,
      '',
      'Stack:',
      main.stack || '(no stack)',
    );
  } else {
    lines.push('No error was recorded.');
  }
  lines.push(...formatBlocks(environment, 'Environment'));
  // `formatBlocks` starts every block with an empty line.
  lines.push(...formatBlocks(context, 'Game state'));
  if (later.length > 0) {
    lines.push('', `Later errors (${later.length}):`);
    for (const entry of later) {
      lines.push(`  [${entry.time}] ${entry.source}: ${entry.name}: ${entry.message}`);
    }
  }
  return lines.join('\n');
}

/** Remove unpaired surrogate characters. They cannot be put in a URL. */
function wellFormed(text) {
  return text.replace(LONE_SURROGATE, '?');
}

/**
 * Build a mail link with the report in the body.
 * @param {string} body
 * @param {{ to?: string, subject?: string, maxLength?: number }} [options]
 * @returns {{ url: string, truncated: boolean }}
 */
export function buildMailto(body, options = {}) {
  const to = options.to ?? FAILURE_EMAIL;
  const subject = options.subject ?? FAILURE_SUBJECT;
  const maxLength = options.maxLength ?? MAILTO_MAX_LENGTH;
  const base = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=`;
  const clean = wellFormed(body);
  const full = base + encodeURIComponent(clean);
  if (full.length <= maxLength) return { url: full, truncated: false };

  const characters = Array.from(clean);
  const fits = (count) => (
    base.length + encodeURIComponent(characters.slice(0, count).join('') + TRUNCATION_NOTE).length <= maxLength
  );
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  const text = characters.slice(0, low).join('') + TRUNCATION_NOTE;
  return { url: base + encodeURIComponent(text), truncated: true };
}

/**
 * Build the file that holds the crash save.
 * @param {object} data  The world state, as `WorldState.toJSON` gives it.
 * @param {Date} [now]
 * @returns {{ filename: string, text: string, compactText: string }}
 */
export function buildSaveFile(data, now = new Date()) {
  const stamp = now.toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-');
  const filename = `dustline-crash-save-${stamp}.json`;
  const wrapper = {
    format: 'dustline-crash-save',
    savedAt: now.toISOString(),
    data,
  };
  return {
    filename,
    text: JSON.stringify(wrapper, null, 2),
    // The mail holds the short form, because a mail link has a small size limit.
    compactText: JSON.stringify(wrapper),
  };
}

/**
 * Describe the crash save for the report.
 * @param {{ stored: boolean, filename: string | null, problem: string | null } | null} info
 * @returns {Record<string, string> | null}
 */
export function describeCrashSave(info) {
  if (!info) return null;
  /** @type {Record<string, string>} */
  const section = {
    'Quick save in the browser': info.stored ? 'yes' : 'no',
    'Save file': info.filename ?? 'none',
  };
  if (info.problem) section.Problem = info.problem;
  return section;
}

/** The text of the mail when the report is on the clipboard. The sender pastes the report over it. */
export const PASTE_PLACEHOLDER = [
  'Select this text and delete it. Then paste the report here (Ctrl+V).',
  'The report and the save game were copied to the clipboard when you chose Email Report.',
  'Do not change the pasted text.',
].join('\n');

/** The line that comes before the save game in the text of the mail. */
export const SAVE_MARKER = '<<<<<<SAVE GAME FOLLOWS>>>>>>>';

/**
 * Add the save game at the bottom of the report, after a marker line.
 * @param {string} report
 * @param {string | null} saveText  The text of the save file.
 */
export function withSaveGame(report, saveText) {
  if (!saveText) return report;
  return `${report}\n\n${SAVE_MARKER}\n${saveText}`;
}