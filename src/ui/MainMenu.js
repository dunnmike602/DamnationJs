/**
 * Atmospheric main menu over the live Fort Sable scene.
 * Views: main | confirmNew | load | loadConfirm | loadDeleteConfirm | settings | settingsConfirm | optGameplay | optControls | optVideo | optAudio | optDebug
 */

import { AXIS, BUTTON } from '../input/bindings.js';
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
import { LandingBackdrop } from './LandingBackdrop.js';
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
 * Player district at save time (not the parked truck when on foot elsewhere).
 * @param {object} slot
 */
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

export class MainMenu {
  /**
   * @param {{
   *   onContinue: () => void,
   *   onNewGame: () => void,
   *   hasSave: () => boolean,
   *   listSaves: () => Array<object>,
   *   saveProblem?: () => string | null,
   *   onLoadSlot: (id: string) => boolean,
   *   onDeleteSlot: (id: string) => boolean,
   *   getGameSettings?: () => object,
   *   onRunSaveText?: (text: string) => { ok: boolean, message: string },
   * }} handlers
   */
  constructor(handlers) {
    this.onContinue = handlers.onContinue;
    this.onNewGame = handlers.onNewGame;
    this.hasSave = handlers.hasSave;
    this.listSaves = handlers.listSaves;
    this.saveProblem = handlers.saveProblem;
    this.onLoadSlot = handlers.onLoadSlot;
    this.onRunSaveText = handlers.onRunSaveText;
    this.onDeleteSlot = handlers.onDeleteSlot;
    this.getGameSettings = handlers.getGameSettings
      || (() => ({ ...DEFAULT_GAME_SETTINGS }));

    this.root = document.querySelector('#menu');
    paintSaveSlotLimit(this.root);
    this.backdrop = new LandingBackdrop(this.root);
    this.viewMain = document.querySelector('#menu-main');
    this.viewConfirm = document.querySelector('#menu-confirm-new');
    this.viewLoad = document.querySelector('#menu-load-view');
    this.viewLoadConfirm = document.querySelector('#menu-load-confirm-view');
    this.viewLoadDelete = document.querySelector('#menu-load-delete-view');
    this.viewSettings = document.querySelector('#menu-settings-view');
    this.viewSettingsConfirm = document.querySelector('#menu-settings-confirm-view');
    this.viewOptGameplay = document.querySelector('#menu-opt-gameplay-view');
    this.viewOptControls = document.querySelector('#menu-opt-controls-view');
    this.viewOptVideo = document.querySelector('#menu-opt-video-view');
    this.viewOptAudio = document.querySelector('#menu-opt-audio-view');
    this.viewOptDebug = document.querySelector('#menu-opt-debug-view');
    this.btnContinue = document.querySelector('#menu-continue');
    this.btnNew = document.querySelector('#menu-new');
    this.btnLoad = document.querySelector('#menu-load');
    this.btnSettings = document.querySelector('#menu-settings');
    this.btnConfirmYes = document.querySelector('#menu-confirm-new-yes');
    this.btnConfirmNo = document.querySelector('#menu-confirm-new-no');
    this.saveListEl = document.querySelector('#menu-save-list');
    this.saveEmptyEl = document.querySelector('#menu-save-empty');
    this.saveDetailEl = document.querySelector('#menu-save-detail');
    this.btnLoadAction = document.querySelector('#menu-load-confirm');
    this.btnDeleteAction = document.querySelector('#menu-load-delete');
    this.btnLoadBack = document.querySelector('#menu-load-back');
    this.loadConfirmCopy = document.querySelector('#menu-load-confirm-copy');
    this.btnLoadConfirmYes = document.querySelector('#menu-load-confirm-yes');
    this.btnLoadConfirmNo = document.querySelector('#menu-load-confirm-no');
    this.loadDeleteCopy = document.querySelector('#menu-load-delete-copy');
    this.btnLoadDeleteYes = document.querySelector('#menu-load-delete-yes');
    this.btnLoadDeleteNo = document.querySelector('#menu-load-delete-no');
    this.btnSettingsBack = document.querySelector('#menu-settings-back');
    this.btnSettingsSave = document.querySelector('#menu-settings-save');
    this.btnSettingsAbandon = document.querySelector('#menu-settings-abandon');
    this.btnOptGameplay = document.querySelector('#menu-opt-gameplay');
    this.btnOptControls = document.querySelector('#menu-opt-controls');
    this.btnOptVideo = document.querySelector('#menu-opt-video');
    this.btnOptAudio = document.querySelector('#menu-opt-audio');
    this.btnOptDebug = document.querySelector('#menu-opt-debug');
    this.btnOptGameplayBack = document.querySelector('#menu-opt-gameplay-back');
    this.btnOptVideoBack = document.querySelector('#menu-opt-video-back');
    this.btnOptAudioBack = document.querySelector('#menu-opt-audio-back');
    this.btnOptDebugBack = document.querySelector('#menu-opt-debug-back');
    this.controlsRoot = this.viewOptControls?.querySelector('[data-controls-root]') ?? null;

    if (
      !this.root
      || !this.viewMain
      || !this.viewConfirm
      || !this.viewLoad
      || !this.viewLoadConfirm
      || !this.viewLoadDelete
      || !this.viewSettings
      || !this.viewSettingsConfirm
      || !this.viewOptGameplay
      || !this.viewOptControls
      || !this.viewOptVideo
      || !this.viewOptAudio
      || !this.viewOptDebug
      || !this.btnContinue
      || !this.btnNew
      || !this.btnLoad
      || !this.btnSettings
      || !this.btnConfirmYes
      || !this.btnConfirmNo
      || !this.saveListEl
      || !this.saveEmptyEl
      || !this.saveDetailEl
      || !this.btnLoadAction
      || !this.btnDeleteAction
      || !this.btnLoadBack
      || !this.loadConfirmCopy
      || !this.btnLoadConfirmYes
      || !this.btnLoadConfirmNo
      || !this.loadDeleteCopy
      || !this.btnLoadDeleteYes
      || !this.btnLoadDeleteNo
      || !this.btnSettingsBack
      || !this.btnSettingsSave
      || !this.btnSettingsAbandon
      || !this.btnOptGameplay
      || !this.btnOptControls
      || !this.btnOptVideo
      || !this.btnOptAudio
      || !this.btnOptDebug
      || !this.btnOptGameplayBack
      || !this.btnOptVideoBack
      || !this.btnOptAudioBack
      || !this.btnOptDebugBack
      || !this.controlsRoot
    ) {
      throw new Error('Main menu is missing from the page.');
    }

    this.controlsScreen = bindControlsScreen(this.controlsRoot, {
      onReturn: () => this.setView('settings'),
    });

    /** @type {'main' | 'confirmNew' | 'load' | 'loadConfirm' | 'loadDeleteConfirm' | 'settings' | 'settingsConfirm' | 'optGameplay' | 'optControls' | 'optVideo' | 'optAudio' | 'optDebug'} */
    this.view = 'main';
    this.focusIndex = 0;
    this.visible = false;
    this.stickNavCooldown = 0;
    this.stickAudioCooldown = 0;
    this.prevCross = 0;
    this.prevCircle = 0;
    this.prevSquare = 0;
    this.prevDpadUp = 0;
    this.prevDpadDown = 0;
    this.prevDpadLeft = 0;
    this.prevDpadRight = 0;
    this.prevL1 = 0;
    this.prevR1 = 0;
    this.loadInFlight = false;
    this.lastLoadError = '';
    /** @type {Array<object>} */
    this.saves = [];
    this.selectedSaveIndex = 0;

    this.btnContinue.addEventListener('click', () => this.activateContinue());
    this.btnNew.addEventListener('click', () => this.activateNew());
    this.btnLoad.addEventListener('click', () => this.setView('load'));
    this.btnSettings.addEventListener('click', () => this.openSettings());
    this.btnConfirmYes.addEventListener('click', () => {
      this.hide();
      this.onNewGame?.();
    });
    this.btnConfirmNo.addEventListener('click', () => this.setView('main'));
    this.btnLoadBack.addEventListener('click', () => this.setView('main'));
    this.btnSettingsBack.addEventListener('click', () => this.requestLeaveSettings());
    this.btnSettingsSave.addEventListener('click', () => this.confirmSaveSettings());
    this.btnSettingsAbandon.addEventListener('click', () => this.confirmAbandonSettings());
    this.btnOptGameplay.addEventListener('click', () => this.openGameplay());
    this.btnOptControls.addEventListener('click', () => this.openControls());
    this.btnOptVideo.addEventListener('click', () => this.setView('optVideo'));
    this.btnOptAudio.addEventListener('click', () => this.setView('optAudio'));
    this.btnOptDebug.addEventListener('click', () => this.setView('optDebug'));
    this.btnOptGameplayBack.addEventListener('click', () => this.setView('settings'));
    this.btnOptVideoBack.addEventListener('click', () => this.setView('settings'));
    this.btnOptAudioBack.addEventListener('click', () => this.setView('settings'));
    this.btnOptDebugBack.addEventListener('click', () => this.setView('settings'));
    bindGameplaySettingsUi(this.viewOptGameplay.querySelector('[data-gameplay-root]'));
    this.btnLoadAction.addEventListener('click', () => this.openLoadConfirm());
    this.btnDeleteAction.addEventListener('click', () => this.openDeleteConfirm());
    this.btnLoadConfirmYes.addEventListener('click', () => this.confirmLoad());
    this.btnLoadConfirmNo.addEventListener('click', () => this.setView('load'));
    this.btnLoadDeleteYes.addEventListener('click', () => this.confirmDelete());
    this.btnLoadDeleteNo.addEventListener('click', () => this.setView('load'));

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
    bindAudioSettingsUi(this.viewOptAudio);
    bindVideoSettingsUi(this.viewOptVideo);
    bindDebugSettingsUi(this.viewOptDebug);
    bindDebugSaveUpload(this.viewOptDebug, (text) => this.runUploadedSave(text));
  }

