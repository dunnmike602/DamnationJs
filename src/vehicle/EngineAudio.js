const ENGINE_URL = `${import.meta.env.BASE_URL}sounds/engine1.mp3`;
const LOW = 0.18;

async function decode(context, url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}`);
  const data = await response.arrayBuffer();
  return context.decodeAudioData(data);
}

export class EngineAudio {
  constructor() {
    this.context = null;
    this.gain = null;
    this.load();
  }

  async load() {
    try {
      const context = new AudioContext();
      const buffer = await decode(context, ENGINE_URL);
      this.context = context;
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(context.destination);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start();
      this.gain = gain;
    } catch {
      this.context = null;
    }
  }

  resume() {
    if (this.context?.state === 'suspended') this.context.resume();
  }

  update(engineOn, speed, maxSpeed) {
    if (!this.gain || !this.context) return;
    let level = 0;
    if (engineOn) {
      const ratio = maxSpeed > 0 ? Math.min(Math.abs(speed) / maxSpeed, 1) : 0;
      level = LOW + (1 - LOW) * ratio;
    }
    this.gain.gain.setTargetAtTime(level, this.context.currentTime, engineOn ? 0.15 : 0.05);
  }
}
