/**
 * Modal in-game pause menu.
 * Views: main | save | options | optionsConfirm | optGameplay | optControls | optVideo | optAudio | optDebug | load | loadConfirm | quit
 */

import { AXIS, BUTTON } from '../input/bindings.js';
import { reportFatalError } from '../core/FatalError.js';
import { throwIfCrashTest } from '../core/crashTest.js';
import { applyDeadzone2D } from '../input/GamepadManager.js';
import { bindAudioSettingsUi } from '../audio/bindAudioSettingsUi.js';
import { bindVideoSettingsUi, refreshVideoSettingsUi } from '../systems/bindVideoSettingsUi.js';
import { bindDebugSettingsUi, refreshDebugSettingsUi } from '../systems/bindDebugSettingsUi.js';
import { bindDebugSaveUpload } from '../systems/bindDebugSaveUpload.js';
import {
  abandonSettings,
  beginSettingsSession,
  commitSettings,
  endSettingsSession,
  isSettingsDirty,
  setDraftBus,
} from '../audio/SettingsSession.js';
import {
  abandonGameplaySettings,
  beginGameplaySettingsSession,
  bindGameplaySettingsUi,
  commitGameplaySettings,
  endGameplaySettingsSession,
  hasGameplaySettingsSession,
  isGameplaySettingsDirty,
} from '../systems/GameplaySettingsSession.js';
import {
  abandonVideoSettings,
  beginVideoSettingsSession,
  commitVideoSettings,
  endVideoSettingsSession,
  isVideoSettingsDirty,
  VIDEO_CONTROL_SELECTOR,
} from '../systems/VideoSettingsSession.js';
import {
  abandonDebugSettings,
  beginDebugSettingsSession,
  commitDebugSettings,
  endDebugSettingsSession,
  isDebugSettingsDirty,
} from '../systems/DebugSettingsSession.js';
import { DEFAULT_GAME_SETTINGS } from '../systems/GameSettings.js';
import { bindControlsScreen } from './ControlsScreen.js';
import { districtById } from '../world/districts.js';
import { MAX_SAVE_SLOTS } from '../systems/SaveSystem.js';

const STICK_NAV_THRESHOLD = 0.45;
const STICK_NAV_REPEAT = 0.28;
const PAGE_JUMP = 5;

/**
 * @param {number | null | undefined} ms
 */
function formatDateTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  try {
    return new Date(ms).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}

/**
 * @param {object} slot
 */
/** Player district at save time (not the parked truck when on foot elsewhere). */
function locationLabel(slot) {
  const id = slot?.data?.districtId;
  if (typeof id !== 'string') return null;
  return districtById(id)?.name ?? null;
}

/** Show the save slot limit from the SaveSystem constant. */
function paintSaveSlotLimit(root) {
  if (!root) return;
  const text = `You can keep up to ${MAX_SAVE_SLOTS} saved games.`;
  for (const el of root.querySelectorAll('[data-save-slot-limit]')) {
    el.textContent = text;
  }
}

