import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractFeatures, formatTime, silence } from '../src/features.js';

test('silence, empty buffers and invalid sample rates return exact zero readings', () => {
  const zero = { rms: 0, lowEnergy: 0, midEnergy: 0, highEnergy: 0 };
  assert.deepEqual(silence(), zero);
  assert.deepEqual(extractFeatures(new Float32Array(2048), new Float32Array(1024), 48000, 2048), zero);
  assert.deepEqual(extractFeatures([], [], 48000, 2048), zero);
  assert.deepEqual(extractFeatures([NaN, Infinity], [0, 0], 48000, 2048), zero);
  assert.deepEqual(extractFeatures([1], [1], NaN, 2048), zero);
});

test('RMS, lowEnergy, midEnergy and highEnergy separate bass, vocals/mids and treble across sample rates', () => {
  for (const rate of [44100, 48000, 96000]) {
    const spectrum = new Float32Array(1024).fill(-Infinity);
    spectrum[Math.round(120 / (rate / 2048))] = -12;
    const low = extractFeatures([0.25, -0.25], spectrum, rate, 2048);
    assert.equal(low.rms, 0.5);
    assert.ok(low.lowEnergy > 0.4 && low.midEnergy === 0 && low.highEnergy === 0);

    spectrum.fill(-Infinity);
    spectrum[Math.round(900 / (rate / 2048))] = -12;
    const mid = extractFeatures([0.25, -0.25], spectrum, rate, 2048);
    assert.ok(mid.midEnergy > 0.4 && mid.lowEnergy === 0 && mid.highEnergy === 0);

    spectrum.fill(-Infinity);
    spectrum[Math.round(5200 / (rate / 2048))] = -12;
    const high = extractFeatures([0.25, -0.25], spectrum, rate, 2048);
    assert.ok(high.highEnergy > 0.4 && high.lowEnergy === 0 && high.midEnergy === 0);
  }
});

test('hostile non-finite waveform and spectrum stay strictly in [0, 1]', () => {
  const result = extractFeatures(
    [NaN, Infinity, -10, 100],
    [NaN, Infinity, 1e6, -1e6],
    48000,
    2048
  );
  for (const value of Object.values(result)) {
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
  }
});

test('time formatting tolerates invalid durations', () => {
  assert.equal(formatTime(Infinity), '0:00');
  assert.equal(formatTime(-12), '0:00');
  assert.equal(formatTime(125.9), '2:05');
});
