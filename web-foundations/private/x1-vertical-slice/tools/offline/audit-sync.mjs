// Final-audit checks on the compiled kernel (Closeout 3.1): which band each pure tone lands in
// at 44.1 and 48 kHz, strike detection and flashes at several recording levels (live and with
// the song scan), and negative controls that must not fire. Offline analyser, app defaults.
// Usage: node tools/offline/audit-sync.mjs > docs/evidence/final-audit-sync.json
import { analyse } from './analyser.mjs';
import { loadKernel, score } from './evaluate.mjs';
import { hat, kick, pads } from './synth.mjs';
import { createSignal } from '../../src/signal.js';
import { runScan } from '../../src/prescan.js';

const kernel = await loadKernel();
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const noise = (seed = 7) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;

/** Play `samples` through the Rust signal (with the scan's song and timeline if `scan`). */
function play(samples, sampleRate, scan) {
  const signal = createSignal(kernel);
  // As src/main.js: the analyser hears the recording before the volume (gain 1); without a
  // scan the live features are brought to the tuned gain.
  const scanned = scan && runScan(kernel, { samples, sampleRate, gain: 0.7, storm: 1, release: 0.22 });
  signal.useSong(scanned?.values ?? null, scanned?.cues ?? null, 1);
  const frames = [], onsets = [], flashes = [];
  let count = 0;
  for (const frame of analyse(samples, sampleRate)) {
    signal.waveform.set(frame.waveform);
    signal.spectrum.set(frame.spectrum);
    const v = signal.step({ ...frame, storm: 1, release: 0.22, reducedMotion: false });
    if (v.onsets > count) onsets.push(frame.time);
    count = v.onsets;
    if (v.flash) flashes.push(frame.time);
    frames.push(v);
  }
  signal.dispose();
  return { frames, onsets, flashes };
}

// 1. Pure tones at -12 dBFS: the mean features over the settled part of 2 s.
const TONES = [30, 35, 40, 50, 100, 200, 240, 260, 500, 1000, 1900, 2100, 5000, 9500, 10500, 15000];
const tones = [44100, 48000].map((sampleRate) => ({
  sampleRate,
  tones: TONES.map((hz) => {
    const samples = Float32Array.from({ length: 2 * sampleRate }, (_, i) => 0.25 * Math.sin(2 * Math.PI * hz * i / sampleRate));
    const settled = play(samples, sampleRate, false).frames.slice(60);
    const mean = (k) => round(settled.reduce((s, v) => s + v.features[k], 0) / settled.length);
    const bands = { bass: mean('bass'), mid: mean('mid'), high: mean('high') };
    const top = Object.entries(bands).sort((a, b) => b[1] - a[1])[0];
    return { hz, ...bands, band: top[1] > 0.05 ? top[0] : 'none' };
  }),
}));

// 2. A 120 BPM kick track with hats, at recording levels from 0 to -30 dB.
const RATE = 44100;
function kicks(gain) {
  const samples = new Float32Array(20 * RATE), strikes = [], hiss = noise();
  for (let at = 1; at < 19.5; at += 0.5) { kick(samples, at, 0.7 * gain); hat(samples, at + 0.25, 0.12 * gain, hiss); strikes.push(at); }
  return { samples, strikes };
}
const levels = [0, -6, -12, -20, -30].map((db) => {
  const { samples, strikes } = kicks(10 ** (db / 20));
  const result = (scan) => {
    const { onsets, flashes } = play(samples, RATE, scan);
    return { ...score(onsets, strikes), flashes: flashes.length };
  };
  return { levelDb: db, strikes: strikes.length, live: result(false), withScan: result(true) };
});

// 3. Negative controls: nothing here is a strike, so nothing may fire or flash.
const controls = [
  ['silence', () => new Float32Array(10 * RATE)],
  // Steady sounds swell in over 0.5 s, as a sustained note does (an abrupt start is an attack).
  ['steady white noise (-20 dBFS)', () => { const n = noise(3); return Float32Array.from({ length: 10 * RATE }, (_, i) => 0.1 * Math.min(1, i / RATE / 0.5) * n()); }],
  ['steady 55 Hz sine (-12 dBFS)', () => Float32Array.from({ length: 10 * RATE }, (_, i) => 0.25 * Math.min(1, i / RATE / 0.5) * Math.sin(2 * Math.PI * 55 * i / RATE))],
  ['bass drone and choir pads', () => { const out = new Float32Array(20 * RATE); pads(out); return out; }],
  ['hi-hats only, 8 per second', () => { const out = new Float32Array(10 * RATE), n = noise(5); for (let at = 0.5; at < 9.5; at += 0.125) hat(out, at, 0.3, n); return out; }],
].map(([name, build]) => {
  const samples = build();
  const live = play(samples, RATE, false), withScan = play(samples, RATE, true);
  return { name, live: { onsets: live.onsets.length, flashes: live.flashes.length }, withScan: { onsets: withScan.onsets.length, flashes: withScan.flashes.length } };
});

console.log(JSON.stringify({
  method: 'Compiled kernel (public/wasm) driven by the offline AnalyserNode equivalent (tools/offline/analyser.mjs), app defaults (storm 1, release 0.22). Tones: mean features after the first second; band = the largest band above 0.05. Levels: kicks every 0.5 s with off-beat hats at a recording level, scored within ±70 ms; live plays as the app does without a scan (useSong(null, null, 1): features at the tuned gain 0.7); withScan runs the song scan first (gain 0.7) and plays with its SONG values and timeline, as the app does. Controls: no strike exists, so onsets and flashes should be 0.',
  tones, levels, controls,
}, null, 2));
