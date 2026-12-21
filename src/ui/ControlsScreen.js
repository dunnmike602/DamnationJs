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
import {
  FIXED_PAD_STICKS,
  formatPadBindingLabel,
  PAD_CONTROL_GROUPS,
  padCodeFitsAction,
  padIndexToCode,
} from '../input/PadBindings.js';
import {
  abandonPadBindings,
  applyDraftPadReassign,
  beginPadBindingsSession,
  clearDraftPadBinding,
  commitPadBindings,
  endPadBindingsSession,
  getDraftPadBindings,
  isPadBindingsDirty,
  resetDraftPadToDefaults,
  trySetDraftPadBinding,
} from '../input/PadBindingsSession.js';

/**
 * @typedef {object} ControlsScreenCallbacks
 * @property {() => void} onReturn  Return to Settings / Options hub
 */

function controllerAttached() {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return false;
  return [...navigator.getGamepads()].some(Boolean);
}

function buttonValue(pad, index) {
  const button = pad.buttons?.[index];
  if (!button) return 0;
  if (typeof button === 'object') {
    if (typeof button.value === 'number') return button.value;
    return button.pressed ? 1 : 0;
  }
  return button ? 1 : 0;
}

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
  /** @type {'keyboard' | 'ps4' | null} */
  let listeningDevice = null;
  /** @type {{ actionId: string, code: string, device: 'keyboard' | 'ps4' } | null} */
  let pendingConflict = null;
  /** @type {'keyboard' | 'ps4'} */
  let activeTab = 'keyboard';
  /** @type {number} */
  let padListenRaf = 0;
  /** @type {number} */
  let presenceRaf = 0;
  /** @type {Float32Array} */
  let padListenPrev = new Float32Array(20);
  let padConnected = controllerAttached();
  let screenOpen = false;
  /** External hint from GamepadManager (menu / game poll). */
  let padHintConnected = false;

  function isDirty() {
    return isKeyBindingsDirty() || isPadBindingsDirty();
  }

  function probeController() {
    return padHintConnected || controllerAttached();
  }

  function refreshControllerAvailability() {
    const next = probeController();
    if (next === padConnected) return;
    padConnected = next;
    if (!padConnected && listeningDevice === 'ps4') stopListening();
    else if (activeTab === 'ps4') paintPs4();
  }

  function startPresencePoll() {
    stopPresencePoll();
    const tick = () => {
      refreshControllerAvailability();
      if (screenOpen) presenceRaf = requestAnimationFrame(tick);
    };
    presenceRaf = requestAnimationFrame(tick);
  }

  function stopPresencePoll() {
    if (presenceRaf) {
      cancelAnimationFrame(presenceRaf);
      presenceRaf = 0;
    }
  }

  function setTab(name) {
    activeTab = name === 'ps4' ? 'ps4' : 'keyboard';
    for (const button of tabButtons) {
      const on = button.dataset.controlsTab === activeTab;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (keyboardPane) keyboardPane.hidden = activeTab !== 'keyboard';
    if (ps4Pane) ps4Pane.hidden = activeTab !== 'ps4';
    stopListening();
  }

  function updateListenBanner() {
    if (!listenBanner) return;
    if (!listeningActionId) {
      listenBanner.hidden = true;
      return;
    }
    listenBanner.hidden = false;
    if (listeningDevice === 'ps4') {
      listenBanner.textContent = 'Press a controller button to assign — Esc to cancel';
    } else {
      listenBanner.textContent = 'Press a key to assign — Esc to cancel';
    }
  }

  function paintPs4() {
    if (!ps4List) return;
    ps4List.replaceChildren();

    if (!padConnected) {
      const note = document.createElement('p');
      note.className = 'controls-ps4-note';
      note.textContent = 'No controller signal yet. Connect a pad and press any button to remap.';
      ps4List.append(note);
    }

    const draft = getDraftPadBindings();
    for (const group of PAD_CONTROL_GROUPS) {
      const section = document.createElement('section');
      section.className = 'controls-group';
      const title = document.createElement('h3');
      title.className = 'controls-group-title';
      title.textContent = group.label;
      section.append(title);

      for (const [actionId, actionLabel] of group.rows) {
        const listening = listeningActionId === actionId && listeningDevice === 'ps4';
        const row = document.createElement('div');
        row.className = 'controls-row';
        row.dataset.padActionId = actionId;
        row.classList.toggle('is-listening', listening);
        const label = document.createElement('span');
        label.className = 'controls-action';
        label.textContent = actionLabel;
        const binding = document.createElement('div');
        binding.className = 'controls-binding';
        row.append(label, binding);
        section.append(row);
        const fixed = FIXED_PAD_STICKS[actionId];
        if (fixed) {
          const value = document.createElement('span');
          value.className = 'keycap keycap-fixed';
          value.textContent = formatPadBindingLabel(fixed);
          binding.append(value);
          continue;
        }
        const keycap = document.createElement('button');
        keycap.type = 'button';
        keycap.className = 'keycap';
        keycap.classList.toggle('is-listening', listening);
        const code = draft[actionId] || '';
        keycap.textContent = formatPadBindingLabel(code);
        keycap.setAttribute('aria-label', `${actionLabel}: ${code ? keycap.textContent : 'Unassigned'}`);
        keycap.disabled = !padConnected;
        keycap.addEventListener('click', () => startListeningPad(actionId));
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'controls-clear';
        clear.setAttribute('aria-label', `Clear ${actionLabel}`);
        clear.title = 'Clear binding';
        clear.textContent = '×';
        clear.disabled = !padConnected || !code;
        clear.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (listeningActionId === actionId) stopListening();
          clearDraftPadBinding(actionId);
          paintPs4();
        });
        binding.append(keycap, clear);
      }
      ps4List.append(section);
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
        if (listeningActionId === action.id && listeningDevice === 'keyboard') {
          row.classList.add('is-listening');
        }
        const label = document.createElement('span');
        label.className = 'controls-action';
        label.textContent = action.label;
        const binding = document.createElement('div');
        binding.className = 'controls-binding';
        const keycap = document.createElement('button');
        keycap.type = 'button';
        keycap.className = 'keycap';
        if (listeningActionId === action.id && listeningDevice === 'keyboard') {
          keycap.classList.add('is-listening');
        }
        const code = draft[action.id] || '';
        keycap.textContent = code ? formatBindingLabel(code) : '—';
        keycap.addEventListener('click', () => startListeningKeyboard(action.id));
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

  function stopPadListenLoop() {
    if (padListenRaf) {
      cancelAnimationFrame(padListenRaf);
      padListenRaf = 0;
    }
  }

  function stopListening() {
    listeningActionId = null;
    listeningDevice = null;
    stopPadListenLoop();
    if (listenBanner) listenBanner.hidden = true;
    window.removeEventListener('keydown', onListenKey, true);
    window.removeEventListener('mousedown', onListenMouse, true);
    window.removeEventListener('wheel', onListenWheel, true);
    if (activeTab === 'keyboard') paintKeyboard();
    else paintPs4();
  }

  function startListeningKeyboard(actionId) {
    if (activeTab !== 'keyboard') return;
    setDialog(null, false);
    stopListening();
    listeningActionId = actionId;
    listeningDevice = 'keyboard';
    updateListenBanner();
    paintKeyboard();
    window.addEventListener('keydown', onListenKey, true);
    window.addEventListener('mousedown', onListenMouse, true);
    window.addEventListener('wheel', onListenWheel, true);
  }

  function capturePadBaseline() {
    padListenPrev.fill(0);
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    for (const pad of navigator.getGamepads()) {
      if (!pad) continue;
      for (let i = 0; i < padListenPrev.length; i += 1) {
        padListenPrev[i] = Math.max(padListenPrev[i], buttonValue(pad, i));
      }
    }
  }

  function startListeningPad(actionId) {
    if (activeTab !== 'ps4' || !padConnected) return;
    setDialog(null, false);
    stopListening();
    listeningActionId = actionId;
    listeningDevice = 'ps4';
    updateListenBanner();
    paintPs4();
    capturePadBaseline();
    window.addEventListener('keydown', onListenKey, true);
    padListenRaf = requestAnimationFrame(onPadListenFrame);
  }

  /**
   * @param {string} code
   */
  function assignKeyboardCode(code) {
    if (!listeningActionId || listeningDevice !== 'keyboard') return;
    if (isForbiddenBindingCode(code)) return;
    const actionId = listeningActionId;
    const result = trySetDraftBinding(actionId, code);
    if (!result.ok && result.conflict) {
      pendingConflict = { actionId, code, device: 'keyboard' };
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

  /**
   * @param {string} code
   */
  function assignPadCode(code) {
    if (!listeningActionId || listeningDevice !== 'ps4') return;
    const actionId = listeningActionId;
    const result = trySetDraftPadBinding(actionId, code);
    if (!result.ok && result.conflict) {
      pendingConflict = { actionId, code, device: 'ps4' };
      if (conflictMsg) {
        conflictMsg.textContent = `Already bound to ${result.conflict.label}. Reassign?`;
      }
      stopListening();
      setDialog('conflict', true);
      return;
    }
    if (!result.ok) return;
    stopListening();
    paintPs4();
  }

  function onPadListenFrame() {
    padListenRaf = 0;
    if (!listeningActionId || listeningDevice !== 'ps4') return;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;

    /** @type {string | null} */
    let hitCode = null;
    const nextPrev = new Float32Array(20);

    for (const pad of navigator.getGamepads()) {
      if (!pad) continue;
      for (let i = 0; i < Math.min(pad.buttons.length, nextPrev.length); i += 1) {
        const now = buttonValue(pad, i);
        nextPrev[i] = Math.max(nextPrev[i], now);
        const gate = i === 6 || i === 7 ? 0.35 : 0.5;
        if (hitCode || now < gate || padListenPrev[i] >= gate) continue;
        const code = padIndexToCode(i);
        if (code && padCodeFitsAction(listeningActionId, code)) hitCode = code;
      }
    }

    padListenPrev = nextPrev;
    if (hitCode) {
      assignPadCode(hitCode);
      return;
    }
    padListenRaf = requestAnimationFrame(onPadListenFrame);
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
    if (listeningDevice === 'keyboard') assignKeyboardCode(event.code);
  }

  /** @param {MouseEvent} event */
  function onListenMouse(event) {
    if (listeningDevice !== 'keyboard') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.button === 0) assignKeyboardCode('Mouse0');
    else if (event.button === 1) assignKeyboardCode('Mouse1');
    else if (event.button === 2) assignKeyboardCode('Mouse2');
  }

  /** @param {WheelEvent} event */
  function onListenWheel(event) {
    if (listeningDevice !== 'keyboard') return;
    event.preventDefault();
    event.stopPropagation();
    assignKeyboardCode('MouseWheel');
  }

  function requestCancel() {
    stopListening();
    if (!isDirty()) {
      abandonKeyBindings();
      abandonPadBindings();
      endKeyBindingsSession();
      endPadBindingsSession();
      callbacks.onReturn();
      return;
    }
    setDialog('discard', true);
  }

  function confirmDiscard() {
    setDialog(null, false);
    abandonKeyBindings();
    abandonPadBindings();
    endKeyBindingsSession();
    endPadBindingsSession();
    callbacks.onReturn();
  }

  function saveAndReturn() {
    stopListening();
    setDialog(null, false);
    commitKeyBindings();
    commitPadBindings();
    endKeyBindingsSession();
    endPadBindingsSession();
    callbacks.onReturn();
  }

  function requestReset() {
    stopListening();
    setDialog('reset', true);
  }

  function confirmReset() {
    resetDraftToDefaults();
    resetDraftPadToDefaults();
    setDialog(null, false);
    paintKeyboard();
    paintPs4();
  }

  function confirmConflict() {
    if (pendingConflict) {
      if (pendingConflict.device === 'ps4') {
        applyDraftPadReassign(pendingConflict.actionId, pendingConflict.code);
        paintPs4();
      } else {
        applyDraftReassign(pendingConflict.actionId, pendingConflict.code);
        paintKeyboard();
      }
      pendingConflict = null;
    }
    setDialog(null, false);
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

  const onPadConnect = () => {
    padHintConnected = true;
    refreshControllerAvailability();
  };
  const onPadDisconnect = () => {
    padHintConnected = controllerAttached();
    refreshControllerAvailability();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('gamepadconnected', onPadConnect);
    window.addEventListener('gamepaddisconnected', onPadDisconnect);
  }

  return {
    open() {
      beginKeyBindingsSession();
      beginPadBindingsSession();
      stopListening();
      pendingConflict = null;
      setDialog(null, false);
      screenOpen = true;
      padConnected = probeController();
      setTab('keyboard');
      paintKeyboard();
      paintPs4();
      startPresencePoll();
    },
    close() {
      screenOpen = false;
      stopPresencePoll();
      stopListening();
      setDialog(null, false);
    },
    /**
     * Sync pad presence from the live GamepadManager poll.
     * @param {boolean} connected
     */
    setControllerConnected(connected) {
      padHintConnected = !!connected;
      refreshControllerAvailability();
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