export class GameMenu {
  /**
   * @param {{
   *   onQuickSave: () => boolean,
   *   onNamedSave: (name: string) => boolean,
   *   onLoadSlot: (id: string) => boolean,
   *   onQuit: (quicksave: boolean) => void,
   *   listSaves: () => Array<object>,
   *   saveProblem?: () => string | null,
   *   getGameSettings?: () => object,
   *   onRunSaveText?: (text: string) => { ok: boolean, message: string },
   * }} handlers
   */
  constructor(handlers) {
    this.onQuickSave = handlers.onQuickSave;
    this.onNamedSave = handlers.onNamedSave;
    this.onLoadSlot = handlers.onLoadSlot;
    this.onRunSaveText = handlers.onRunSaveText;
    this.onQuit = handlers.onQuit;
    this.listSaves = handlers.listSaves;
    this.saveProblem = handlers.saveProblem;
    this.getGameSettings = handlers.getGameSettings
      || (() => ({ ...DEFAULT_GAME_SETTINGS }));

    this.root = document.querySelector('#game-menu');
    paintSaveSlotLimit(this.root);
    this.viewMain = document.querySelector('#game-menu-main');
    this.viewSave = document.querySelector('#game-menu-save-view');
    this.viewOptions = document.querySelector('#game-menu-options-view');
    this.viewOptionsConfirm = document.querySelector('#game-menu-options-confirm-view');
    this.viewOptGameplay = document.querySelector('#game-menu-opt-gameplay-view');
    this.viewOptControls = document.querySelector('#game-menu-opt-controls-view');
    this.viewOptVideo = document.querySelector('#game-menu-opt-video-view');
    this.viewOptAudio = document.querySelector('#game-menu-opt-audio-view');
    this.viewOptDebug = document.querySelector('#game-menu-opt-debug-view');
    this.viewLoad = document.querySelector('#game-menu-load-view');
    this.viewLoadConfirm = document.querySelector('#game-menu-load-confirm-view');
    this.viewQuit = document.querySelector('#game-menu-quit-view');

    this.btnQuickSave = document.querySelector('#game-menu-quicksave');
    this.btnSave = document.querySelector('#game-menu-save');
    this.btnLoad = document.querySelector('#game-menu-load');
    this.btnOptions = document.querySelector('#game-menu-options');
    this.btnCancel = document.querySelector('#game-menu-cancel');
    this.btnQuit = document.querySelector('#game-menu-quit');

    this.saveNameInput = document.querySelector('#game-menu-save-name');
    this.saveErrorEl = document.querySelector('#game-menu-save-error');
    this.btnSaveConfirm = document.querySelector('#game-menu-save-confirm');
    this.btnSaveCancel = document.querySelector('#game-menu-save-cancel');

    this.btnOptGameplay = document.querySelector('#game-menu-opt-gameplay');
    this.btnOptControls = document.querySelector('#game-menu-opt-controls');
    this.btnOptVideo = document.querySelector('#game-menu-opt-video');
    this.btnOptAudio = document.querySelector('#game-menu-opt-audio');
    this.btnOptDebug = document.querySelector('#game-menu-opt-debug');
    this.btnOptionsBack = document.querySelector('#game-menu-options-back');
    this.btnOptionsSave = document.querySelector('#game-menu-options-save');
    this.btnOptionsAbandon = document.querySelector('#game-menu-options-abandon');
    this.btnOptGameplayBack = document.querySelector('#game-menu-opt-gameplay-back');
    this.btnOptVideoBack = document.querySelector('#game-menu-opt-video-back');
    this.btnOptAudioBack = document.querySelector('#game-menu-opt-audio-back');
    this.btnOptDebugBack = document.querySelector('#game-menu-opt-debug-back');
    this.controlsRoot = this.viewOptControls?.querySelector('[data-controls-root]') ?? null;

    this.saveListEl = document.querySelector('#game-menu-save-list');
    this.saveEmptyEl = document.querySelector('#game-menu-save-empty');
    this.saveDetailEl = document.querySelector('#game-menu-save-detail');
    this.btnLoadAction = document.querySelector('#game-menu-load-confirm');
    this.btnLoadBack = document.querySelector('#game-menu-load-back');
    this.loadConfirmCopy = document.querySelector('#game-menu-load-confirm-copy');
    this.btnLoadConfirmYes = document.querySelector('#game-menu-load-confirm-yes');
    this.btnLoadConfirmNo = document.querySelector('#game-menu-load-confirm-no');

    this.btnQuitSave = document.querySelector('#game-menu-quit-save');
    this.btnQuitNoSave = document.querySelector('#game-menu-quit-nosave');
    this.btnQuitCancel = document.querySelector('#game-menu-quit-cancel');

    if (
      !this.root
      || !this.viewMain
      || !this.viewSave
      || !this.viewOptions
      || !this.viewOptionsConfirm
      || !this.viewOptGameplay
      || !this.viewOptControls
      || !this.viewOptVideo
      || !this.viewOptAudio
      || !this.viewOptDebug
      || !this.viewLoad
      || !this.viewLoadConfirm
      || !this.viewQuit
      || !this.btnQuickSave
      || !this.btnSave
      || !this.btnLoad
      || !this.btnOptions
      || !this.btnCancel
      || !this.btnQuit
      || !this.saveNameInput
      || !this.saveErrorEl
      || !this.btnSaveConfirm
      || !this.btnSaveCancel
      || !this.btnOptGameplay
      || !this.btnOptControls
      || !this.btnOptVideo
      || !this.btnOptAudio
      || !this.btnOptDebug
      || !this.btnOptionsBack
      || !this.btnOptionsSave
      || !this.btnOptionsAbandon
      || !this.btnOptGameplayBack
      || !this.btnOptVideoBack
      || !this.btnOptAudioBack
      || !this.btnOptDebugBack
      || !this.controlsRoot
      || !this.saveListEl
      || !this.saveEmptyEl
      || !this.saveDetailEl
      || !this.btnLoadAction
      || !this.btnLoadBack
      || !this.loadConfirmCopy
      || !this.btnLoadConfirmYes
      || !this.btnLoadConfirmNo
      || !this.btnQuitSave
      || !this.btnQuitNoSave
      || !this.btnQuitCancel
    ) {
      throw new Error('Game menu is missing from the page.');
    }

    this.controlsScreen = bindControlsScreen(this.controlsRoot, {
      onReturn: () => this.setView('options'),
    });

    /** @type {'main' | 'save' | 'options' | 'optionsConfirm' | 'optGameplay' | 'optControls' | 'optVideo' | 'optAudio' | 'optDebug' | 'load' | 'loadConfirm' | 'quit'} */
    this.view = 'main';
    this.visible = false;
    this.focusIndex = 0;
    this.stickNavCooldown = 0;
    this.stickAudioCooldown = 0;
    this.prevCross = 0;
    this.prevCircle = 0;
    this.prevDpadUp = 0;
    this.prevDpadDown = 0;
    this.prevDpadLeft = 0;
    this.prevDpadRight = 0;
    this.prevL1 = 0;
    this.prevR1 = 0;
    this.loadInFlight = false;
    this.saveInFlight = false;
    this.lastLoadError = '';
    /** @type {Array<object>} */
    this.saves = [];
    this.selectedSaveIndex = 0;
    /** @type {(() => void) | null} */
    this.onDismiss = null;

    this.btnQuickSave.addEventListener('click', () => this.doQuickSave());
    this.btnSave.addEventListener('click', () => {
      // Test trigger for the failure dialog. It acts only when the address holds `?crashtest`.
      throwIfCrashTest('the Save button');
      this.setView('save');
    });
    this.btnLoad.addEventListener('click', () => this.setView('load'));
    this.btnOptions.addEventListener('click', () => this.openOptions());
    this.btnCancel.addEventListener('click', () => this.dismiss());
    this.btnQuit.addEventListener('click', () => this.setView('quit'));

    this.btnSaveConfirm.addEventListener('click', () => this.confirmNamedSave());
    this.btnSaveCancel.addEventListener('click', () => this.setView('main'));
    this.saveNameInput.addEventListener('keydown', (event) => {
      if (event.code === 'Enter') {
        event.preventDefault();
        this.confirmNamedSave();
      }
    });

    this.btnOptGameplay.addEventListener('click', () => this.openGameplay());
    this.btnOptControls.addEventListener('click', () => this.openControls());
    this.btnOptVideo.addEventListener('click', () => this.setView('optVideo'));
    this.btnOptAudio.addEventListener('click', () => this.setView('optAudio'));
    this.btnOptDebug.addEventListener('click', () => this.setView('optDebug'));
    this.btnOptionsBack.addEventListener('click', () => this.requestLeaveOptions());
    this.btnOptionsSave.addEventListener('click', () => this.confirmSaveOptions());
    this.btnOptionsAbandon.addEventListener('click', () => this.confirmAbandonOptions());
    this.btnOptGameplayBack.addEventListener('click', () => this.setView('options'));
    this.btnOptVideoBack.addEventListener('click', () => this.setView('options'));
    this.btnOptAudioBack.addEventListener('click', () => this.setView('options'));
    this.btnOptDebugBack.addEventListener('click', () => this.setView('options'));
    bindGameplaySettingsUi(this.viewOptGameplay.querySelector('[data-gameplay-root]'));

    this.btnLoadBack.addEventListener('click', () => this.setView('main'));
    this.btnLoadAction.addEventListener('click', () => this.openLoadConfirm());
    this.btnLoadConfirmYes.addEventListener('click', () => this.confirmLoad());
    this.btnLoadConfirmNo.addEventListener('click', () => this.setView('load'));

    this.btnQuitSave.addEventListener('click', () => this.confirmQuit(true));
    this.btnQuitNoSave.addEventListener('click', () => this.confirmQuit(false));
    this.btnQuitCancel.addEventListener('click', () => this.setView('main'));

    this.saveListEl.addEventListener('click', (event) => {
      const row = event.target?.closest?.('.menu-save-row');
      if (!row) return;
      const index = Number(row.dataset.index);
      if (!Number.isFinite(index)) return;
      this.selectSave(index);
      this.focusIndex = index;
      this.syncFocus();
    });

    this.saveListEl.addEventListener('dblclick', (event) => {
      const row = event.target?.closest?.('.menu-save-row');
      if (!row) return;
      const index = Number(row.dataset.index);
      if (!Number.isFinite(index)) return;
      this.selectSave(index);
      this.openLoadConfirm();
    });

    this.onKeyDown = (event) => this.handleKey(event);
    this.leaveOptionsDismiss = false;
    bindAudioSettingsUi(this.viewOptAudio);
    bindVideoSettingsUi(this.viewOptVideo);
    bindDebugSettingsUi(this.viewOptDebug);
    bindDebugSaveUpload(this.viewOptDebug, (text) => this.runUploadedSave(text));
  }