  show() {
    this.visible = true;
    this.root.hidden = false;
    this.backdrop.start();
    this.loadInFlight = false;
    this.lastLoadError = '';
    this.refreshContinue();
    this.setView('main');
    this.stickNavCooldown = 0;
    this.stickAudioCooldown = 0;
    this.prevCross = 0;
    this.prevCircle = 0;
    this.prevSquare = 0;
    this.prevDpadUp = 0;
    this.prevDpadDown = 0;
    this.prevDpadLeft = 0;
    this.prevDpadRight = 0;
    this.prevL1 = 0;
    this.prevR1 = 0;
    // Buttons held when the menu opens (for example the Cross press that chose quit in the pause menu) must not count as new presses.
    this.primePadOnNextPoll = true;
    window.addEventListener('keydown', this.onKeyDown, true);
  }

  hide() {
    this.visible = false;
    this.backdrop.stop();
    this.root.hidden = true;
    window.removeEventListener('keydown', this.onKeyDown, true);
  }

  moveFocus(delta) {
    const buttons = this.currentButtons();
    if (!buttons.length) return;
    this.focusIndex = (this.focusIndex + delta + buttons.length) % buttons.length;
    if (this.view === 'load' && this.saves.length) {
      const actionCount = this.loadActionButtons().length;
      const listCount = this.saves.length;
      if (this.focusIndex < listCount) {
        this.selectSave(this.focusIndex);
      }
      // Keep selection when focus is on action buttons
      void actionCount;
    }
    this.syncFocus();
  }

