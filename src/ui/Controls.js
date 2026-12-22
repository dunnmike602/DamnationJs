import { formatBindingLabel } from '../input/KeyBindings.js';
import { codeFor } from '../input/KeyBindingsRuntime.js';
import { padCodeFor } from '../input/PadBindingsRuntime.js';

/** Controller symbols for the on-screen control pad. Names such as "Circle" are omitted. */
const PAD_SYMBOLS = Object.freeze({
  PadCross: '✕',
  PadCircle: '○',
  PadSquare: '□',
  PadTriangle: '△',
  PadL1: 'L1',
  PadR1: 'R1',
  PadL2: 'L2',
  PadR2: 'R2',
  PadL3: 'L3',
  PadR3: 'R3',
  PadShare: 'SHARE',
  PadOptions: 'OPTIONS',
  PadTouchpad: 'TOUCH PAD',
  PadPs: 'PS',
});

const LEFT_STICK_ICON = '<svg class="pad-symbol" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="7" r="5.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="7" r="2.2" fill="currentColor"/><path d="M8 12.5v2.5M5.5 15h5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const DPAD_ICON = '<svg class="pad-symbol" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 1h4v5h5v4h-5v5H6v-5H1V6h5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';

function controllerSymbol(actionId) {
  const code = padCodeFor(actionId);
  if (!code) return '—';
  return PAD_SYMBOLS[code] || code.replace(/^Pad/, '').toUpperCase();
}

/** Touch overlay defaults → action ids (unique per pad control). */
const TOUCH_CODE_TO_ACTION = Object.freeze({
  KeyW: 'moveForward',
  KeyS: 'brake',
  KeyA: 'steerLeft',
  KeyD: 'steerRight',
  KeyX: 'reverse',
  KeyR: 'togglePace',
  Space: 'handbrakeJump',
  KeyF: 'fireWeapon',
  ArrowUp: 'aimUp',
  ArrowDown: 'aimDown',
  ArrowLeft: 'aimLeft',
  ArrowRight: 'aimRight',
});

const FOOT_TOUCH_CODE_TO_ACTION = Object.freeze({
  KeyW: 'footForward',
  KeyS: 'footBackward',
  KeyA: 'footLeft',
  KeyD: 'footRight',
  KeyX: 'footBackward',
  KeyR: 'togglePace',
  Space: 'handbrakeJump',
});

function resolveTouchCode(defaultCode, onFoot = false) {
  const actionId = (onFoot && FOOT_TOUCH_CODE_TO_ACTION[defaultCode])
    || TOUCH_CODE_TO_ACTION[defaultCode];
  return actionId ? codeFor(actionId) : defaultCode;
}

function touchKeyLabel(actionId, fallback) {
  const code = codeFor(actionId);
  return code ? formatBindingLabel(code) : fallback;
}

function blockKeyActivate(button) {
  button.addEventListener('keydown', (event) => {
    if (event.code === 'Space' || event.code === 'Enter') event.preventDefault();
  });
}