  /**
   * @param {() => void} [onDismiss]
   */
  show(onDismiss) {
    this.visible = true;
    this.root.hidden = false;
    this.onDismiss = typeof onDismiss === 'function' ? onDismiss : null;
    this.loadInFlight = false;
    this.saveInFlight = false;
    this.lastLoadError = '';
    this.stickNavCooldown = 0;
    this.stickAudioCooldown = 0;
    this.prevCross = 0;
    this.prevCircle = 0;
    this.prevDpadUp = 0;
    this.prevDpadDown = 0;
    this.prevDpadLeft = 0;
    this.prevDpadRight = 0;
    this.prevL1 = 0;
    this.prevR1 = 0;
    // Buttons held when the menu opens must not count as new presses.
    this.primePadOnNextPoll = true;
    this.setView('main');
    window.addEventListener('keydown', this.onKeyDown, true);
  }

  hide() {
    this.visible = false;
    this.root.hidden = true;
    this.onDismiss = null;
    this.controlsScreen?.close();
    window.removeEventListener('keydown', this.onKeyDown, true);
  }

  openControls() {
    this.controlsScreen.open();
    this.setView('optControls');
  }

  openGameplay() {
    if (!hasGameplaySettingsSession()) beginGameplaySettingsSession(this.getGameSettings?.());
    this.setView('optGameplay');
  }

