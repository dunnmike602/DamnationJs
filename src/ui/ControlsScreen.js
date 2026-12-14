import {
  formatBindingLabel,
  groupedKeyActions,
  isForbiddenBindingCode,
} from '../input/KeyBindings.js';
import {
  abandonKeyBindings,
  applyDraftReassign,
  beginKeyBindingsSession,
  clearDraftBinding,
  commitKeyBindings,
  endKeyBindingsSession,
  getDraftKeyBindings,
  isKeyBindingsDirty,
  resetDraftToDefaults,
  trySetDraftBinding,
} from '../input/KeyBindingsSession.js';

/** Static PS4 reference rows (visual only). */
const PS4_LAYOUT = Object.freeze([
  { button: '✕ Cross', action: 'Jump / Confirm' },
  { button: '○ Circle', action: 'Reload / Handbrake' },
  { button: '□ Square', action: 'Interact / Exit' },
  { button: '△ Triangle', action: 'Equipment / Engine' },
  { button: 'L1', action: 'Previous Weapon' },
  { button: 'R1', action: 'Next Weapon' },
  { button: 'L2', action: 'Aim / Brake' },
  { button: 'R2', action: 'Fire' },
  { button: 'L3', action: 'Sprint / Cruise' },
  { button: 'R3', action: 'Camera Reset' },
  { button: 'Options', action: 'Pause' },
  { button: 'Touchpad', action: 'Map / Nav Size' },
  { button: 'Left Stick', action: 'Move / Steer' },
  { button: 'Right Stick', action: 'Look' },
]);

/**
 * @typedef {object} ControlsScreenCallbacks
 * @property {() => void} onReturn  Return to Settings / Options hub
 */

/**
 * Bind one Controls panel root (main menu or game menu).
 * @param {ParentNode | null | undefined} root
 * @param {ControlsScreenCallbacks} callbacks
 */
