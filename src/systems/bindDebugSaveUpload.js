/**
 * Debug option: choose a save file and run it.
 * The root holds a button `[data-debug-upload]`, a hidden file input `[data-debug-upload-file]`
 * and a status line `[data-debug-upload-status]`.
 *
 * @param {ParentNode | null | undefined} root
 * @param {(text: string) => { ok: boolean, message: string }} runSaveText
 *   Runs the text of a save file. It returns a message for the status line.
 * @returns {() => void} A function that removes the listeners.
 */
export function bindDebugSaveUpload(root, runSaveText) {
  if (!root) return () => {};
  const button = root.querySelector('[data-debug-upload]');
  const input = /** @type {HTMLInputElement | null} */ (root.querySelector('[data-debug-upload-file]'));
  const status = root.querySelector('[data-debug-upload-status]');
  if (!button || !input) return () => {};

  const say = (message) => {
    if (status) status.textContent = message;
  };
  const onButton = () => {
    say('');
    input.click();
  };
  const onChange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    say(`Reading ${file.name}…`);
    try {
      const text = await file.text();
      const result = runSaveText(text);
      say(result.message);
    } catch (error) {
      say(`The file could not be read: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      // Allow the same file to be chosen again.
      input.value = '';
    }
  };
  button.addEventListener('click', onButton);
  input.addEventListener('change', onChange);
  return () => {
    button.removeEventListener('click', onButton);
    input.removeEventListener('change', onChange);
  };
}