export class Controls {
  constructor(input, { blocked = () => false } = {}) {
    this.input = input;
    this.blocked = blocked;
    this.root = document.querySelector('#touch-controls');
    this.panel = document.querySelector('#touch-panel');
    this.toggleHud = document.querySelector('#touch-toggle-hud');
    this.toggleControls = document.querySelector('#touch-toggle-controls');
    this.moveLabel = document.querySelector('#touch-move-label');
    this.back = document.querySelector('#touch-back');
    this.pace = document.querySelector('#touch-pace');
    this.jump = document.querySelector('#touch-jump');
    this.reverse = document.querySelector('#touch-reverse');
    this.gunGroup = document.querySelector('#touch-gun');
    this.holds = this.panel ? [...this.panel.querySelectorAll('[data-hold]')] : [];
    if (!this.root || !this.panel || !this.toggleHud || !this.toggleControls || !this.moveLabel || !this.back || !this.pace || !this.jump || !this.reverse || !this.gunGroup) {
      throw new Error('Touch controls are missing from the page.');
    }

    this.pointers = new Map();
    /** Control panel only (not the full chrome). */
    this.panelHidden = false;
    /** Full HUD / chrome overlays. */
    this.chromeHidden = false;

    this.root.addEventListener('contextmenu', (event) => event.preventDefault());
    this.toggleHud.addEventListener('click', () => {
      this.toggleHud.blur();
      this.setChromeHidden(!this.chromeHidden);
    });
    this.toggleControls.addEventListener('click', () => {
      this.toggleControls.blur();
      this.setPanelHidden(!this.panelHidden);
    });

    this.holds.forEach((button) => this.bindHold(button, button.dataset.hold));
    this.panel.querySelectorAll('[data-pulse]').forEach((button) => {
      this.bindPulse(button, button.dataset.pulse);
    });
    this.keyboardKeys = new Map(
      [...this.panel.querySelectorAll('.pad-key')].map((key) => [key, key.textContent]),
    );
    this.onFoot = false;
    for (const button of this.gunGroup.querySelectorAll('[data-hold^="Arrow"]')) {
      const key = document.createElement('span');
      key.className = 'pad-key pad-controller-key';
      key.hidden = true;
      button.append(key);
    }
    this.syncToggleLabels();
  }