export function bindControlsScreen(root, callbacks) {
  if (!root) {
    return {
      open() {},
      close() {},
      focusables: () => [],
      isListening: () => false,
      handleEscape: () => false,
    };
  }

  const keyboardPane = root.querySelector('[data-controls-pane="keyboard"]');
  const ps4Pane = root.querySelector('[data-controls-pane="ps4"]');
  const ps4List = root.querySelector('[data-controls-ps4]');
  const listenBanner = root.querySelector('[data-controls-listen]');
  const tabButtons = [...root.querySelectorAll('[data-controls-tab]')];
  const discardDialog = root.querySelector('[data-controls-dialog="discard"]');
  const resetDialog = root.querySelector('[data-controls-dialog="reset"]');
  const conflictDialog = root.querySelector('[data-controls-dialog="conflict"]');
  const conflictMsg = root.querySelector('[data-controls-conflict-msg]');

  /** @type {string | null} */
  let listeningActionId = null;
  /** @type {{ actionId: string, code: string } | null} */
  let pendingConflict = null;
  /** @type {'keyboard' | 'ps4'} */
  let activeTab = 'keyboard';

  function setTab(name) {
    activeTab = name === 'ps4' ? 'ps4' : 'keyboard';
    for (const button of tabButtons) {
      const on = button.dataset.controlsTab === activeTab;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (keyboardPane) keyboardPane.hidden = activeTab !== 'keyboard';
    if (ps4Pane) ps4Pane.hidden = activeTab !== 'ps4';
    if (activeTab !== 'keyboard') stopListening();
  }

  function paintPs4() {
    if (!ps4List) return;
    ps4List.replaceChildren();
    for (const row of PS4_LAYOUT) {
      const el = document.createElement('div');
      el.className = 'controls-ps4-row';
      el.innerHTML = `<span class="controls-ps4-btn">${row.button}</span><span>${row.action}</span>`;
      ps4List.append(el);
    }
  }

  function paintKeyboard() {
    if (!keyboardPane) return;
    const draft = getDraftKeyBindings();
    keyboardPane.replaceChildren();
    for (const group of groupedKeyActions()) {
      const section = document.createElement('section');
      section.className = 'controls-group';
      const title = document.createElement('h3');
      title.className = 'controls-group-title';
      title.textContent = group.label;
      section.append(title);
      for (const action of group.actions) {
        const row = document.createElement('div');
        row.className = 'controls-row';
        row.dataset.actionId = action.id;
        if (listeningActionId === action.id) row.classList.add('is-listening');
        const label = document.createElement('span');
        label.className = 'controls-action';
        label.textContent = action.label;
        const binding = document.createElement('div');
        binding.className = 'controls-binding';
        const keycap = document.createElement('button');
        keycap.type = 'button';
        keycap.className = 'keycap';
        if (listeningActionId === action.id) keycap.classList.add('is-listening');
        const code = draft[action.id] || '';
        keycap.textContent = code ? formatBindingLabel(code) : '—';
        keycap.addEventListener('click', () => startListening(action.id));
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'controls-clear';
        clear.setAttribute('aria-label', `Clear ${action.label}`);
        clear.title = 'Clear binding';
        clear.textContent = '×';
        clear.disabled = !code;
        clear.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (listeningActionId === action.id) stopListening();
          clearDraftBinding(action.id);
          paintKeyboard();
        });
        binding.append(keycap, clear);
        row.append(label, binding);
        section.append(row);
      }
      keyboardPane.append(section);
    }
  }

  function setDialog(name, open) {
    for (const dialog of [discardDialog, resetDialog, conflictDialog]) {
      if (!dialog) continue;
      const id = dialog.getAttribute('data-controls-dialog');
      dialog.hidden = !(open && id === name);
    }
  }

  function stopListening() {
    listeningActionId = null;
    if (listenBanner) listenBanner.hidden = true;
    window.removeEventListener('keydown', onListenKey, true);
    window.removeEventListener('mousedown', onListenMouse, true);
    window.removeEventListener('wheel', onListenWheel, true);
    paintKeyboard();
  }

  function startListening(actionId) {
    if (activeTab !== 'keyboard') return;
    setDialog(null, false);
    stopListening();
    listeningActionId = actionId;
    if (listenBanner) listenBanner.hidden = false;
    paintKeyboard();
    window.addEventListener('keydown', onListenKey, true);
    window.addEventListener('mousedown', onListenMouse, true);
    window.addEventListener('wheel', onListenWheel, true);
  }

  /**
   * @param {string} code
   */
  function assignCode(code) {
    if (!listeningActionId) return;
    if (isForbiddenBindingCode(code)) return;
    const actionId = listeningActionId;
    const result = trySetDraftBinding(actionId, code);
    if (!result.ok && result.conflict) {
      pendingConflict = { actionId, code };
      if (conflictMsg) {
        conflictMsg.textContent = `Already bound to ${result.conflict.label}. Reassign?`;
      }
      stopListening();
      setDialog('conflict', true);
      return;
    }
    stopListening();
    paintKeyboard();
  }

  /** @param {KeyboardEvent} event */
  function onListenKey(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (event.code === 'Escape') {
      stopListening();
      return;
    }
    assignCode(event.code);
  }

  /** @param {MouseEvent} event */
  function onListenMouse(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.button === 0) assignCode('Mouse0');
    else if (event.button === 1) assignCode('Mouse1');
    else if (event.button === 2) assignCode('Mouse2');
  }

  /** @param {WheelEvent} event */
  function onListenWheel(event) {
    event.preventDefault();
    event.stopPropagation();
    assignCode('MouseWheel');
  }

  function requestCancel() {
    stopListening();
    if (!isKeyBindingsDirty()) {
      abandonKeyBindings();
      endKeyBindingsSession();
      callbacks.onReturn();
      return;
    }
    setDialog('discard', true);
  }

  function confirmDiscard() {
    setDialog(null, false);
    abandonKeyBindings();
    endKeyBindingsSession();
    callbacks.onReturn();
  }

  function saveAndReturn() {
    stopListening();
    setDialog(null, false);
    commitKeyBindings();
    endKeyBindingsSession();
    callbacks.onReturn();
  }

  function requestReset() {
    stopListening();
    setDialog('reset', true);
  }

  function confirmReset() {
    resetDraftToDefaults();
    setDialog(null, false);
    paintKeyboard();
  }

  function confirmConflict() {
    if (pendingConflict) {
      applyDraftReassign(pendingConflict.actionId, pendingConflict.code);
      pendingConflict = null;
    }
    setDialog(null, false);
    paintKeyboard();
  }

  function cancelConflict() {
    pendingConflict = null;
    setDialog(null, false);
  }

  const onTabClick = (event) => {
    const tab = event.currentTarget?.dataset?.controlsTab;
    if (tab) setTab(tab);
  };
  for (const button of tabButtons) button.addEventListener('click', onTabClick);

  root.querySelector('[data-controls-save]')?.addEventListener('click', saveAndReturn);
  root.querySelector('[data-controls-cancel]')?.addEventListener('click', requestCancel);
  root.querySelector('[data-controls-reset]')?.addEventListener('click', requestReset);
  root.querySelector('[data-controls-discard-confirm]')?.addEventListener('click', confirmDiscard);
  root.querySelector('[data-controls-discard-cancel]')?.addEventListener('click', () => setDialog(null, false));
  root.querySelector('[data-controls-reset-confirm]')?.addEventListener('click', confirmReset);
  root.querySelector('[data-controls-reset-cancel]')?.addEventListener('click', () => setDialog(null, false));
  root.querySelector('[data-controls-conflict-confirm]')?.addEventListener('click', confirmConflict);
  root.querySelector('[data-controls-conflict-cancel]')?.addEventListener('click', cancelConflict);

  paintPs4();

  return {
    open() {
      beginKeyBindingsSession();
      stopListening();
      pendingConflict = null;
      setDialog(null, false);
      setTab('keyboard');
      paintKeyboard();
    },
    close() {
      stopListening();
      setDialog(null, false);
    },
    /**
     * Pad/keyboard focus ring: tabs + footer only.
     * Keycaps stay mouse/click targets so rebuilds after remap do not thrash
     * menu is-active / focus across the whole binding list.
     */
    focusables() {
      const list = [
        ...tabButtons,
        root.querySelector('[data-controls-reset]'),
        root.querySelector('[data-controls-cancel]'),
        root.querySelector('[data-controls-save]'),
      ].filter(Boolean);
      if (discardDialog && !discardDialog.hidden) {
        return [
          root.querySelector('[data-controls-discard-confirm]'),
          root.querySelector('[data-controls-discard-cancel]'),
        ].filter(Boolean);
      }
      if (resetDialog && !resetDialog.hidden) {
        return [
          root.querySelector('[data-controls-reset-confirm]'),
          root.querySelector('[data-controls-reset-cancel]'),
        ].filter(Boolean);
      }
      if (conflictDialog && !conflictDialog.hidden) {
        return [
          root.querySelector('[data-controls-conflict-confirm]'),
          root.querySelector('[data-controls-conflict-cancel]'),
        ].filter(Boolean);
      }
      return list;
    },
    isListening: () => !!listeningActionId,
    handleEscape() {
      if (listeningActionId) {
        stopListening();
        return true;
      }
      if (discardDialog && !discardDialog.hidden) {
        setDialog(null, false);
        return true;
      }
      if (resetDialog && !resetDialog.hidden) {
        setDialog(null, false);
        return true;
      }
      if (conflictDialog && !conflictDialog.hidden) {
        cancelConflict();
        return true;
      }
      requestCancel();
      return true;
    },
  };
}
