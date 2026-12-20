const CSS = `
  .design-shell { position: fixed; inset: 0; z-index: 2147483000; color: #eef4f7;
    font: 13px/1.45 system-ui, sans-serif; isolation: isolate; background: transparent; }
  .design-shell [hidden], .design-shell[hidden] { display: none !important; }
  .design-viewport { position: absolute; outline: none; touch-action: none; cursor: crosshair; }
  .design-toolbar, .design-menu, .design-details {
    position: absolute; background: #141d25; color: inherit; border: 1px solid #718a9f;
    border-radius: 6px; padding: 10px; box-shadow: 0 3px 14px #0007; }
  .design-toolbar { top: 12px; left: 12px; max-width: calc(100vw - 24px); }
  .design-toolbar strong { color: #95e9ff; letter-spacing: .1em; }
  .design-shell button { font: inherit; color: inherit; background: #243444;
    border: 1px solid #718a9f; border-radius: 4px; padding: 4px 8px; cursor: pointer; }
  .design-shell button[aria-pressed=true] { background: #205975; }
  .design-menu { display: grid; gap: 5px; }
  .design-menu [data-delete-selection]:not(:disabled) { color: #ffb8ae; }
  .design-shell button:disabled { opacity: 0.5; cursor: default; }
  .design-selection { margin: 4px 0; overflow-wrap: anywhere; }
  .design-time { display: grid; grid-template-columns: 1fr auto; align-items: center;
    gap: 2px 8px; margin-top: 8px; }
  .design-time input { grid-column: 1 / -1; width: 100%; margin: 0; accent-color: #95e9ff; }
  .design-time output { font-variant-numeric: tabular-nums; }
  .design-hint, .design-status { display: block; margin-top: 5px; }
  .design-details { top: 12px; right: 12px; width: min(460px, calc(100vw - 24px)); }
  .design-details header { display: flex; justify-content: space-between; align-items: center; }
  .design-details textarea { display: block; margin-top: 8px; width: 100%; height: min(70vh, 590px);
    box-sizing: border-box; resize: vertical; font: 12px/1.45 monospace; color: inherit;
    background: #091117; border: 1px solid #718a9f; padding: 8px; user-select: text; }
`;

