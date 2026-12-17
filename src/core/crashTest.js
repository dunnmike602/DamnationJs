/**
 * Test trigger for the failure dialog. Add `?crashtest` to the page address to enable it.
 * The Save button of the game menu then throws an error, so that the dialog can be checked.
 */

/**
 * @param {string} [search]  The query string of the page.
 */
export function crashTestRequested(search = typeof location !== 'undefined' ? location.search : '') {
  return new URLSearchParams(search).has('crashtest');
}

/**
 * Throw a test error when the test trigger is enabled.
 * @param {string} where  Name of the control that calls this function.
 * @param {string} [search]
 */
export function throwIfCrashTest(where, search) {
  if (crashTestRequested(search)) throw new Error(`Test failure from ${where}.`);
}