  /**
   * Debug option: run the text of an uploaded save file. The menu closes when the save runs.
   * @param {string} text
   * @returns {{ ok: boolean, message: string }}
   */
  runUploadedSave(text) {
    if (this.optionsDirty()) {
      return { ok: false, message: 'Save or abandon your option changes first. Then run the save.' };
    }
    const result = this.onRunSaveText?.(text) ?? { ok: false, message: 'Running a save is not available.' };
    if (!result.ok) return result;
    endSettingsSession();
    endGameplaySettingsSession();
    endVideoSettingsSession();
    endDebugSettingsSession();
    this.hide();
    return result;
  }

  optionsDirty() {
    return isSettingsDirty()
      || isGameplaySettingsDirty()
      || isVideoSettingsDirty()
      || isDebugSettingsDirty();
  }

  dismiss() {
    if (this.view === 'optControls') {
      this.controlsScreen.handleEscape();
      return;
    }
    if (
      this.view === 'options'
      || this.view === 'optionsConfirm'
      || this.view === 'optGameplay'
      || this.view === 'optVideo'
      || this.view === 'optAudio'
      || this.view === 'optDebug'
    ) {
      this.requestLeaveOptions({ dismissAfter: true });
      return;
    }
    endSettingsSession();
    endGameplaySettingsSession();
    endVideoSettingsSession();
    endDebugSettingsSession();
    const cb = this.onDismiss;
    this.hide();
    cb?.();
  }

  openOptions() {
    beginSettingsSession();
    beginGameplaySettingsSession(this.getGameSettings?.());
    beginVideoSettingsSession();
    beginDebugSettingsSession();
    this.setView('options');
  }

  /**
   * @param {{ dismissAfter?: boolean }} [opts]
   */
  requestLeaveOptions(opts = {}) {
    this.leaveOptionsDismiss = !!opts.dismissAfter;
    if (!this.optionsDirty()) {
      endSettingsSession();
      endGameplaySettingsSession();
      endVideoSettingsSession();
      endDebugSettingsSession();
      if (this.leaveOptionsDismiss) {
        this.leaveOptionsDismiss = false;
        const cb = this.onDismiss;
        this.hide();
        cb?.();
        return;
      }
      this.setView('main');
      return;
    }
    this.setView('optionsConfirm');
  }

  confirmSaveOptions() {
    commitSettings();
    commitGameplaySettings();
    commitDebugSettings();
    void commitVideoSettings().then(() => {
      endSettingsSession();
      endGameplaySettingsSession();
      endVideoSettingsSession();
      endDebugSettingsSession();
      const dismissAfter = this.leaveOptionsDismiss;
      this.leaveOptionsDismiss = false;
      if (dismissAfter) {
        const cb = this.onDismiss;
        this.hide();
        cb?.();
        return;
      }
      this.setView('main');
    });
  }

  confirmAbandonOptions() {
    abandonSettings();
    abandonGameplaySettings();
    abandonDebugSettings();
    void abandonVideoSettings().then(() => {
      endSettingsSession();
      endGameplaySettingsSession();
      endVideoSettingsSession();
      endDebugSettingsSession();
      const dismissAfter = this.leaveOptionsDismiss;
      this.leaveOptionsDismiss = false;
      if (dismissAfter) {
        const cb = this.onDismiss;
        this.hide();
        cb?.();
        return;
      }
      this.setView('main');
    });
  }

  doQuickSave() {
    const ok = !!this.onQuickSave?.();
    if (!ok) this.lastLoadError = 'Quicksave failed.';
  }