  bindHold(button, defaultCode) {
    const press = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      if (this.blocked() && !button.closest('.touch-diamond')) return;
      const code = resolveTouchCode(defaultCode, this.onFoot);
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is unavailable for this event.
      }
      let ids = this.pointers.get(event.pointerId);
      if (ids) this.input.hold(ids, false);
      this.pointers.set(event.pointerId, code);
      this.input.hold(code, true);
    };
    const release = (event) => {
      const code = this.pointers.get(event.pointerId);
      if (!code) return;
      this.pointers.delete(event.pointerId);
      this.input.hold(code, false);
    };
    button.addEventListener('pointerdown', press);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    blockKeyActivate(button);
  }

  bindPulse(button, defaultCode) {
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      this.input.pulse(resolveTouchCode(defaultCode, this.onFoot));
    });
    blockKeyActivate(button);
  }

  syncToggleLabels() {
    this.toggleHud.textContent = 'HUD';
    this.toggleControls.textContent = 'CONTROL';
    this.toggleHud.setAttribute('aria-pressed', this.chromeHidden ? 'false' : 'true');
    this.toggleControls.setAttribute('aria-pressed', this.panelHidden ? 'false' : 'true');
    this.toggleControls.setAttribute('aria-expanded', this.panelHidden ? 'false' : 'true');
  }

  setChromeHidden(hidden) {
    this.chromeHidden = !!hidden;
    document.body.classList.toggle('chrome-hidden', this.chromeHidden);
    if (this.chromeHidden) {
      // Hiding HUD also hides the control panel; CONTROL can show it again alone.
      this.setPanelHidden(true);
      this.releasePointers();
    }
    this.syncToggleLabels();
  }

  setPanelHidden(hidden) {
    this.panelHidden = !!hidden;
    this.panel.hidden = this.panelHidden;
    if (this.panelHidden) this.releasePointers();
    this.syncToggleLabels();
  }

  releasePointers() {
    for (const code of this.pointers.values()) this.input.hold(code, false);
    this.pointers.clear();
    this.input.releaseHolds();
  }

  show() {
    this.root.hidden = false;
    document.body.classList.toggle('chrome-hidden', this.chromeHidden);
    this.panel.hidden = this.panelHidden;
    this.syncToggleLabels();
  }

  hide() {
    this.releasePointers();
    this.root.hidden = true;
    document.body.classList.remove('chrome-hidden');
  }

  update(player) {
    const onFoot = !!player?.active;
    this.onFoot = onFoot;
    const running = !!player?.running;
    this.syncToggleLabels();
    this.moveLabel.textContent = onFoot ? 'Player' : 'Drive';
    this.panel.querySelector('.touch-diamond')?.classList.toggle('on-foot', onFoot);
    this.gunGroup.hidden = onFoot;
    this.back.hidden = onFoot;
    this.pace.hidden = !onFoot;
    this.jump.hidden = !onFoot;
    this.reverse.setAttribute('aria-label', onFoot ? 'Back' : 'Reverse');
    const reverseKey = this.reverse.querySelector('.pad-key');
    if (reverseKey && this.input.activeDevice !== 'gamepad') {
      reverseKey.textContent = onFoot
        ? (reverseKey.dataset.footKey || 'S')
        : (reverseKey.dataset.driveKey || 'X');
    }
    this.pace.classList.toggle('on', running);
    const paceKey = this.pace.querySelector('.pad-key');
    this.pace.textContent = running ? 'Run' : 'Walk';
    if (paceKey) {
      paceKey.textContent = 'R';
      this.pace.append(paceKey);
    }
    this.pace.setAttribute('aria-pressed', running ? 'true' : 'false');

    for (const button of this.holds) {
      const code = resolveTouchCode(button.dataset.hold, onFoot);
      button.classList.toggle('on', this.input.down(code));
    }
    this.syncAssignmentLabels(onFoot);
  }

  /** Show controller assignments while the controller is the active device. */
  syncAssignmentLabels(onFoot) {
    const gamepad = this.input.activeDevice === 'gamepad';
    this.root.classList.toggle('controller-assignments', gamepad);

    const setText = (key, text) => {
      if (key && key.textContent !== text) key.textContent = text;
    };
    const setIcon = (key, icon, label) => {
      if (!key) return;
      if (key.dataset.icon !== icon || !key.querySelector('svg')) {
        key.innerHTML = icon;
        key.dataset.icon = icon;
      }
      key.setAttribute('aria-label', label);
    };

    const movement = this.panel.querySelector('.touch-group .touch-diamond');
    for (const selector of ['.forward', '.left', '.right', '.reverse']) {
      const key = movement?.querySelector(`${selector} .pad-key`);
      if (!key) continue;
      if (gamepad) {
        setIcon(key, LEFT_STICK_ICON, 'Left stick');
      } else {
        delete key.dataset.icon;
        key.removeAttribute('aria-label');
        if (key === this.reverse.querySelector('.pad-key')) {
          setText(key, touchKeyLabel(onFoot ? 'footBackward' : 'reverse', onFoot ? 'S' : 'X'));
        } else if (key === movement.querySelector('.forward .pad-key')) {
          setText(key, touchKeyLabel(onFoot ? 'footForward' : 'moveForward', 'W'));
        } else if (key === movement.querySelector('.left .pad-key')) {
          setText(key, touchKeyLabel(onFoot ? 'footLeft' : 'steerLeft', 'A'));
        } else if (key === movement.querySelector('.right .pad-key')) {
          setText(key, touchKeyLabel(onFoot ? 'footRight' : 'steerRight', 'D'));
        } else {
          setText(key, this.keyboardKeys.get(key) || '');
        }
      }
    }

    const brakeKey = this.back.querySelector('.pad-key');
    if (gamepad) setText(brakeKey, controllerSymbol('padAimBrake'));
    else {
      delete brakeKey?.dataset.icon;
      setText(brakeKey, touchKeyLabel('brake', 'S'));
    }

    const paceKey = this.pace.querySelector('.pad-key');
    setText(paceKey, gamepad ? controllerSymbol('padTogglePace') : touchKeyLabel('togglePace', 'R'));

    const jumpKey = this.jump.querySelector('.pad-key');
    setText(jumpKey, gamepad ? controllerSymbol('padJump') : touchKeyLabel('handbrakeJump', 'SPACE'));

    const fireKey = this.gunGroup.querySelector('.fire .pad-key');
    setText(fireKey, gamepad ? controllerSymbol('padFire') : (this.keyboardKeys.get(fireKey) || 'F'));

    for (const key of this.gunGroup.querySelectorAll('.pad-controller-key')) {
      key.hidden = !gamepad;
      if (gamepad) setIcon(key, DPAD_ICON, 'D-pad');
    }
  }
}
