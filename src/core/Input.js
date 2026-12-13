const NEUTRAL = {
  accelerate: false,
  brake: false,
  reverse: false,
  left: false,
  right: false,
  handbrake: false,
};

export class Input {
  constructor() {
    this.keys = new Set();
    this.edges = new Set();
    this.held = new Set();
    this.latched = new Set();
    this.onKeyDown = (event) => {
      if (
        event.code === 'Space'
        || event.code.startsWith('Arrow')
        || event.code === 'Home'
        || event.code === 'Insert'
        || event.code === 'Delete'
        || event.code === 'F1'
        || event.code === 'F2'
        || event.code === 'F3'
      ) {
        event.preventDefault();
      }
      if (event.repeat) return;
      if (!this.keys.has(event.code)) this.edges.add(event.code);
      this.keys.add(event.code);
    };
    this.onKeyUp = (event) => {
      this.keys.delete(event.code);
    };
    this.onBlur = () => {
      this.keys.clear();
      this.held.clear();
    };

    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  down(code) {
    return this.keys.has(code) || this.held.has(code) || this.latched.has(code);
  }

  hold(code, active) {
    if (active) this.held.add(code);
    else this.held.delete(code);
  }

  toggleLatch(code) {
    if (this.latched.has(code)) this.latched.delete(code);
    else this.latched.add(code);
  }

  pulse(code) {
    this.edges.add(code);
  }

  releaseHolds() {
    this.held.clear();
  }

  consume(code) {
    const pressed = this.edges.has(code);
    this.edges.delete(code);
    return pressed;
  }

  read() {
    return {
      accelerate: this.down('KeyW'),
      brake: this.down('KeyS'),
      reverse: this.down('KeyX'),
      left: this.down('KeyA'),
      right: this.down('KeyD'),
      handbrake: this.down('Space'),
    };
  }
}

export { NEUTRAL };
