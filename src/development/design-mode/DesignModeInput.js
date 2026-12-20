import { DesignCameraMovement } from './DesignCameraMovement.js';

function isTextTarget(target) {
  return target?.matches?.('input, textarea, select, [contenteditable]:not([contenteditable=false])');
}

function stop(event, preventDefault = true) {
  if (preventDefault) event.preventDefault();
  event.stopImmediatePropagation();
}

// Install before the game registers any window capture handlers. The overlay is
// outside the gameplay input surface, including when that surface is letterboxed.
export class DesignModeInput {
  constructor(host = window) {
    this.host = host;
    this.blockedKeys = new Set();
    this.cameraMovement = new DesignCameraMovement();
    this.controller = new AbortController();
    const options = { capture: true, passive: false, signal: this.controller.signal };
    const inside = (event) => event.target?.nodeType && this.mode?.overlay?.root.contains(event.target);
    host.addEventListener('keydown', (event) => {
      if (event.code === 'Period' && !event.ctrlKey && !event.metaKey && !event.altKey
        && (this.mode?.active || (this.mode?.canEnter() && !isTextTarget(event.target)))) {
        stop(event);
        if (!event.repeat && !this.blockedKeys.has(event.code)) this.mode.toggle();
        this.blockedKeys.add(event.code);
      } else if (this.mode?.active || this.blockedKeys.has(event.code)) {
        const navigation = this.mode?.active && event.target === this.mode.overlay?.viewport
          && !event.ctrlKey && !event.metaKey && !event.altKey && this.cameraMovement.accepts(event.code);
        if (navigation && !event.repeat && !this.blockedKeys.has(event.code)) this.cameraMovement.press(event.code);
        this.blockedKeys.add(event.code);
        const handled = navigation || (this.mode?.active && this.mode.handleKey(event));
        stop(event, !inside(event) || !!handled);
      }
    }, options);
    host.addEventListener('keyup', (event) => {
      this.cameraMovement.release(event.code);
      if (this.blockedKeys.delete(event.code) || this.mode?.active) stop(event);
    }, options);
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel',
      'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchmove', 'touchend',
      'wheel', 'contextmenu']) {
      host.addEventListener(type, (event) => {
        if (this.mode?.active && !inside(event)) stop(event);
      }, options);
    }
    host.addEventListener('blur', () => {
      this.blockedKeys.clear();
      this.cameraMovement.clear();
      this.mode?.cancelPointer();
    }, options);
  }

  suspendHeldKeys(input) {
    for (const key of input.keys) this.blockedKeys.add(key);
  }

  dispose() {
    this.controller.abort();
    this.blockedKeys.clear();
    this.cameraMovement.clear();
  }
}
