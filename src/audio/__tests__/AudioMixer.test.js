import { expect, it, vi } from 'vitest';
import { fakeElement } from '../../core/__tests__/helpers/fakeDom.js';
import { AudioMixer } from '../AudioMixer.js';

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
