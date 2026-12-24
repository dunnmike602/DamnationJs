import {
  DEFAULT_AUDIO_SETTINGS,
  loadAudioSettings,
  normalizeAudioSettings,
  saveAudioSettings,
} from './AudioSettings.js';

/** @typedef {import('./AudioSettings.js').AudioBusId} AudioBusId */
/** @typedef {import('./AudioSettings.js').AudioSettingsData} AudioSettingsData */

const BUS_IDS = /** @type {const} */ (['music', 'effects', 'voice']);

/**
 * Shared Web Audio graph: category buses → master → destination.
 * Paths live under public/sounds/{Music|Effects|Voice}/.
 */
export class AudioMixer {
  constructor() {
    /** @type {AudioContext | null} */
    this.context = null;
    /** @type {GainNode | null} */
    this.masterGain = null;
    /** @type {Record<'music' | 'effects' | 'voice', GainNode | null>} */
    this.busGains = { music: null, effects: null, voice: null };
    /** @type {AudioSettingsData} */
    this.settings = loadAudioSettings();
    /** @type {Set<(settings: AudioSettingsData) => void>} */
    this.listeners = new Set();
    /** @type {Set<AudioBufferSourceNode>} */
    this.oneShots = new Set();
    /** @type {AudioBuffer | null} */
    this.warningBeep = null;
    /** True while pause or a save has stopped game playback. */
    this.playbackHeld = false;
    /** @type {Map<string, Promise<AudioBuffer>>} */
    this.decoded = new Map();
  }

  /** Stop every one-shot buffer that is still playing (effects and voice). */
  stopOneShots() {
    for (const source of [...this.oneShots]) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
      try {
        source.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.oneShots.clear();
  }

  /** @returns {AudioContext} */
  ensure() {
    if (this.context) return this.context;
    const context = new AudioContext();
    const master = context.createGain();
    master.connect(context.destination);
    this.context = context;
    this.masterGain = master;
    for (const id of BUS_IDS) {
      const gain = context.createGain();
      gain.connect(master);
      this.busGains[id] = gain;
    }
    this.applySettings();
    return context;
  }

  resume() {
    const context = this.ensure();
    if (this.playbackHeld) return context;
    if (context.state !== 'running' && context.state !== 'closed') {
      context.resume().catch((error) => console.warn('Could not resume game audio.', error));
    }
    return context;
  }

  /** Resume Web Audio during real browser input, before game actions run on the next frame. */
  bindUserActivation(target) {
    const resume = (event) => {
      if (!event.isTrusted || this.playbackHeld || this.context?.state === 'running') return;
      if (!this.context && typeof AudioContext === 'undefined') return;
      this.resume();
    };
    const events = ['click', 'keydown'];
    for (const type of events) target.addEventListener(type, resume, true);
    return () => {
      for (const type of events) target.removeEventListener(type, resume, true);
    };
  }

  /**
   * @param {AudioBusId} bus
   * @returns {GainNode}
   */
  busNode(bus) {
    this.ensure();
    if (bus === 'master') return /** @type {GainNode} */ (this.masterGain);
    return /** @type {GainNode} */ (this.busGains[bus] || this.busGains.effects);
  }

  applySettings() {
    const s = this.settings;
    // Mute silences output without rewriting stored bus levels.
    if (this.masterGain) this.masterGain.gain.value = s.muted ? 0 : s.master;
    if (this.busGains.music) this.busGains.music.gain.value = s.music;
    if (this.busGains.effects) this.busGains.effects.gain.value = s.effects;
    if (this.busGains.voice) this.busGains.voice.gain.value = s.voice;
  }

  get muted() {
    return !!this.settings.muted;
  }

  /**
   * Toggle installation mute. Bus volume settings stay unchanged.
   * @param {boolean} [next]
   */
  setMuted(next = !this.settings.muted) {
    return this.setSettings({ muted: !!next });
  }

  toggleMute() {
    return this.setMuted(!this.settings.muted);
  }

  /**
   * @param {Partial<AudioSettingsData>} patch
   * @returns {AudioSettingsData}
   */
  setSettings(patch) {
    this.settings = normalizeAudioSettings({ ...this.settings, ...patch });
    saveAudioSettings(this.settings);
    this.applySettings();
    for (const listener of this.listeners) listener(this.settings);
    return this.settings;
  }

  /**
   * @param {AudioBusId} bus
   * @param {number} value 0–1
   */
  setBus(bus, value) {
    if (bus === 'master') return this.setSettings({ master: value });
    if (bus === 'music') return this.setSettings({ music: value });
    if (bus === 'effects') return this.setSettings({ effects: value });
    if (bus === 'voice') return this.setSettings({ voice: value });
    return this.settings;
  }

  /** @param {(settings: AudioSettingsData) => void} listener */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * @param {AudioBuffer} buffer
   * @param {Exclude<AudioBusId, 'master'>} [bus]
   * @param {{ volume?: number }} [opts]
   */
  playBuffer(buffer, bus = 'effects', opts = {}) {
    if (!buffer || this.playbackHeld) return null;
    try {
      const context = this.resume();
      const source = context.createBufferSource();
      const gain = context.createGain();
      gain.gain.value = typeof opts.volume === 'number' ? opts.volume : 1;
      source.buffer = buffer;
      source.connect(gain);
      gain.connect(this.busNode(bus));
      this.oneShots.add(source);
      source.addEventListener('ended', () => this.oneShots.delete(source));
      source.start();
      return source;
    } catch {
      return null;
    }
  }

  /** Short dashboard warning, routed through the normal effects and mute controls. */
  playWarningBeep() {
    try {
      if (!this.warningBeep) {
        const context = this.ensure();
        const rate = context.sampleRate;
        const duration = 0.16;
        const buffer = context.createBuffer(1, Math.ceil(rate * duration), rate);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i += 1) {
          const time = i / rate;
          const envelope = Math.min(1, time / 0.01, (duration - time) / 0.04);
          samples[i] = 0.22 * envelope * Math.sin(2 * Math.PI * 620 * time);
        }
        this.warningBeep = buffer;
      }
      this.playBuffer(this.warningBeep, 'effects');
    } catch {
      // The HUD still explains the warning when Web Audio is unavailable.
    }
  }