  confirmNamedSave() {
    if (this.saveInFlight) return;
    const name = this.saveNameInput.value.trim();
    if (!name) {
      this.saveErrorEl.textContent = 'Enter a save name.';
      this.saveNameInput.focus();
      return;
    }
    this.saveInFlight = true;
    this.saveErrorEl.textContent = '';
    let ok = false;
    try {
      ok = !!this.onNamedSave?.(name);
    } catch (error) {
      // A thrown error is a fatal failure. A save that returns false is a normal failure.
      this.saveInFlight = false;
      reportFatalError(error, 'named save');
      return;
    }
    this.saveInFlight = false;
    if (!ok) {
      this.saveErrorEl.textContent = 'Save failed.';
      return;
    }
    this.saveNameInput.value = '';
    this.setView('main');
  }

  confirmQuit(quicksave) {
    this.hide();
    this.onQuit?.(!!quicksave);
  }

  setView(name) {
    this.view = name;
    this.viewMain.hidden = name !== 'main';
    this.viewSave.hidden = name !== 'save';
    this.viewOptions.hidden = name !== 'options';
    this.viewOptionsConfirm.hidden = name !== 'optionsConfirm';
    this.viewOptGameplay.hidden = name !== 'optGameplay';
    this.viewOptControls.hidden = name !== 'optControls';
    this.viewOptVideo.hidden = name !== 'optVideo';
    this.viewOptAudio.hidden = name !== 'optAudio';
    this.viewOptDebug.hidden = name !== 'optDebug';
    this.viewLoad.hidden = name !== 'load';
    this.viewLoadConfirm.hidden = name !== 'loadConfirm';
    this.viewQuit.hidden = name !== 'quit';

    if (name === 'load') {
      this.refreshSaveList();
      this.focusIndex = this.saves.length ? this.selectedSaveIndex : 0;
    } else if (name === 'save') {
      this.saveErrorEl.textContent = '';
      if (!this.saveNameInput.value.trim()) {
        const stamp = new Date().toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
        this.saveNameInput.value = `Save ${stamp}`;
      }
      this.focusIndex = 0;
    } else {
      this.focusIndex = 0;
    }

    if (name !== 'optControls') this.controlsScreen.close();

    this.syncFocus();
    if (name === 'optVideo') refreshVideoSettingsUi();
    if (name === 'optDebug') refreshDebugSettingsUi();
    if (name === 'save') {
      this.saveNameInput.focus();
      this.saveNameInput.select();
    }
  }

  goBack() {
    if (this.view === 'main') {
      this.dismiss();
      return;
    }
    if (this.view === 'loadConfirm') {
      this.setView('load');
      return;
    }
    if (this.view === 'optionsConfirm') {
      this.leaveOptionsDismiss = false;
      this.setView('options');
      return;
    }
    if (this.view === 'optControls') {
      this.controlsScreen.handleEscape();
      return;
    }
    if (
      this.view === 'optGameplay'
      || this.view === 'optVideo'
      || this.view === 'optAudio'
      || this.view === 'optDebug'
    ) {
      this.setView('options');
      return;
    }
    if (this.view === 'options') {
      this.requestLeaveOptions();
      return;
    }
    this.setView('main');
  }

  moveFocus(delta) {
    const buttons = this.currentButtons();
    if (!buttons.length) return;
    this.focusIndex = (this.focusIndex + delta + buttons.length) % buttons.length;
    if (this.view === 'load' && this.saves.length && this.focusIndex < this.saves.length) {
      this.selectSave(this.focusIndex);
    }
    this.syncFocus();
  }

  audioFocusables() {
    const controls = [...this.viewOptAudio.querySelectorAll('input[data-audio-bus], [data-audio-mute]')];
    return [...controls, this.btnOptAudioBack];
  }

  gameplayFocusables() {
    const root = this.viewOptGameplay.querySelector('[data-gameplay-root]');
    const units = root ? [...root.querySelectorAll('[data-unit-system]')] : [];
    return [...units, this.btnOptGameplayBack].filter(Boolean);
  }

  videoFocusables() {
    const toggles = [
      ...this.viewOptVideo.querySelectorAll(VIDEO_CONTROL_SELECTOR),
    ];
    return [...toggles, this.btnOptVideoBack].filter(Boolean);
  }

  debugFocusables() {
    const toggles = [
      ...this.viewOptDebug.querySelectorAll(
        '[data-debug-perf-stats], [data-debug-show-colliders], [data-debug-show-nav-grid], [data-debug-show-region-borders], [data-debug-upload]',
      ),
    ];
    return [...toggles, this.btnOptDebugBack].filter(Boolean);
  }