export class DeveloperOverlay {
  constructor({ setMode, copy, importFile, remove, previewTime }) {
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.append(this.style);
    this.root = document.createElement('div');
    this.root.className = 'design-shell';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Design Mode');
    this.root.innerHTML = `
      <div class="design-viewport" tabindex="0" aria-label="Design viewport"></div>
      <div class="design-toolbar">
        <strong>DESIGN MODE</strong>
        <div class="design-selection">No selection</div>
        <div class="design-tools" role="group" aria-label="Transform tools">
          <button type="button" data-tool="translate" aria-pressed="true">Move (1)</button>
          <button type="button" data-tool="rotate" aria-pressed="false">Rotate (2)</button>
          <button type="button" data-tool="scale" aria-pressed="false">Scale (3)</button>
          <button type="button" data-import-model>Import GLB…</button>
          <input type="file" accept=".glb,model/gltf-binary" aria-label="GLB file" hidden>
        </div>
        <div class="design-time">
          <label for="design-time-of-day">Time of day (preview)</label>
          <output for="design-time-of-day" aria-hidden="true"></output>
          <input id="design-time-of-day" type="range" min="0" max="1439" step="1">
        </div>
        <small class="design-hint">WASD: move (hold to speed up) · F: frame selection</small>
        <small class="design-hint">Right drag: orbit · Middle drag: pan · Wheel: zoom</small>
        <small class="design-hint">Alt + click: select an individual model part</small>
        <span class="design-status" role="status" hidden></span>
      </div>
      <div class="design-menu" hidden>
        <button type="button">Copy Details</button>
        <button type="button" data-delete-selection>Delete</button>
      </div>
      <section class="design-details" aria-label="Object configuration" hidden>
        <header><strong>OBJECT CONFIGURATION</strong><button type="button" aria-label="Close object configuration">Close</button></header>
        <textarea readonly spellcheck="false" aria-label="Object configuration text"></textarea>
        <div class="design-copy-status" role="status"></div>
      </section>`;
    this.viewport = this.root.querySelector('.design-viewport');
    this.selection = this.root.querySelector('.design-selection');
    this.status = this.root.querySelector('.design-status');
    this.menu = this.root.querySelector('.design-menu');
    this.copyButton = this.menu.querySelector('button');
    this.deleteButton = this.menu.querySelector('[data-delete-selection]');
    this.panel = this.root.querySelector('.design-details');
    this.text = this.panel.querySelector('textarea');
    this.copyStatus = this.panel.querySelector('.design-copy-status');
    this.buttons = [...this.root.querySelectorAll('[data-tool]')];
    this.timeSlider = this.root.querySelector('#design-time-of-day');
    this.timeOutput = this.root.querySelector('.design-time output');
    this.timeSlider.addEventListener('input', () => previewTime(this.timeSlider.valueAsNumber));
    this.buttons.forEach((button) => button.addEventListener('click', () => {
      setMode(button.dataset.tool);
      this.viewport.focus({ preventScroll: true });
    }));
    const fileInput = this.root.querySelector('input[type="file"]');
    this.root.querySelector('[data-import-model]').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      this.viewport.focus({ preventScroll: true });
      void importFile(file);
    });
    this.copyButton.addEventListener('click', copy);
    this.deleteButton.addEventListener('click', remove);
    this.panel.querySelector('button').addEventListener('click', () => this.closePanel());
    this.root.addEventListener('contextmenu', (event) => {
      if (event.target !== this.text) event.preventDefault();
    });
    document.body.append(this.root);
  }

  resize(rect) {
    const { left, top, width, height } = rect;
    const key = `${left},${top},${width},${height}`;
    if (key === this.viewportKey) return;
    this.viewportKey = key;
    Object.assign(this.viewport.style, {
      left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
    });
  }

  show() {
    this.previousFocus = document.activeElement;
    // The full-screen element can differ from the document when the game is embedded.
    (document.fullscreenElement || document.body).append(this.root);
    this.root.hidden = false;
    this.viewport.focus({ preventScroll: true });
  }

  hide() {
    this.root.hidden = true;
    this.closeMenu(false);
    this.closePanel(false);
    this.message('');
    this.previousFocus?.focus?.({ preventScroll: true });
    this.previousFocus = null;
  }

  setTool(mode) {
    for (const button of this.buttons) button.setAttribute('aria-pressed', String(mode === button.dataset.tool));
  }

  setTimeOfDay(minute) {
    const digits = (value) => String(value).padStart(2, '0');
    const label = `${digits(Math.floor(minute / 60))}:${digits(minute % 60)}`;
    this.timeSlider.value = String(minute);
    this.timeSlider.setAttribute('aria-valuetext', label);
    this.timeOutput.value = label;
  }

  cycleFocus(back) {
    const scope = !this.menu.hidden ? this.menu : !this.panel.hidden ? this.panel : this.root;
    const items = [...scope.querySelectorAll('button, input[type="range"], textarea, [tabindex="0"]')]
      .filter((element) => !element.disabled && !element.closest('[hidden]'));
    const index = items.indexOf(document.activeElement);
    const target = index < 0 ? items[0] : items[(index + (back ? -1 : 1) + items.length) % items.length];
    target?.focus({ preventScroll: true });
  }

  updateSelection(selection, object) {
    if (!object) {
      this.selection.textContent = 'No selection';
      return;
    }
    const display = (values) => values.slice(0, 3).map((value) => value.toFixed(2)).join(' / ');
    this.selection.textContent = `${selection.name} · Scale ${display(object.scale.toArray())}`
      + ` · Rotation ${display(object.rotation.toArray().map((rad) => rad * 180 / Math.PI))}° (local X/Y/Z)`;
  }

  message(text) {
    this.status.textContent = text;
    this.status.hidden = !text;
  }

  openMenu(x, y, deleteReason = '') {
    this.deleteButton.disabled = !!deleteReason;
    this.deleteButton.title = deleteReason;
    this.menu.hidden = false;
    this.menu.style.left = `${Math.max(0, Math.min(x, innerWidth - this.menu.offsetWidth))}px`;
    this.menu.style.top = `${Math.max(0, Math.min(y, innerHeight - this.menu.offsetHeight))}px`;
    this.copyButton.focus({ preventScroll: true });
  }

  closeMenu(restoreFocus = true) {
    if (this.menu.hidden) return;
    this.menu.hidden = true;
    if (restoreFocus) this.viewport.focus({ preventScroll: true });
  }

  closePanel(restoreFocus = true) {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    if (restoreFocus) this.viewport.focus({ preventScroll: true });
  }

  async showCopy(text) {
    this.closeMenu(false);
    this.text.value = text;
    this.text.scrollTop = 0;
    this.panel.hidden = false;
    this.copyStatus.textContent = 'Copying…';
    this.text.focus({ preventScroll: true });
    try {
      if (!navigator.clipboard?.writeText) throw new Error('This page has no clipboard access');
      await navigator.clipboard.writeText(text);
      this.copyStatus.textContent = 'Copied to the clipboard.';
    } catch (error) {
      this.copyStatus.textContent = `Clipboard unavailable: ${error.message || error}. Select and copy the text manually.`;
      this.text.select();
    }
  }

  dispose() {
    this.root.remove();
    this.style.remove();
  }
}