  /**
   * Decode a URL with the shared context.
   * @param {string} url
   */
  async decodeUrl(url) {
    const cached = this.decoded.get(url);
    if (cached) return cached;
    const pending = this.decodeUrlFresh(url);
    this.decoded.set(url, pending);
    pending.catch(() => {
      if (this.decoded.get(url) === pending) this.decoded.delete(url);
    });
    return pending;
  }

  /** @param {string} url */
  async decodeUrlFresh(url) {
    const context = this.ensure();
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url}`);
    return context.decodeAudioData(await response.arrayBuffer());
  }
}

export const audioMixer = new AudioMixer();

/** Nested holds: pause and a save can overlap, and the last release resumes playback. */
let audioHoldCount = 0;
/** @type {AudioContext[]} */
let heldAudioContexts = [];

/** @returns {boolean} */
export function isGameAudioHeld() {
  return audioHoldCount > 0;
}

/**
 * Audio contexts that can be playing during a save.
 * The mixer owns engine, gun, door and range sounds. Drone sounds use the Three.js listener context.
 * @param {{ listener?: { context?: AudioContext | null } } | null | undefined} droneSounds
 * @returns {AudioContext[]}
 */
export function gameAudioContexts(droneSounds) {
  /** @type {AudioContext[]} */
  const contexts = [];
  if (audioMixer.context) contexts.push(audioMixer.context);
  const droneContext = droneSounds?.listener?.context ?? null;
  if (droneContext && !contexts.includes(droneContext)) contexts.push(droneContext);
  return contexts;
}

/**
 * Pause every running game audio context and return the ones that were playing.
 * @param {{ listener?: { context?: AudioContext | null } } | null | undefined} [droneSounds]
 * @returns {AudioContext[]}
 */
export function holdGameAudio(droneSounds) {
  if (audioHoldCount === 0) {
    audioMixer.playbackHeld = true;
    heldAudioContexts = [];
    for (const context of gameAudioContexts(droneSounds)) {
      if (context.state !== 'running') continue;
      heldAudioContexts.push(context);
      context.suspend()?.catch?.((error) => console.warn('Could not pause game audio.', error));
    }
  }
  audioHoldCount += 1;
  return heldAudioContexts;
}

/**
 * Resume audio contexts that were paused for a save or for the game pause.
 * A nested hold stays in place until every holder has released it.
 * @param {AudioContext[] | null | undefined} [_held]
 */
export function releaseGameAudio(_held) {
  if (audioHoldCount <= 0) return;
  audioHoldCount -= 1;
  if (audioHoldCount > 0) return;
  const held = heldAudioContexts;
  heldAudioContexts = [];
  audioMixer.playbackHeld = false;
  for (const context of held) {
    if (!context || context.state === 'running' || context.state === 'closed') continue;
    context.resume()?.catch?.((error) => console.warn('Could not resume game audio.', error));
  }
}

/** Drop every audio hold, including a pause that is still open. */
export function releaseAllGameAudio() {
  while (audioHoldCount > 0) releaseGameAudio();
}

export { DEFAULT_AUDIO_SETTINGS };
