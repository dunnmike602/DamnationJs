import { audioMixer } from '../audio/AudioMixer.js';

const IDLE_URL = `${import.meta.env.BASE_URL}sounds/Effects/engine1idle.mp3`;
const LOW_URL = `${import.meta.env.BASE_URL}sounds/Effects/engine1lowrev.mp3`;
const HIGH_URL = `${import.meta.env.BASE_URL}sounds/Effects/engine1hirev.mp3`;

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function fadeUp(ratio, from, to) {
  if (ratio <= from) return 0;
  if (ratio >= to) return 1;
  return (ratio - from) / (to - from);
}

function fadeDown(ratio, from, to) {
  if (ratio <= from) return 1;
  if (ratio >= to) return 0;
  return 1 - (ratio - from) / (to - from);
}

export class EngineAudio {
  constructor() {
    this.context = null;
    this.idle = null;
    this.low = null;
    this.high = null;
  }

  async load(report = async () => {}) {
    try {
      const context = audioMixer.ensure();
      await report('Loading sound: engine1idle.mp3');
      const idle = await audioMixer.decodeUrl(IDLE_URL);
      await report('Loading sound: engine1lowrev.mp3');
      const low = await audioMixer.decodeUrl(LOW_URL);
      await report('Loading sound: engine1hirev.mp3');
      const high = await audioMixer.decodeUrl(HIGH_URL);
      this.context = context;
      this.idle = this.loop(context, idle);
      this.low = this.loop(context, low);
      this.high = this.loop(context, high);
    } catch {
      this.context = null;
    }
  }

  loop(context, buffer) {
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(audioMixer.busNode('effects'));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start();
    return { gain, source };
  }

  resume() {
    audioMixer.resume();
  }

  update(engineOn, speed, maxSpeed, throttle) {
    if (!this.idle || !this.low || !this.high || !this.context) return;
    const now = this.context.currentTime;
    const smooth = engineOn ? 0.12 : 0.05;
    if (!engineOn) {
      this.setLayer(this.idle, 0, 1, now, smooth);
      this.setLayer(this.low, 0, 1, now, smooth);
      this.setLayer(this.high, 0, 1, now, smooth);
      return;
    }

    const ratio = maxSpeed > 0 ? clamp01(Math.abs(speed) / maxSpeed) : 0;
    const idleMix = fadeDown(ratio, 0.04, 0.18);
    const lowMix = Math.min(fadeUp(ratio, 0.06, 0.2), fadeDown(ratio, 0.38, 0.64));
    const highMix = fadeUp(ratio, 0.42, 0.74);
    const load = throttle ? 1 : 0.62;
    const relax = throttle ? 1 : 0.94;

    this.setLayer(this.idle, idleMix * 0.4, 0.98 + fadeUp(ratio, 0, 0.18) * 0.08, now, smooth);
    this.setLayer(
      this.low,
      lowMix * 0.78 * load,
      (0.9 + clamp01((ratio - 0.06) / 0.58) * 0.32) * relax,
      now,
      smooth,
    );
    this.setLayer(
      this.high,
      highMix * load,
      (0.94 + clamp01((ratio - 0.42) / 0.58) * 0.34) * relax,
      now,
      smooth,
    );
  }

  /** Mute all engine layers at once (quit to the main menu). */
  silence() {
    if (!this.idle || !this.low || !this.high || !this.context) return;
    const now = this.context.currentTime;
    for (const layer of [this.idle, this.low, this.high]) {
      layer.gain.gain.cancelScheduledValues(now);
      layer.gain.gain.setValueAtTime(0, now);
    }
  }

  setLayer(layer, level, rate, now, smooth) {
    layer.gain.gain.setTargetAtTime(level, now, smooth);
    layer.source.playbackRate.setTargetAtTime(rate, now, smooth);
  }
}
