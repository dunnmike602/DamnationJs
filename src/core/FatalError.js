/**
 * Fatal error handling. One dialog shows the failure details. The player can send
 * the details by email, copy them, reload the page, or close the dialog.
 *
 * Use `reportFatalError(error, source)` for an error that the game cannot recover from.
 * `installFatalErrorHandlers()` sends all uncaught errors to the same dialog.
 */

import { collectAsyncDiagnostics, collectDiagnostics, installConsoleCapture } from './diagnostics.js';
import {
  buildMailto,
  buildSaveFile,
  describeCrashSave,
  describeError,
  FAILURE_EMAIL,
  formatFailureReport,
  PASTE_PLACEHOLDER,
  withSaveGame,
} from './fatalErrorReport.js';

/** Most errors that one report holds. Later errors are dropped. */
const MAX_ENTRIES = 6;
const STYLE_ID = 'fatal-error-style';

/** @type {import('./fatalErrorReport.js').FatalEntry[]} */
const entries = [];
/** @type {(() => Record<string, unknown>) | null} */
let contextProvider = null;
/** @type {(() => { data: object | null, stored: boolean, problem: string | null }) | null} */
let saveProvider = null;
/** @type {{ file: { filename: string, text: string } | null, stored: boolean, problem: string | null } | null} */
let crashSave = null;
/** @type {Record<string, unknown> | null} */
let contextSnapshot = null;
/** @type {Record<string, unknown>} Browser, display and graphics details, read at the first failure. */
let environmentSnapshot = {};
/** @type {Record<string, unknown>} Details that arrive later, because the browser gives them by promise. */
let asyncSnapshot = {};
/** @type {{ root: HTMLElement, details: HTMLTextAreaElement, status: HTMLElement, download: HTMLButtonElement } | null} */
let dialog = null;

/**
 * Register a function that returns the state of the game. It is called once, at the first failure.
 * @param {(() => Record<string, unknown>) | null} provider
 */
export function setFatalErrorContext(provider) {
  contextProvider = provider;
}

/**
 * Register a function that saves the live game. It is called once, at the first failure.
 * It returns the save data and says if the browser stored it as a quick save.
 * @param {(() => { data: object | null, stored: boolean, problem: string | null }) | null} provider
 */
export function setFatalErrorSaver(provider) {
  saveProvider = provider;
}

/**
 * Send every uncaught error and rejected promise to the fatal error dialog.
 */
export function installFatalErrorHandlers() {
  installConsoleCapture();
  window.addEventListener('error', (event) => {
    // A resize observer notice is not a failure.
    if (typeof event.message === 'string' && event.message.includes('ResizeObserver loop')) return;
    const where = event.filename
      ? `window error (${event.filename}:${event.lineno}:${event.colno})`
      : 'window error';
    reportFatalError(event.error || event.message, where);
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportFatalError(event.reason, 'unhandled promise rejection');
  });
}

/**
 * Show the fatal error dialog. The first error is the main failure.
 * Later errors are added to the same report.
 * @param {unknown} error
 * @param {string} [source]
 */
export function reportFatalError(error, source = 'game') {
  console.error(error);
  if (entries.length >= MAX_ENTRIES) return;
  entries.push(describeError(error, source));
  if (entries.length === 1) {
    contextSnapshot = readContext();
    crashSave = readCrashSave();
    environmentSnapshot = readEnvironment();
    collectAsyncDiagnostics().then((extra) => {
      asyncSnapshot = extra;
      if (dialog) dialog.details.value = currentReport();
    }).catch(() => {});
  }
  try {
    showDialog();
  } catch (dialogError) {
    // The dialog must never hide the original error.
    console.error('The fatal error dialog failed.', dialogError);
  }
}

/** The text of the present report. */
export function currentReport() {
  const saveSection = describeCrashSave(crashSave && {
    stored: crashSave.stored,
    filename: crashSave.file?.filename ?? null,
    problem: crashSave.problem,
  });
  return formatFailureReport(entries, contextSnapshot, {
    ...environmentSnapshot,
    ...asyncSnapshot,
    ...(saveSection ? { 'Crash save': saveSection } : {}),
  });
}

