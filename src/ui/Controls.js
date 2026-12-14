import { formatBindingLabel } from '../input/KeyBindings.js';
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
  KeyG: 'rightVehicle',
  KeyZ: 'cruise',
  KeyU: 'exitVehicle',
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

function shortKeyLabel(code) {
  const label = formatBindingLabel(code);
  return label.length <= 6 ? label : label.slice(0, 6);
}

function blockKeyActivate(button) {
  button.addEventListener('keydown', (event) => {
    if (event.code === 'Space' || event.code === 'Enter') event.preventDefault();
  });
}

export class Controls {
  constructor(input, actions) {
    this.input = input;
    this.actions = actions;
    this.blocked = actions.blocked ?? (() => false);
    this.root = document.querySelector('#touch-controls');
    this.panel = document.querySelector('#touch-panel');
    this.toggleHud = document.querySelector('#touch-toggle-hud');
    this.toggleControls = document.querySelector('#touch-toggle-controls');
    this.engine = document.querySelector('#touch-engine');
    this.lights = document.querySelector('#touch-lights');
    this.handbrake = document.querySelector('#touch-handbrake');
    this.upright = document.querySelector('#touch-upright');
    this.cruise = document.querySelector('#touch-cruise');
    this.moveLabel = document.querySelector('#touch-move-label');
    this.back = document.querySelector('#touch-back');
    this.pace = document.querySelector('#touch-pace');
    this.jump = document.querySelector('#touch-jump');
    this.reverse = document.querySelector('#touch-reverse');
    this.truckGroup = document.querySelector('#touch-truck');
    this.gunGroup = document.querySelector('#touch-gun');
    this.holds = this.panel ? [...this.panel.querySelectorAll('[data-hold]')] : [];
    if (!this.root || !this.panel || !this.toggleHud || !this.toggleControls || !this.engine || !this.lights || !this.handbrake || !this.upright || !this.cruise || !this.moveLabel || !this.back || !this.pace || !this.jump || !this.reverse || !this.truckGroup || !this.gunGroup) {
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
    this.bindLatch(this.handbrake, 'handbrakeJump');
    this.panel.querySelectorAll('[data-pulse]').forEach((button) => {
      this.bindPulse(button, button.dataset.pulse);
    });
    this.bindAction(this.engine, 'engine');
    this.bindAction(this.lights, 'lights');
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

  bindLatch(button, actionId) {
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      if (this.blocked()) return;
      this.input.toggleLatch(codeFor(actionId));
    });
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

  bindAction(button, name) {
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      this.actions[name]?.();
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

  /** @deprecated kept for callers that used the old combined toggle */
  setCollapsed(collapsed) {
    this.setChromeHidden(collapsed);
    this.setPanelHidden(collapsed);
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

  update(truck, player) {
    const onFoot = !!player?.active;
    const running = !!player?.running;
    this.syncToggleLabels();
    this.moveLabel.textContent = onFoot ? 'Player' : 'Drive';
    this.panel.querySelector('.touch-diamond')?.classList.toggle('on-foot', onFoot);
    this.truckGroup.hidden = onFoot;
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
    const handbrakeCode = codeFor('handbrakeJump');
    const parked = truck.unmanned ? truck.parkBrake : this.input.down(handbrakeCode);
    this.handbrake.classList.toggle('on', parked);
    this.setPadLabel(this.handbrake, parked ? 'Handbrake on' : 'Handbrake off', shortKeyLabel(handbrakeCode));
    this.handbrake.setAttribute('aria-pressed', parked ? 'true' : 'false');

    const cruise = truck.physics.cruise;
    const cruising = cruise != null;
    const cruiseMph = cruising ? Math.round(Math.abs(cruise) / 0.44704) : 0;
    this.cruise.classList.toggle('on', cruising);
    this.setPadLabel(this.cruise, cruising ? `Cruise ${cruiseMph}` : 'Cruise', shortKeyLabel(codeFor('cruise')));
    this.cruise.setAttribute('aria-pressed', cruising ? 'true' : 'false');

    const overturned = truck.physics.flipped;
    this.upright.classList.toggle('on', overturned);
    this.upright.setAttribute('aria-pressed', overturned ? 'true' : 'false');

    this.engine.classList.toggle('on', truck.engineOn);
    this.setPadLabel(this.engine, truck.engineOn ? 'Engine on' : 'Engine off', shortKeyLabel(codeFor('engine')));
    this.engine.setAttribute('aria-pressed', truck.engineOn ? 'true' : 'false');

    this.lights.classList.toggle('on', truck.headlightsOn);
    this.setPadLabel(this.lights, truck.headlightsOn ? 'Lights on' : 'Lights off', shortKeyLabel(codeFor('headlights')));
    this.lights.setAttribute('aria-pressed', truck.headlightsOn ? 'true' : 'false');
  }

  setPadLabel(button, label, key) {
    const keyEl = button.querySelector('.pad-key');
    button.textContent = label;
    if (!key) return;
    const mark = keyEl || document.createElement('span');
    mark.className = 'pad-key';
    mark.textContent = key;
    button.append(mark);
  }
}