  activateFocused() {
    const buttons = this.currentButtons();
    const active = buttons[this.focusIndex];
    if (!active) return;
    if (active.matches?.('input[type="range"]')) return;
    if (this.view === 'load' && active.classList?.contains('menu-save-row')) {
      this.openLoadConfirm();
      return;
    }
    active.click();
  }

  audioFocusables() {
    const controls = [...this.viewOptAudio.querySelectorAll('input[data-audio-bus], [data-audio-mute]')];
    return [...controls, this.btnOptAudioBack];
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

  /**
   * Left stick / D-pad navigate; Cross selects; Circle backs; Square deletes.
   * On Audio: left stick up/down moves selection; right stick left/right
   * raises or lowers the focused volume slider.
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
    const square = buttonValue(BUTTON.square);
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
      // Right stick left/right changes volume; D-pad left/right also works.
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
    if (square >= 0.5 && this.prevSquare < 0.5 && this.view === 'load') {
      input.setActiveDevice('gamepad');
      this.openDeleteConfirm();
    }

    this.prevCross = cross;
    this.prevCircle = circle;
    this.prevSquare = square;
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
    this.prevSquare = value(BUTTON.square);
    this.prevDpadUp = value(BUTTON.dpadUp);
    this.prevDpadDown = value(BUTTON.dpadDown);
    this.prevDpadLeft = value(BUTTON.dpadLeft);
    this.prevDpadRight = value(BUTTON.dpadRight);
    this.prevL1 = value(BUTTON.l1);
    this.prevR1 = value(BUTTON.r1);
  }

  openSettings() {
    beginSettingsSession();
    beginGameplaySettingsSession(this.getGameSettings?.());
    beginVideoSettingsSession();
    beginDebugSettingsSession();
    this.setView('settings');
  }

  openGameplay() {
    if (!hasGameplaySettingsSession()) beginGameplaySettingsSession(this.getGameSettings?.());
    this.setView('optGameplay');
  }

  openControls() {
    this.controlsScreen.open();
    this.setView('optControls');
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

  requestLeaveSettings() {
    if (!this.optionsDirty()) {
      endSettingsSession();
      endGameplaySettingsSession();
      endVideoSettingsSession();
      endDebugSettingsSession();
      this.setView('main');
      return;
    }
    this.setView('settingsConfirm');
  }

  confirmSaveSettings() {
    commitSettings();
    commitGameplaySettings();
    commitDebugSettings();
    void commitVideoSettings().then(() => {
      endSettingsSession();
      endGameplaySettingsSession();
      endVideoSettingsSession();
      endDebugSettingsSession();
      this.setView('main');
    });
  }

  confirmAbandonSettings() {
    abandonSettings();
    abandonGameplaySettings();
    abandonDebugSettings();
    void abandonVideoSettings().then(() => {
      endSettingsSession();
      endGameplaySettingsSession();
      endVideoSettingsSession();
      endDebugSettingsSession();
      this.setView('main');
    });
  }

  goBack() {
    if (this.view === 'loadConfirm' || this.view === 'loadDeleteConfirm') {
      this.setView('load');
      return;
    }
    if (this.view === 'settingsConfirm') {
      this.setView('settings');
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
      this.setView('settings');
      return;
    }
    if (this.view === 'settings') {
      this.requestLeaveSettings();
      return;
    }
    if (this.view !== 'main') this.setView('main');
  }

  refreshContinue() {
    const show = !!this.hasSave?.();
    this.btnContinue.hidden = !show;
  }

  setView(name) {
    this.view = name;
    this.viewMain.hidden = name !== 'main';
    this.viewConfirm.hidden = name !== 'confirmNew';
    this.viewLoad.hidden = name !== 'load';
    this.viewLoadConfirm.hidden = name !== 'loadConfirm';
    this.viewLoadDelete.hidden = name !== 'loadDeleteConfirm';
    this.viewSettings.hidden = name !== 'settings';
    this.viewSettingsConfirm.hidden = name !== 'settingsConfirm';
    this.viewOptGameplay.hidden = name !== 'optGameplay';
    this.viewOptControls.hidden = name !== 'optControls';
    this.viewOptVideo.hidden = name !== 'optVideo';
    this.viewOptAudio.hidden = name !== 'optAudio';
    this.viewOptDebug.hidden = name !== 'optDebug';

    if (name === 'load') {
      this.refreshSaveList();
      this.focusIndex = this.saves.length ? this.selectedSaveIndex : 0;
    } else {
      this.focusIndex = 0;
    }

    if (name !== 'optControls') this.controlsScreen.close();

    this.syncFocus();
    if (name === 'optVideo') refreshVideoSettingsUi();
    if (name === 'optDebug') refreshDebugSettingsUi();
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
    this.btnDeleteAction.hidden = empty;

    if (empty) {
      this.selectedSaveIndex = 0;
      this.saveDetailEl.textContent = '';
      if (this.lastLoadError) {
        const err = document.createElement('p');
        err.className = 'detail-error';
        err.textContent = this.lastLoadError;
        this.saveDetailEl.append(err);
      }
      return;
    }

    if (this.selectedSaveIndex >= this.saves.length) {
      this.selectedSaveIndex = 0;
    }

    this.saves.forEach((slot, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-save-row';
      if (slot.status === 'incompatible' || slot.status === 'corrupt') {
        btn.classList.add('is-incompatible');
      }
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
    const activeRow = rows[clamped];
    if (activeRow && typeof activeRow.scrollIntoView === 'function') {
      activeRow.scrollIntoView({ block: 'nearest' });
    }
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

    const canLoad = slot.status === 'valid';
    this.btnLoadAction.hidden = !canLoad;
    this.btnDeleteAction.hidden = false;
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

  openDeleteConfirm() {
    const slot = this.selectedSlot();
    if (!slot) return;
    const saved = formatDateTime(slot.savedAt);
    this.loadDeleteCopy.textContent = saved
      ? `Delete ${slot.name} (${saved})? This cannot be undone.`
      : `Delete ${slot.name}? This cannot be undone.`;
    this.setView('loadDeleteConfirm');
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
    if (!ok) {
      this.loadInFlight = false;
      this.lastLoadError = 'Load failed. The save may be damaged.';
      this.setView('load');
      return;
    }
    this.hide();
  }

  confirmDelete() {
    const slot = this.selectedSlot();
    if (!slot) {
      this.setView('load');
      return;
    }
    const ok = !!this.onDeleteSlot?.(slot.id);
    if (!ok) {
      this.lastLoadError = 'Delete failed.';
    } else {
      this.lastLoadError = '';
    }
    this.refreshContinue();
    this.setView('load');
  }

  loadActionButtons() {
    return [this.btnLoadAction, this.btnDeleteAction, this.btnLoadBack].filter((btn) => !btn.hidden);
  }

  currentButtons() {
    if (this.view === 'main') {
      return [this.btnContinue, this.btnNew, this.btnLoad, this.btnSettings].filter((btn) => !btn.hidden);
    }
    if (this.view === 'confirmNew') return [this.btnConfirmYes, this.btnConfirmNo];
    if (this.view === 'load') {
      const rows = [...this.saveListEl.querySelectorAll('.menu-save-row')];
      return [...rows, ...this.loadActionButtons()];
    }
    if (this.view === 'loadConfirm') return [this.btnLoadConfirmYes, this.btnLoadConfirmNo];
    if (this.view === 'loadDeleteConfirm') return [this.btnLoadDeleteYes, this.btnLoadDeleteNo];
    if (this.view === 'settings') {
      return [
        this.btnOptGameplay,
        this.btnOptControls,
        this.btnOptVideo,
        this.btnOptAudio,
        this.btnOptDebug,
        this.btnSettingsBack,
      ];
    }
    if (this.view === 'settingsConfirm') {
      return [this.btnSettingsSave, this.btnSettingsAbandon];
    }
    if (this.view === 'optGameplay') return this.gameplayFocusables();
    if (this.view === 'optControls') return this.controlsScreen.focusables();
    if (this.view === 'optVideo') return this.videoFocusables();
    if (this.view === 'optAudio') return this.audioFocusables();
    if (this.view === 'optDebug') return this.debugFocusables();
    return [];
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
    if (typeof active.focus === 'function') active.focus({ preventScroll: true });
  }

  handleKey(event) {
    if (!this.visible) return;
    const code = event.code;

    if (this.view === 'optControls' && this.controlsScreen.isListening()) {
      // ControlsScreen capture listeners own the key while remapping.
      return;
    }

    if (code === 'Escape') {
      event.preventDefault();
      this.goBack();
      return;
    }

    if (code === 'Delete' || (code === 'Backspace' && this.view === 'load')) {
      if (this.view === 'load') {
        event.preventDefault();
        this.openDeleteConfirm();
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

  activateContinue() {
    if (this.btnContinue.hidden) return;
    this.hide();
    this.onContinue?.();
  }

  activateNew() {
    this.hide();
    this.onNewGame?.();
  }
}