  /**
   * @param {HTMLInputElement} slider
   * @param {number} deltaPercent
   */
  nudgeAudioSlider(slider, deltaPercent) {
    const bus = slider?.dataset?.audioBus;
    if (!bus) return;
    const current = Number(slider.value);
    if (!Number.isFinite(current)) return;
    const next = Math.min(100, Math.max(0, Math.round(current + deltaPercent)));
    setDraftBus(bus, next / 100);
  }

  activateFocused() {
    const buttons = this.currentButtons();
    const active = buttons[this.focusIndex];
    if (!active) return;
    if (active.matches?.('input[type="range"]')) return;
    if (this.view === 'save' && active === this.saveNameInput) {
      this.confirmNamedSave();
      return;
    }
    if (this.view === 'load' && active.classList?.contains('menu-save-row')) {
      this.openLoadConfirm();
      return;
    }
    active.click();
  }

  /**
   * @param {import('../core/Input.js').Input} input
   * @param {number} dt
   */
  pollGamepad(input, dt) {
    if (!this.visible || !input?.gamepad) return;
    const padWasAwake = !!input.gamepad.awake;
    const pad = input.gamepad.getPad();
    this.controlsScreen?.setControllerConnected?.(!!pad || !!input.gamepad.connected);
    // Controls remapper is keyboard/mouse only; pad is used only while capturing a binding.
    if (this.view === 'optControls') {
      this.capturePadPrev(pad);
      return;
    }
    if (!pad) return;
    if (this.primePadOnNextPoll) {
      this.primePadOnNextPoll = false;
      // A browser shows the pad only after its first button press. That press is a real press, so it must count.
      if (padWasAwake) {
        this.capturePadPrev(pad);
        return;
      }
    }

    const leftDeadzone = input.gamepad.settings?.leftDeadzone ?? 0.15;
    const rightDeadzone = input.gamepad.settings?.rightDeadzone ?? 0.12;
    const left = applyDeadzone2D(
      pad.axes?.[AXIS.leftX] ?? 0,
      pad.axes?.[AXIS.leftY] ?? 0,
      leftDeadzone,
    );
    const right = applyDeadzone2D(
      pad.axes?.[AXIS.rightX] ?? 0,
      pad.axes?.[AXIS.rightY] ?? 0,
      rightDeadzone,
    );

    const buttonValue = (index) => {
      const button = pad.buttons?.[index];
      if (!button) return 0;
      if (typeof button === 'object') {
        if (typeof button.value === 'number') return button.value;
        return button.pressed ? 1 : 0;
      }
      return button ? 1 : 0;
    };

    const cross = buttonValue(BUTTON.cross);
    const circle = buttonValue(BUTTON.circle);
    const dpadUp = buttonValue(BUTTON.dpadUp);
    const dpadDown = buttonValue(BUTTON.dpadDown);
    const dpadLeft = buttonValue(BUTTON.dpadLeft);
    const dpadRight = buttonValue(BUTTON.dpadRight);
    const l1 = buttonValue(BUTTON.l1);
    const r1 = buttonValue(BUTTON.r1);

    this.stickNavCooldown = Math.max(0, this.stickNavCooldown - dt);
    this.stickAudioCooldown = Math.max(0, (this.stickAudioCooldown || 0) - dt);

    const focused = this.currentButtons()[this.focusIndex];
    const onAudioSlider = this.view === 'optAudio' && focused?.matches?.('input[type="range"]');

    let nav = 0;
    let audioNudge = 0;

    // Left stick up/down + D-pad up/down move selection.
    if (left.y > STICK_NAV_THRESHOLD) nav = 1;
    else if (left.y < -STICK_NAV_THRESHOLD) nav = -1;
    if (dpadDown >= 0.5 && this.prevDpadDown < 0.5) nav = 1;
    else if (dpadUp >= 0.5 && this.prevDpadUp < 0.5) nav = -1;

    if (onAudioSlider) {
      if (right.x > STICK_NAV_THRESHOLD) audioNudge = 5;
      else if (right.x < -STICK_NAV_THRESHOLD) audioNudge = -5;
      if (dpadRight >= 0.5 && this.prevDpadRight < 0.5) audioNudge = 5;
      else if (dpadLeft >= 0.5 && this.prevDpadLeft < 0.5) audioNudge = -5;
    }

    if (this.view === 'load') {
      if (r1 >= 0.5 && this.prevR1 < 0.5) nav = PAGE_JUMP;
      else if (l1 >= 0.5 && this.prevL1 < 0.5) nav = -PAGE_JUMP;
    }

    if (nav !== 0 && this.stickNavCooldown <= 0) {
      this.moveFocus(nav);
      this.stickNavCooldown = STICK_NAV_REPEAT;
      input.setActiveDevice('gamepad');
    }
    if (audioNudge !== 0 && this.stickAudioCooldown <= 0) {
      this.nudgeAudioSlider(focused, audioNudge);
      this.stickAudioCooldown = STICK_NAV_REPEAT;
      input.setActiveDevice('gamepad');
    }
    if (Math.abs(left.y) < STICK_NAV_THRESHOLD * 0.5 && dpadUp < 0.5 && dpadDown < 0.5) {
      this.stickNavCooldown = 0;
    }
    if (
      Math.abs(right.x) < STICK_NAV_THRESHOLD * 0.5
      && dpadLeft < 0.5
      && dpadRight < 0.5
    ) {
      this.stickAudioCooldown = 0;
    }

    if (cross >= 0.5 && this.prevCross < 0.5) {
      input.setActiveDevice('gamepad');
      this.activateFocused();
    }
    if (circle >= 0.5 && this.prevCircle < 0.5) {
      input.setActiveDevice('gamepad');
      this.goBack();
    }

    this.prevCross = cross;
    this.prevCircle = circle;
    this.prevDpadUp = dpadUp;
    this.prevDpadDown = dpadDown;
    this.prevDpadLeft = dpadLeft;
    this.prevDpadRight = dpadRight;
    this.prevL1 = l1;
    this.prevR1 = r1;
  }

