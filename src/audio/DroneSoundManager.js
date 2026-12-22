import * as THREE from 'three';
import { audioMixer, isGameAudioHeld } from './AudioMixer.js';

const BASE = import.meta.env.BASE_URL;

/** Project files live in public/sounds/Effects. Vite serves them under the app base. */
export const DRONE1_SOUND_URLS = Object.freeze({
  start: `${BASE}sounds/Effects/drone1start.mp3`,
  loop: `${BASE}sounds/Effects/drone1.mp3`,
  land: `${BASE}sounds/Effects/drone1land.mp3`,
});

const FADE_IN_SECONDS = 1.25;
const FADE_OUT_SECONDS = 0.4;
const REF_DISTANCE = 12;
const ROLLOFF = 1.15;
const MAX_DISTANCE = 280;

function clamp01(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

function audioContextAvailable() {
  return typeof globalThis.AudioContext === 'function'
    || typeof globalThis.webkitAudioContext === 'function';
}

function stopSound(sound) {
  if (!sound) return;
  try {
    if (sound.isPlaying) sound.stop();
  } catch {
    /* Already stopped. */
  }
}

function applyGain(sound, value) {
  if (!sound) return;
  const level = clamp01(value);
  if (sound.gain?.gain) {
    sound.gain.gain.value = level;
    return;
  }
  sound.setVolume?.(level);
}

/**
 * Positional propeller audio for one drone.
 * Uses the existing scene camera and animation loop. Safe to construct when Web Audio is missing.
 */
export class DroneSoundManager {
  /**
   * @param {{
   *   drone: import('three').Object3D,
   *   camera?: import('three').Camera | null,
   *   urls?: { start: string, loop: string, land: string },
   *   listener?: import('three').AudioListener,
   *   loader?: { load: Function },
   *   sounds?: { start: object, loop: object, land: object },
   *   target?: EventTarget | null,
   * }} options
   */
  constructor(options) {
    this.drone = options.drone;
    this.urls = options.urls ?? DRONE1_SOUND_URLS;
    this.volume = 1;
    this.phase = 'idle';
    this.fade = 0;
    this.ready = false;
    this.disposed = false;
    this.suspended = false;
    this.pendingStart = false;
    this.camera = null;
    this._unbindUnlock = null;
    this._unsubscribeMixer = null;
    this._loadErrors = [];

    const injected = !!(options.listener && options.sounds);
    this.available = injected || audioContextAvailable();
    if (!this.available) {
      this.listener = null;
      this.loader = null;
      this.startSound = null;
      this.loopSound = null;
      this.landSound = null;
      return;
    }

    this.listener = options.listener ?? new THREE.AudioListener();
    this.loader = options.loader ?? new THREE.AudioLoader();
    this.startSound = options.sounds?.start ?? this.createSound();
    this.loopSound = options.sounds?.loop ?? this.createSound();
    this.landSound = options.sounds?.land ?? this.createSound();

    this.configureSound(this.startSound, false);
    this.configureSound(this.loopSound, true);
    this.configureSound(this.landSound, false);
    this.drone?.add?.(this.startSound);
    this.drone?.add?.(this.loopSound);
    this.drone?.add?.(this.landSound);

    this.startSound.onEnded = () => this.handleEnded('start');
    this.landSound.onEnded = () => this.handleEnded('land');

    if (options.camera) this.attachCamera(options.camera);
    this.bindUnlock(options.target ?? (typeof window !== 'undefined' ? window : null));
    this.bindMixer();
  }

  createSound() {
    const sound = new THREE.PositionalAudio(this.listener);
    return sound;
  }

  configureSound(sound, loop) {
    sound.setLoop?.(loop);
    sound.setRefDistance?.(REF_DISTANCE);
    sound.setRolloffFactor?.(ROLLOFF);
    sound.setDistanceModel?.('inverse');
    sound.setMaxDistance?.(MAX_DISTANCE);
    applyGain(sound, 0);
  }

  bindMixer() {
    const apply = (settings) => {
      if (!this.listener?.setMasterVolume || this.disposed) return;
      const level = settings?.muted ? 0 : clamp01(settings?.master ?? 1) * clamp01(settings?.effects ?? 1);
      this.listener.setMasterVolume(level);
    };
    apply(audioMixer.settings);
    this._unsubscribeMixer = audioMixer.subscribe(apply);
  }

  /**
   * Keep the listener on the camera that is currently rendering.
   * @param {import('three').Object3D | null | undefined} camera
   */
  attachCamera(camera) {
    if (this.disposed || !this.listener || !camera) return;
    if (this.listener.parent === camera) {
      this.camera = camera;
      return;
    }
    this.listener.parent?.remove?.(this.listener);
    camera.add?.(this.listener);
    this.camera = camera;
  }

  /** Resume the Three.js audio context after a real click or key press. */
  bindUnlock(target) {
    this._unbindUnlock?.();
    this._unbindUnlock = null;
    if (!target?.addEventListener || !this.listener) return;
    const unlock = (event) => {
      if (event && event.isTrusted === false) return;
      this.unlock();
    };
    const events = ['click', 'keydown'];
    for (const type of events) target.addEventListener(type, unlock, true);
    this._unbindUnlock = () => {
      for (const type of events) target.removeEventListener(type, unlock, true);
    };
  }

  unlock() {
    if (isGameAudioHeld()) return;
    const context = this.listener?.context;
    if (!context || context.state === 'running' || context.state === 'closed') {
      this.flushPending();
      return;
    }
    const resume = context.resume?.();
    if (resume && typeof resume.then === 'function') {
      resume.then(() => this.flushPending()).catch((error) => {
        console.warn('Drone audio could not be unlocked.', error);
      });
      return;
    }
    this.flushPending();
  }

  contextRunning() {
    const state = this.listener?.context?.state;
    return !state || state === 'running';
  }

  flushPending() {
    if (this.disposed || !this.pendingStart) return;
    if (!this.contextRunning()) return;
    this.pendingStart = false;
    this.beginStart();
  }

  /**
   * Load the three propeller clips. Failures are logged and leave that clip silent.
   * @returns {Promise<void>}
   */
  load() {
    if (!this.available || this.disposed) return Promise.resolve();
    const jobs = [
      ['start', this.startSound, this.urls.start],
      ['loop', this.loopSound, this.urls.loop],
      ['land', this.landSound, this.urls.land],
    ];
    return Promise.all(jobs.map(([kind, sound, url]) => this.loadOne(kind, sound, url))).then(() => {
      if (this.disposed) return;
      this.ready = true;
      if (this.pendingStart) this.flushPending();
    });
  }

  loadOne(kind, sound, url) {
    return new Promise((resolve) => {
      if (!this.loader?.load) {
        resolve();
        return;
      }
      try {
        this.loader.load(
          url,
          (buffer) => {
            if (!this.disposed) sound.setBuffer?.(buffer);
            resolve();
          },
          undefined,
          (error) => {
            this._loadErrors.push({ kind, url, error });
            console.warn(`Drone sound failed to load: ${url}`, error);
            resolve();
          },
        );
      } catch (error) {
        this._loadErrors.push({ kind, url, error });
        console.warn(`Drone sound failed to load: ${url}`, error);
        resolve();
      }
    });
  }

  /** Start the propeller sequence. Repeated calls while starting or flying are ignored. */
  startDrone() {
    if (this.disposed || !this.available) return;
    if (this.phase === 'starting' || this.phase === 'flying' || this.phase === 'landing') return;
    this.suspended = false;
    if (!this.ready || !this.contextRunning()) {
      this.pendingStart = true;
      return;
    }
    this.beginStart();
  }

  beginStart() {
    if (this.disposed || this.phase === 'starting' || this.phase === 'flying') return;
    if (this.phase === 'landing') return;
    this.pendingStart = false;
    stopSound(this.landSound);
    stopSound(this.loopSound);
    this.phase = 'starting';
    this.fade = 0;
    applyGain(this.loopSound, 0);
    if (this.startSound?.buffer) {
      applyGain(this.startSound, this.volume);
      try {
        this.startSound.play?.();
      } catch (error) {
        console.warn('Drone start sound could not play.', error);
        this.beginLoop();
      }
      return;
    }
    this.beginLoop();
  }

  beginLoop() {
    if (this.disposed || this.phase === 'landing') return;
    this.phase = 'flying';
    this.fade = 0;
    if (!this.loopSound?.buffer) return;
    this.loopSound.setLoop?.(true);
    applyGain(this.loopSound, 0);
    if (this.loopSound.isPlaying) return;
    try {
      this.loopSound.play?.();
    } catch (error) {
      console.warn('Drone propeller sound could not play.', error);
    }
  }

  /** Fade the loop out, then play the landing clip once. */
  landDrone() {
    if (this.disposed || !this.available) return;
    if (this.phase === 'idle' || this.phase === 'landing') return;
    this.pendingStart = false;
    this.suspended = false;
    if (this.phase === 'starting') {
      stopSound(this.startSound);
      this.finishLandingCue();
      return;
    }
    this.phase = 'landing';
    if (!this.loopSound?.isPlaying) {
      this.finishLandingCue();
    }
  }

  finishLandingCue() {
    stopSound(this.loopSound);
    applyGain(this.loopSound, 0);
    this.fade = 0;
    this.phase = 'landing';
    if (!this.landSound?.buffer || !this.contextRunning()) {
      this.handleEnded('land');
      return;
    }
    if (this.landSound.isPlaying) return;
    applyGain(this.landSound, this.volume);
    try {
      this.landSound.play?.();
    } catch (error) {
      console.warn('Drone landing sound could not play.', error);
      this.handleEnded('land');
    }
  }

  handleEnded(kind) {
    if (this.disposed) return;
    if (kind === 'start') {
      if (this.startSound) {
        this.startSound.isPlaying = false;
      }
      if (this.phase === 'starting') this.beginLoop();
      return;
    }
    if (kind === 'land') {
      if (this.landSound) this.landSound.isPlaying = false;
      if (this.phase === 'landing') this.phase = 'idle';
    }
  }

  /**
   * Follow the drone's propeller state without changing its flight code.
   * @param {boolean} started
   * @param {number} dt
   * @param {boolean} [audible]
   */
  syncProps(started, dt, audible = true) {
    if (this.disposed) return;
    if (!audible) {
      this.suspendFlight();
      return;
    }
    if (this.suspended) {
      this.suspended = false;
      if (started) this.resumeLoop();
    }
    if (started) this.startDrone();
    else this.landDrone();
    this.update(dt);
  }

  /** Silence playback while the menu freezes the drone, without a landing cue. */
  suspendFlight() {
    if (this.disposed || this.suspended) return;
    if (this.phase === 'idle' && !this.pendingStart) {
      this.suspended = true;
      return;
    }
    this.suspended = true;
    this.pendingStart = false;
    stopSound(this.startSound);
    stopSound(this.loopSound);
    stopSound(this.landSound);
    this.phase = 'idle';
    this.fade = 0;
  }

  resumeLoop() {
    if (this.disposed || !this.ready) {
      this.pendingStart = true;
      return;
    }
    if (!this.contextRunning()) {
      this.pendingStart = true;
      this.phase = 'idle';
      return;
    }
    stopSound(this.startSound);
    stopSound(this.landSound);
    this.phase = 'flying';
    this.fade = 1;
    if (!this.loopSound?.buffer || this.loopSound.isPlaying) {
      applyGain(this.loopSound, this.volume);
      return;
    }
    this.loopSound.setLoop?.(true);
    applyGain(this.loopSound, this.volume);
    try {
      this.loopSound.play?.();
    } catch (error) {
      console.warn('Drone propeller sound could not resume.', error);
    }
  }

  /**
   * Advance fades on the existing game frame.
   * @param {number} dt
   */
  update(dt) {
    if (this.disposed || !this.available) return;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (this.phase === 'flying' && this.loopSound?.isPlaying) {
      this.fade = Math.min(1, this.fade + step / FADE_IN_SECONDS);
      applyGain(this.loopSound, this.volume * this.fade);
      return;
    }
    if (this.phase === 'landing' && this.loopSound?.isPlaying) {
      this.fade = Math.max(0, this.fade - step / FADE_OUT_SECONDS);
      applyGain(this.loopSound, this.volume * this.fade);
      if (this.fade <= 0) this.finishLandingCue();
    }
  }

  /**
   * @param {number} volume 0–1
   */
  setVolume(volume) {
    this.volume = clamp01(volume);
    if (this.phase === 'starting') applyGain(this.startSound, this.volume);
    if (this.phase === 'flying') applyGain(this.loopSound, this.volume * this.fade);
    if (this.phase === 'landing' && this.landSound?.isPlaying) applyGain(this.landSound, this.volume);
    if (this.phase === 'landing' && this.loopSound?.isPlaying) {
      applyGain(this.loopSound, this.volume * this.fade);
    }
  }

  /** Stop playback, detach the listener, and drop loaded buffers. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingStart = false;
    this._unbindUnlock?.();
    this._unbindUnlock = null;
    this._unsubscribeMixer?.();
    this._unsubscribeMixer = null;
    stopSound(this.startSound);
    stopSound(this.loopSound);
    stopSound(this.landSound);
    for (const sound of [this.startSound, this.loopSound, this.landSound]) {
      if (!sound) continue;
      sound.parent?.remove?.(sound);
      try {
        sound.disconnect?.();
      } catch {
        /* Node may already be disconnected. */
      }
      if (sound.buffer) sound.buffer = null;
    }
    this.listener?.parent?.remove?.(this.listener);
    this.startSound = null;
    this.loopSound = null;
    this.landSound = null;
    this.listener = null;
    this.drone = null;
    this.camera = null;
    this.phase = 'idle';
  }
}