/** Remove all recorded errors and hide the dialog. For tests. */
export function resetFatalErrors() {
  entries.length = 0;
  contextSnapshot = null;
  crashSave = null;
  environmentSnapshot = {};
  asyncSnapshot = {};
  dialog?.root.remove();
  dialog = null;
  unblockGameKeys();
}

function readContext() {
  if (!contextProvider) return null;
  try {
    return contextProvider();
  } catch (error) {
    return { contextError: error instanceof Error ? error.message : String(error) };
  }
}

/** Save the live game. A failure of the save must not hide the original error. */
function readCrashSave() {
  if (!saveProvider) return null;
  try {
    const result = saveProvider();
    const file = result.data ? buildSaveFile(result.data) : null;
    return { file, stored: result.stored, problem: result.problem };
  } catch (error) {
    return {
      file: null,
      stored: false,
      problem: `The save failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function readEnvironment() {
  try {
    return {
      Page: location.href,
      Build: String(import.meta.env?.MODE ?? 'unknown'),
      ...collectDiagnostics(),
    };
  } catch (error) {
    return { 'Diagnostics error': error instanceof Error ? error.message : String(error) };
  }
}

function showDialog() {
  if (!dialog) dialog = buildDialog();
  dialog.details.value = currentReport();
  dialog.download.hidden = !crashSave?.file;
  if (!dialog.status.textContent) dialog.status.textContent = saveMessage();
  dialog.root.hidden = false;
  document.exitPointerLock?.();
  blockGameKeys();
}

function buildDialog() {
  injectStyle();
  const root = document.createElement('div');
  root.id = 'fatal-error';
  root.setAttribute('role', 'alertdialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'fatal-error-title');

  const panel = document.createElement('div');
  panel.className = 'fatal-error-panel';

  const title = document.createElement('h2');
  title.id = 'fatal-error-title';
  title.textContent = 'DUSTLINE has stopped because of an error';

  const text = document.createElement('p');
  text.textContent = 'The game cannot continue safely. Progress since your last save can be lost. '
    + 'Please use Email Report to send a message to the support team.';

  const details = document.createElement('textarea');
  details.className = 'fatal-error-details';
  details.readOnly = true;
  details.spellcheck = false;
  details.setAttribute('aria-label', 'Failure details');

  const status = document.createElement('p');
  status.className = 'fatal-error-status';
  status.setAttribute('role', 'status');

  const buttons = document.createElement('div');
  buttons.className = 'fatal-error-buttons';

  const email = makeButton('Email Report', () => sendEmail(status), true);
  const download = makeButton('Download Save', () => downloadSave(status));
  download.hidden = true;
  const copy = makeButton('Copy Details', () => copyDetails(status));
  const reload = makeButton('Reload Page', () => location.reload());
  const close = makeButton('Close', () => closeDialog());
  buttons.append(email, download, copy, reload, close);

  panel.append(title, text, details, status, buttons);
  root.append(panel);
  document.body.append(root);
  email.focus();
  return { root, details, status, download };
}

function makeButton(label, onClick, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  if (primary) button.classList.add('is-primary');
  button.addEventListener('click', onClick);
  return button;
}

function closeDialog() {
  if (dialog) dialog.root.hidden = true;
  unblockGameKeys();
}

async function copyDetails(status) {
  const copied = await copyText(currentReport());
  status.textContent = copied
    ? 'The details are on the clipboard.'
    : 'The details could not be copied. Select the text and copy it by hand.';
}

/** A message about the crash save, for the status line. */
function saveMessage() {
  if (!crashSave) return '';
  if (crashSave.stored && crashSave.file) {
    return 'The game was saved as a quick save. Choose Continue after you reload. Use Download Save to keep a file.';
  }
  if (crashSave.file) return 'The quick save could not be stored. Use Download Save to keep a file.';
  return 'The game could not be saved.';
}

/**
 * Give the crash save to the player as a file.
 * @param {HTMLElement} status
 */
function downloadSave(status) {
  const file = crashSave?.file;
  if (!file) {
    status.textContent = 'There is no save to download.';
    return false;
  }
  try {
    const url = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = file.filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    status.textContent = `The save file ${file.filename} was downloaded.`;
    return true;
  } catch (error) {
    console.error('The save download failed.', error);
    status.textContent = 'The save file could not be downloaded.';
    return false;
  }
}

async function sendEmail(status) {
  const file = crashSave?.file ?? null;
  // A mail link has a small size limit. The complete report and the save game go to the
  // clipboard, and the mail holds a placeholder that asks the sender to paste them.
  const full = withSaveGame(currentReport(), file?.compactText ?? null);
  const copied = await copyText(full);
  // The file is a second copy of the save.
  const downloaded = file ? downloadSave(status) : false;
  const backup = downloaded ? ` The save file ${file.filename} is in your Downloads folder.` : '';
  if (copied) {
    location.href = buildMailto(PASTE_PLACEHOLDER).url;
    status.textContent = `A mail to ${FAILURE_EMAIL} is open. The complete report and the save game are on the clipboard. Delete the text of the mail, then paste (Ctrl+V).${backup}`;
    return;
  }
  // Without the clipboard, the mail holds the start of the report.
  location.href = buildMailto(currentReport()).url;
  status.textContent = `A mail to ${FAILURE_EMAIL} is open with a short report. The text could not be copied.${backup || ' Copy the report from the box above.'}`;
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** The game must not react to keys while the dialog is open. */
function stopGameKey(event) {
  event.stopImmediatePropagation();
}

function blockGameKeys() {
  window.addEventListener('keydown', stopGameKey, true);
  window.addEventListener('keyup', stopGameKey, true);
}

function unblockGameKeys() {
  window.removeEventListener('keydown', stopGameKey, true);
  window.removeEventListener('keyup', stopGameKey, true);
}

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #fatal-error {
      position: fixed;
      inset: 0;
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: rgba(8, 5, 3, 0.84);
      font-family: "VT323", "Courier New", monospace;
    }
    #fatal-error[hidden] { display: none; }
    #fatal-error .fatal-error-panel {
      width: min(760px, 100%);
      max-height: 100%;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 20px 22px;
      background: #2a1a12;
      color: #e8dfd2;
      border: 2px solid #b85a3a;
      border-radius: 8px;
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6);
    }
    #fatal-error h2 {
      margin: 0;
      font-size: 32px;
      font-weight: 400;
      letter-spacing: 0.04em;
      color: #f2a487;
    }
    #fatal-error p { margin: 0; font-size: 22px; line-height: 1.2; }
    #fatal-error .fatal-error-details {
      min-height: 160px;
      flex: 1 1 auto;
      resize: vertical;
      padding: 8px 10px;
      background: #140c08;
      color: #f6d5cc;
      border: 1px solid rgba(232, 223, 210, 0.3);
      border-radius: 4px;
      font: 13px/1.4 ui-monospace, Consolas, monospace;
    }
    #fatal-error .fatal-error-status { min-height: 1.2em; color: #c4a574; }
    #fatal-error .fatal-error-buttons { display: flex; flex-wrap: wrap; gap: 10px; }
    #fatal-error button {
      padding: 6px 16px;
      background: #3a2519;
      color: #e8dfd2;
      border: 1px solid rgba(232, 223, 210, 0.4);
      border-radius: 4px;
      font: inherit;
      font-size: 24px;
      cursor: pointer;
    }
    #fatal-error button:hover,
    #fatal-error button:focus-visible { background: #553523; border-color: #c4a574; outline: none; }
    #fatal-error button.is-primary { background: #b85a3a; border-color: #b85a3a; color: #fff; }
    #fatal-error button.is-primary:hover,
    #fatal-error button.is-primary:focus-visible { background: #cf6c49; }
  `;
  document.head.append(style);
}
