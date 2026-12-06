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
    this.onKeyDown = (event) => {
      if (event.code === 'Space' || event.code.startsWith('Arrow')) {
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
    };

    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  down(code) {
    return this.keys.has(code);
  }

  consume(code) {
    const pressed = this.edges.has(code);
    this.edges.delete(code);
    return pressed;
  }

  read() {
    return {
      accelerate: this.down('KeyW') || this.down('ArrowUp'),
      brake: this.down('KeyS') || this.down('ArrowDown'),
      reverse: this.down('KeyX'),
      left: this.down('KeyA') || this.down('ArrowLeft'),
      right: this.down('KeyD') || this.down('ArrowRight'),
      handbrake: this.down('Space'),
    };
  }
}

export { NEUTRAL };
