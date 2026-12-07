function blockKeyActivate(button) {
  button.addEventListener('keydown', (event) => {
    if (event.code === 'Space' || event.code === 'Enter') event.preventDefault();
  });
}

export class Controls {
  constructor(input, actions) {
    this.input = input;
    this.actions = actions;
    this.root = document.querySelector('#touch-controls');
    this.panel = document.querySelector('#touch-panel');
    this.toggle = document.querySelector('#touch-toggle');
    this.engine = document.querySelector('#touch-engine');
    this.lights = document.querySelector('#touch-lights');
    this.handbrake = document.querySelector('#touch-handbrake');
    this.holds = this.panel ? [...this.panel.querySelectorAll('[data-hold]')] : [];
    if (!this.root || !this.panel || !this.toggle || !this.engine || !this.lights || !this.handbrake) {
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
    const fire = this.panel.querySelector('[data-pulse]');
    if (fire) this.bindPulse(fire, fire.dataset.pulse);
    this.bindAction(this.engine, 'engine');
    this.bindAction(this.lights, 'lights');
  }

  bindHold(button, code) {
    const press = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.blur();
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

  update(truck) {
    for (const button of this.holds) {
      button.classList.toggle('on', this.input.down(button.dataset.hold));
    }
    const parked = this.input.down('Space');
    this.handbrake.classList.toggle('on', parked);
    this.handbrake.textContent = parked ? 'Handbrake on' : 'Handbrake off';
    this.handbrake.setAttribute('aria-pressed', parked ? 'true' : 'false');

    this.engine.classList.toggle('on', truck.engineOn);
    this.engine.textContent = truck.engineOn ? 'Engine on' : 'Engine off';
    this.engine.setAttribute('aria-pressed', truck.engineOn ? 'true' : 'false');

    this.lights.classList.toggle('on', truck.headlightsOn);
    this.lights.textContent = truck.headlightsOn ? 'Lights on' : 'Lights off';
    this.lights.setAttribute('aria-pressed', truck.headlightsOn ? 'true' : 'false');
  }
}
