import { codeFor } from '../input/KeyBindingsRuntime.js';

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

function resolveTouchCode(defaultCode) {
  const actionId = TOUCH_CODE_TO_ACTION[defaultCode];
  return actionId ? codeFor(actionId) : defaultCode;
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
    this.syncToggleLabels();
  }

  bindHold(button, defaultCode) {
    const press = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      if (this.blocked() && !button.closest('.touch-diamond')) return;
      const code = resolveTouchCode(defaultCode);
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
      this.input.pulse(resolveTouchCode(defaultCode));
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
    if (reverseKey) {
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
      const code = resolveTouchCode(button.dataset.hold);
      button.classList.toggle('on', this.input.down(code));
    }
  }
}