  /**
   * Keep edge baselines current while Controls ignores pad UI actions.
   * @param {Gamepad | null | undefined} pad
   */
  capturePadPrev(pad) {
    if (!pad) return;
    const value = (index) => {
      const button = pad.buttons?.[index];
      if (!button) return 0;
      if (typeof button === 'object') {
        if (typeof button.value === 'number') return button.value;
        return button.pressed ? 1 : 0;
      }
      return button ? 1 : 0;
    };
    this.prevCross = value(BUTTON.cross);
    this.prevCircle = value(BUTTON.circle);
    this.prevDpadUp = value(BUTTON.dpadUp);
    this.prevDpadDown = value(BUTTON.dpadDown);
    this.prevDpadLeft = value(BUTTON.dpadLeft);
    this.prevDpadRight = value(BUTTON.dpadRight);
    this.prevL1 = value(BUTTON.l1);
    this.prevR1 = value(BUTTON.r1);
  }

  refreshSaveList() {
    this.saves = typeof this.listSaves === 'function' ? this.listSaves() : [];
    this.saveListEl.replaceChildren();
    const empty = this.saves.length === 0;
    this.saveEmptyDefault ??= this.saveEmptyEl.textContent;
    this.saveEmptyEl.textContent = (empty && this.saveProblem?.()) || this.saveEmptyDefault;
    this.saveEmptyEl.hidden = !empty;
    this.saveListEl.hidden = empty;
    this.btnLoadAction.hidden = empty;

    if (empty) {
      this.selectedSaveIndex = 0;
      this.saveDetailEl.textContent = '';
      return;
    }

    if (this.selectedSaveIndex >= this.saves.length) this.selectedSaveIndex = 0;

    this.saves.forEach((slot, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-save-row';
      if (slot.status !== 'valid') btn.classList.add('is-incompatible');
      btn.dataset.index = String(index);
      btn.dataset.id = slot.id;
      btn.setAttribute('role', 'option');

      // A row shows the name, the date and the location of the save, and nothing else.
      const name = document.createElement('span');
      name.className = 'save-row-name';
      name.textContent = slot.name || 'Saved Game';

      const when = document.createElement('span');
      when.className = 'save-row-meta';
      when.textContent = formatDateTime(slot.savedAt) ?? 'Date unknown';

      const where = document.createElement('span');
      where.className = 'save-row-meta';
      where.textContent = `Location: ${locationLabel(slot) ?? 'Unknown'}`;

      btn.append(name, when, where);
      this.saveListEl.append(btn);
    });

    this.selectSave(this.selectedSaveIndex);
  }

  selectSave(index) {
    if (!this.saves.length) return;
    const clamped = ((index % this.saves.length) + this.saves.length) % this.saves.length;
    this.selectedSaveIndex = clamped;
    const rows = this.saveListEl.querySelectorAll('.menu-save-row');
    rows.forEach((row, i) => {
      row.classList.toggle('is-selected', i === clamped);
      row.setAttribute('aria-selected', i === clamped ? 'true' : 'false');
    });
    rows[clamped]?.scrollIntoView?.({ block: 'nearest' });
    this.renderSaveDetail();
  }

  selectedSlot() {
    return this.saves[this.selectedSaveIndex] ?? null;
  }

