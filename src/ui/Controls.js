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
    this.toggle = document.querySelector('#touch-toggle');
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
    if (!this.root || !this.panel || !this.toggle || !this.engine || !this.lights || !this.handbrake || !this.upright || !this.cruise || !this.moveLabel || !this.back || !this.pace || !this.jump || !this.reverse || !this.truckGroup || !this.gunGroup) {
      throw new Error('Touch controls are missing from the page.');
    }

    this.pointers = new Map();
    this.collapsed = false;

    this.root.addEventListener('contextmenu', (event) => event.preventDefault());
    this.toggle.addEventListener('click', () => {
      this.toggle.blur();
      this.setCollapsed(!this.collapsed);
    });

    this.holds.forEach((button) => this.bindHold(button, button.dataset.hold));
    this.bindLatch(this.handbrake, 'Space');
    this.panel.querySelectorAll('[data-pulse]').forEach((button) => {
      this.bindPulse(button, button.dataset.pulse);
    });
    this.bindAction(this.engine, 'engine');
    this.bindAction(this.lights, 'lights');
  }

  bindHold(button, code) {
    const press = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      if (this.blocked() && !button.closest('.touch-diamond')) return;
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is unavailable for this event.
      }
      let ids = this.pointers.get(code);
      if (!ids) {
        ids = new Set();
        this.pointers.set(code, ids);
      }
      ids.add(event.pointerId);
      this.input.hold(code, true);
    };
    const release = (event) => {
      const ids = this.pointers.get(code);
      if (!ids?.has(event.pointerId)) return;
      ids.delete(event.pointerId);
      if (ids.size === 0) this.input.hold(code, false);
    };
    button.addEventListener('pointerdown', press);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    blockKeyActivate(button);
  }

  bindLatch(button, code) {
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      if (this.blocked()) return;
      this.input.toggleLatch(code);
    });
    blockKeyActivate(button);
  }

  bindPulse(button, code) {
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
      this.input.pulse(code);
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

  setCollapsed(collapsed) {
    this.collapsed = collapsed;
    this.panel.hidden = collapsed;
    this.toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    this.toggle.textContent = collapsed ? 'Controls' : 'Hide';
    if (collapsed) this.releasePointers();
  }

  releasePointers() {
    this.pointers.clear();
    this.input.releaseHolds();
  }

  show() {
    this.root.hidden = false;
  }

  hide() {
    this.releasePointers();
    this.root.hidden = true;
  }

  update(truck, player) {
    const onFoot = !!player?.active;
    const running = !!player?.running;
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
      button.classList.toggle('on', this.input.down(button.dataset.hold));
    }
    const parked = truck.unmanned ? truck.parkBrake : this.input.down('Space');
    this.handbrake.classList.toggle('on', parked);
    this.setPadLabel(this.handbrake, parked ? 'Handbrake on' : 'Handbrake off', 'Space');
    this.handbrake.setAttribute('aria-pressed', parked ? 'true' : 'false');

    const cruise = truck.physics.cruise;
    const cruising = cruise != null;
    const cruiseMph = cruising ? Math.round(Math.abs(cruise) / 0.44704) : 0;
    this.cruise.classList.toggle('on', cruising);
    this.setPadLabel(this.cruise, cruising ? `Cruise ${cruiseMph}` : 'Cruise', 'Z');
    this.cruise.setAttribute('aria-pressed', cruising ? 'true' : 'false');

    const overturned = truck.physics.flipped;
    this.upright.classList.toggle('on', overturned);
    this.upright.setAttribute('aria-pressed', overturned ? 'true' : 'false');

    this.engine.classList.toggle('on', truck.engineOn);
    this.setPadLabel(this.engine, truck.engineOn ? 'Engine on' : 'Engine off', 'I');
    this.engine.setAttribute('aria-pressed', truck.engineOn ? 'true' : 'false');

    this.lights.classList.toggle('on', truck.headlightsOn);
    this.setPadLabel(this.lights, truck.headlightsOn ? 'Lights on' : 'Lights off', 'L');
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
