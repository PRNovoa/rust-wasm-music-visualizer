import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runScan, scanSong, songObject, SONG } from '../src/prescan.js';
import { createSignal } from '../src/signal.js';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const exports = (await WebAssembly.instantiate(bytes)).instance.exports;
const RATE = 48000;

// 80 Hz kicks every `period` s over a quiet pad, `seconds` long.
function kicks(seconds, period) {
  const samples = new Float32Array(seconds * RATE);
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE, into = t % period;
    samples[i] = 0.02 * Math.sin(2 * Math.PI * 440 * t) + (into < 0.06 ? 0.8 * Math.exp(-into / 0.02) * Math.sin(2 * Math.PI * 80 * into) : 0);
  }
  return samples;
}
const options = (samples) => ({ samples, sampleRate: RATE, gain: 0.7, storm: 1, release: 0.22 });

test('the scan finds the grid and the signal uses it from its first frame', () => {
  const { values, cues } = runScan(exports, options(kicks(20, 0.5)));
  assert.equal(values.length, SONG.length);
  const song = songObject(values);
  assert.ok(Math.abs(song.period - 0.5) < 0.002, `${song.period}`);
  assert.equal(song.scanGain, Math.fround(0.7));
  const signal = createSignal(exports);
  signal.useSong(values, null, 0.7);
  signal.waveform.fill(0);
  const first = signal.step({ sampleRate: RATE, fftSize: 2048, time: 0, delta: 1 / 60, storm: 1, release: 0.22, reducedMotion: false });
  assert.equal(first.beatPeriod, Math.fround(song.period));
  assert.ok(first.tempoConfidence >= 0.4);
  signal.useSong(null, null, 0.7); // no song: live tracking from scratch
  const later = signal.step({ sampleRate: RATE, fftSize: 2048, time: 1 / 60, delta: 1 / 60, storm: 1, release: 0.22, reducedMotion: false });
  assert.equal(later.tempoConfidence, 0);
  signal.dispose();
});

test('the timeline plays the scanned attacks at their media time, volume or not', () => {
  const { values, cues } = runScan(exports, options(kicks(12, 0.5)));
  const [, hop, frames, attacks] = cues;
  assert.equal(cues.length, 4 + 5 * frames + 2 * attacks); // intensity, mid, high, rhythm, loud
  assert.ok(Math.abs(hop - 1 / 60) < 1e-6 && attacks >= 22 && attacks <= 24, `${attacks} attacks`);
  // Muted playback: the live analyser hears nothing, the timeline still drives the accents.
  const signal = createSignal(exports);
  signal.useSong(values, cues, 1);
  const fired = [];
  let tension = 0, onsets = 0;
  for (let i = 0; i < 12 * 60; i++) {
    signal.waveform.fill(0);
    const v = signal.step({ sampleRate: RATE, fftSize: 2048, time: i / 60, delta: 1 / 60, storm: 1, release: 0.22, reducedMotion: false });
    if (v.onsets > onsets) fired.push(i / 60);
    onsets = v.onsets;
    tension = Math.max(tension, v.tension);
  }
  assert.ok(fired.length >= 22, `${fired.length} accents`);
  // Kicks start every 0.5 s: each accent is within a frame of one.
  for (const t of fired) assert.ok(Math.abs(t - Math.round(t * 2) / 2) <= 1 / 60 + 0.01, `accent at ${t}`);
  assert.ok(tension < 0.5, `a steady loop with no loud part is not a storm: ${tension}`);
  // Another song's (missing) timeline: back to live analysis.
  signal.useSong(null, null, 1);
  signal.waveform.fill(0);
  assert.equal(signal.step({ sampleRate: RATE, fftSize: 2048, time: 12, delta: 1 / 60, storm: 1, release: 0.22, reducedMotion: false }).onsets, onsets);
  signal.dispose();
});

test('scans free their memory: repeated scans do not grow Wasm memory', () => {
  const samples = kicks(30, 0.6);
  runScan(exports, options(samples));
  const size = exports.memory.buffer.byteLength;
  for (let i = 0; i < 3; i++) runScan(exports, options(samples));
  assert.equal(exports.memory.buffer.byteLength, size);
});

test('an unusable sample rate throws instead of scanning', () => {
  assert.throws(() => runScan(exports, { ...options(new Float32Array(10)), sampleRate: 0 }), /sample rate/);
});

test('a scan whose download stalls after the metadata ends at its deadline', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => new Promise(() => {}); // a download that never answers
  try {
    const started = Date.now();
    await assert.rejects(scanSong(null, 'blob:stalled', { duration: Promise.resolve(30), gain: 0.7, storm: 1, release: 0.22, abort: new AbortController().signal, scanMs: 100 }), /TimeoutError|timed out/i);
    assert.ok(Date.now() - started < 2000);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a scan waiting for metadata that never arrives is cancelled or times out', async () => {
  const never = new Promise(() => {});
  const stop = new AbortController();
  const pending = scanSong(null, 'blob:never', { duration: never, gain: 0.7, storm: 1, release: 0.22, abort: stop.signal });
  stop.abort(Error('a newer song'));
  await assert.rejects(pending, /a newer song/);
  const started = Date.now();
  await assert.rejects(scanSong(null, 'blob:never', { duration: never, gain: 0.7, storm: 1, release: 0.22, abort: new AbortController().signal, metadataMs: 50 }), /no duration/);
  assert.ok(Date.now() - started < 2000);
});