  renderSaveDetail() {
    const slot = this.selectedSlot();
    this.saveDetailEl.replaceChildren();
    if (!slot) return;

    // The list rows hold the save details. This area shows only a load error.
    if (this.lastLoadError) {
      const err = document.createElement('p');
      err.className = 'detail-error';
      err.textContent = this.lastLoadError;
      this.saveDetailEl.append(err);
    }

    this.btnLoadAction.hidden = slot.status !== 'valid';
  }

  openLoadConfirm() {
    const slot = this.selectedSlot();
    if (!slot || slot.status !== 'valid' || this.loadInFlight) return;
    const saved = formatDateTime(slot.savedAt);
    this.loadConfirmCopy.textContent = saved
      ? `${slot.name} — ${saved}`
      : `${slot.name} — Date unknown`;
    this.setView('loadConfirm');
  }

  confirmLoad() {
    if (this.loadInFlight) return;
    const slot = this.selectedSlot();
    if (!slot || slot.status !== 'valid') {
      this.lastLoadError = 'Unable to load this save.';
      this.setView('load');
      return;
    }
    this.loadInFlight = true;
    this.lastLoadError = '';
    let ok = false;
    try {
      ok = !!this.onLoadSlot?.(slot.id);
    } catch {
      ok = false;
    }
    this.loadInFlight = false;
    if (!ok) {
      this.lastLoadError = 'Load failed. The save may be damaged.';
      this.setView('load');
      return;
    }
    this.hide();
  }

  loadActionButtons() {
    return [this.btnLoadAction, this.btnLoadBack].filter((btn) => !btn.hidden);
  }

  currentButtons() {
    if (this.view === 'main') {
      return [
        this.btnQuickSave,
        this.btnSave,
        this.btnLoad,
        this.btnOptions,
        this.btnCancel,
        this.btnQuit,
      ];
    }
    if (this.view === 'save') return [this.saveNameInput, this.btnSaveConfirm, this.btnSaveCancel];
    if (this.view === 'options') {
      return [
        this.btnOptGameplay,
        this.btnOptControls,
        this.btnOptVideo,
        this.btnOptAudio,
        this.btnOptDebug,
        this.btnOptionsBack,
      ];
    }
    if (this.view === 'optionsConfirm') {
      return [this.btnOptionsSave, this.btnOptionsAbandon];
    }
    if (this.view === 'optGameplay') return this.gameplayFocusables();
    if (this.view === 'optControls') return this.controlsScreen.focusables();
    if (this.view === 'optVideo') return this.videoFocusables();
    if (this.view === 'optAudio') return this.audioFocusables();
    if (this.view === 'optDebug') return this.debugFocusables();
    if (this.view === 'load') {
      const rows = [...this.saveListEl.querySelectorAll('.menu-save-row')];
      return [...rows, ...this.loadActionButtons()];
    }
    if (this.view === 'loadConfirm') return [this.btnLoadConfirmYes, this.btnLoadConfirmNo];
    if (this.view === 'quit') return [this.btnQuitSave, this.btnQuitNoSave, this.btnQuitCancel];
    return [];
  }

  syncFocus() {
    const buttons = this.currentButtons();
    if (!buttons.length) return;
    this.focusIndex = ((this.focusIndex % buttons.length) + buttons.length) % buttons.length;
    for (const btn of buttons) {
      if (btn.closest?.('.unit-toggle')) {
        btn.classList.remove('is-menu-focus');
      } else {
        btn.classList.remove('is-active');
      }
    }
    const active = buttons[this.focusIndex];
    if (!active) return;
    if (active.closest?.('.unit-toggle')) {
      active.classList.add('is-menu-focus');
      if (this.view === 'optVideo') refreshVideoSettingsUi();
      if (this.view === 'optDebug') refreshDebugSettingsUi();
    } else {
      active.classList.add('is-active');
    }
    // Keycaps live in a scroll pane; focusing them fights mouse hover and flickers the list.
    if (active.classList?.contains('keycap')) return;
    active.focus?.({ preventScroll: true });
  }

  handleKey(event) {
    if (!this.visible) return;
    const code = event.code;
    const typing = document.activeElement === this.saveNameInput;

    if (this.view === 'optControls' && this.controlsScreen.isListening()) {
      return;
    }

    if (code === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.goBack();
      return;
    }

    if (typing) {
      if (code === 'Tab') {
        event.preventDefault();
        const delta = event.shiftKey ? -1 : 1;
        this.moveFocus(delta);
      }
      return;
    }

    if (code === 'ArrowDown' || code === 'ArrowUp' || code === 'Tab') {
      event.preventDefault();
      const delta = code === 'ArrowUp' || (code === 'Tab' && event.shiftKey) ? -1 : 1;
      this.moveFocus(delta);
      return;
    }
    if (code === 'Enter' || code === 'Space') {
      event.preventDefault();
      this.activateFocused();
    }
  }
}
