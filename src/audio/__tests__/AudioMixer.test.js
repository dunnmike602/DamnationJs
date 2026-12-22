import { afterEach, expect, it, vi } from 'vitest';
import { fakeElement } from '../../core/__tests__/helpers/fakeDom.js';
import {
  AudioMixer,
  audioMixer,
  holdGameAudio,
  isGameAudioHeld,
  releaseAllGameAudio,
  releaseGameAudio,
} from '../AudioMixer.js';

afterEach(() => {
  releaseAllGameAudio();
});

it('resumes suspended or interrupted audio during trusted input and ignores synthetic input', () => {
  const mixer = new AudioMixer();
  const context = { state: 'suspended', resume: vi.fn(async () => { context.state = 'running'; }) };
  mixer.context = context;
  const window = fakeElement();
  const unbind = mixer.bindUserActivation(window);
  window.emit('click', { isTrusted: false });
  expect(context.resume).not.toHaveBeenCalled();
  window.emit('keydown', { isTrusted: true });
  expect(context.resume).toHaveBeenCalledTimes(1);
  window.emit('click', { isTrusted: true });
  expect(context.resume).toHaveBeenCalledTimes(1);
  context.state = 'interrupted';
  window.emit('click', { isTrusted: true });
  expect(context.resume).toHaveBeenCalledTimes(2);
  unbind();
  context.state = 'suspended';
  window.emit('keydown', { isTrusted: true });
  expect(context.resume).toHaveBeenCalledTimes(2);
});

it('restores master output after unmuting without changing any saved levels', () => {
  const mixer = new AudioMixer();
  mixer.masterGain = { gain: { value: 1 } };
  mixer.setSettings({ master: 1, effects: 0.6, music: 0.5, voice: 0.7, muted: true });
  expect(mixer.masterGain.gain.value).toBe(0);
  mixer.setMuted(false);
  expect(mixer.masterGain.gain.value).toBe(1);
  expect(mixer.settings).toEqual({ master: 1, effects: 0.6, music: 0.5, voice: 0.7, muted: false });
});

it('plays an audible warning buffer on the effects bus and reuses it', () => {
  const mixer = new AudioMixer();
  const samples = new Float32Array(7680);
  const buffer = { getChannelData: () => samples };
  mixer.context = { sampleRate: 48000, createBuffer: vi.fn(() => buffer) };
  const play = vi.spyOn(mixer, 'playBuffer').mockReturnValue(null);

  mixer.playWarningBeep();
  mixer.playWarningBeep();

  expect(samples.some((sample) => Math.abs(sample) > 0.1)).toBe(true);
  expect(mixer.context.createBuffer).toHaveBeenCalledOnce();
  expect(play).toHaveBeenCalledTimes(2);
  expect(play).toHaveBeenLastCalledWith(buffer, 'effects');
});

it('pauses the mixer and the drone context, then resumes only those that were playing', () => {
  const mixerContext = {
    state: 'running',
    suspend: vi.fn(async () => { mixerContext.state = 'suspended'; }),
    resume: vi.fn(async () => { mixerContext.state = 'running'; }),
  };
  const droneContext = {
    state: 'running',
    suspend: vi.fn(async () => { droneContext.state = 'suspended'; }),
    resume: vi.fn(async () => { droneContext.state = 'running'; }),
  };
  const previous = audioMixer.context;
  audioMixer.context = mixerContext;
  try {
    const held = holdGameAudio({ listener: { context: droneContext } });
    expect(held).toEqual([mixerContext, droneContext]);
    expect(mixerContext.suspend).toHaveBeenCalledOnce();
    expect(droneContext.suspend).toHaveBeenCalledOnce();
    releaseGameAudio(held);
    expect(mixerContext.resume).toHaveBeenCalledOnce();
    expect(droneContext.resume).toHaveBeenCalledOnce();
  } finally {
    audioMixer.context = previous;
  }
});

it('keeps audio held through a nested save and ignores resume requests until the last release', () => {
  const mixerContext = {
    state: 'running',
    suspend: vi.fn(async () => { mixerContext.state = 'suspended'; }),
    resume: vi.fn(async () => { mixerContext.state = 'running'; }),
  };
  const previous = audioMixer.context;
  audioMixer.context = mixerContext;
  try {
    holdGameAudio();
    holdGameAudio();
    expect(isGameAudioHeld()).toBe(true);
    audioMixer.resume();
    expect(mixerContext.resume).not.toHaveBeenCalled();
    expect(audioMixer.playBuffer({ duration: 0.1 })).toBeNull();
    releaseGameAudio();
    expect(mixerContext.resume).not.toHaveBeenCalled();
    expect(isGameAudioHeld()).toBe(true);
    releaseGameAudio();
    expect(mixerContext.resume).toHaveBeenCalledOnce();
    expect(isGameAudioHeld()).toBe(false);
  } finally {
    audioMixer.context = previous;
  }
});

it('does not resume held audio from a trusted click or key press', () => {
  const mixer = new AudioMixer();
  const context = {
    state: 'suspended',
    resume: vi.fn(async () => { context.state = 'running'; }),
  };
  mixer.context = context;
  mixer.playbackHeld = true;
  const window = fakeElement();
  const unbind = mixer.bindUserActivation(window);
  window.emit('click', { isTrusted: true });
  window.emit('keydown', { isTrusted: true });
  expect(context.resume).not.toHaveBeenCalled();
  unbind();
});
