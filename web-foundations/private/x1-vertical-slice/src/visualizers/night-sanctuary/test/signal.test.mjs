import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSignal, OUTPUT, released } from '../src/signal.js';
import { SONG } from '../src/prescan.js';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const instantiate = async () => (await WebAssembly.instantiate(bytes)).instance.exports;
const exports = await instantiate();

const DT = 1 / 60;
// The output contract at this task (.agent-context/12F-PLAN.md "Output contract").
const CONTRACT = ['rms', 'bass', 'mid', 'high', 'cloth', 'glow', 'fireflies', 'fogDensity', 'strike',
  'tension', 'flash', 'onsets', 'fired', 'hover', 'strikeLight', 'moonbeam', 'emissive', 'fogCards', 'jumped',
  'tilt', 'sway', 'beatPeriod', 'tempoConfidence', 'beatPhase', 'downbeat', 'downbeatConfidence', 'floatPhase',
  'lightning', 'mistDrift', 'mistOpacity', 'intensity', 'atmosphere',
  'auraOpacity', 'windPhase', 'windStrength',
  'pulseRadius0', 'pulseRadius1', 'pulseRadius2', 'pulseRadius3',
  'pulseOpacity0', 'pulseOpacity1', 'pulseOpacity2', 'pulseOpacity3',
  'clothPhase', 'flutterPhase', 'flare', 'forward',
  'pulseAge0', 'pulseAge1', 'pulseAge2', 'pulseAge3', 'pulseStrength0', 'pulseStrength1', 'pulseStrength2', 'pulseStrength3',
  'breathRadius', 'breathEnd', 'breathAge', 'breathStrength', 'warmRadius', 'warmLevel', 'reach', 'unfurl', 'gather'];
test('the JS mirror is the exact output contract, and each clock reads its own slot', () => {
  assert.deepEqual(OUTPUT, CONTRACT);
  // Half a second of song: the flutter clock (2 pi x 1.2 rad/s) is at 3.77 rad, the cloth clock
  // (0.8 + 1.1 x wind rad/s) under 1 rad: swapped names would show.
  const signal = createSignal(exports);
  let values;
  for (let i = 0; i <= 30; i++) values = step(signal, quiet, i * DT);
  assert.ok(Math.abs(values.flutterPhase - 30 * DT * 2 * Math.PI * 1.2) < 1e-3, `flutterPhase ${values.flutterPhase}`);
  assert.ok(values.clothPhase > 0.3 && values.clothPhase < 1, `clothPhase ${values.clothPhase}`);
  signal.dispose();
});
const RATE = 48000;
const loud = { rms: 0.4, bass: 0.7, mid: 0.6, high: 0.5 };
const quiet = { rms: 0.4, bass: 0.05, mid: 0.6, high: 0.5 };
const silent = { rms: 0, bass: 0, mid: 0, high: 0 };

// Write analyser buffers that read back as the given features: a flat waveform for RMS and
// one spectrum bin per band at the dB level whose band energy is the wanted value.
function write(signal, { rms, bass, mid, high }) {
  signal.waveform.fill(rms / 2);
  const spectrum = signal.spectrum.fill(-Infinity);
  for (const [hz, value] of [[140, bass], [800, mid], [5000, high]]) {
    if (value > 0) spectrum[Math.round(hz / (RATE / 2048))] = 20 * Math.log10(value / 2);
  }
}
const step = (signal, features, time, { delta = DT, storm = 1, reducedMotion = false } = {}) => {
  write(signal, features);
  return signal.step({ sampleRate: RATE, fftSize: 2048, time, delta, storm, release: 0.22, reducedMotion });
};
function run(signal, { from = 0, seconds, at, ...options }) {
  let values;
  for (let i = 0; i < Math.round(seconds / DT); i++) values = step(signal, at(from + i * DT), from + i * DT, options);
  return values;
}
const clicks = (perSecond, burst = 0.1) => (t) => (t % (1 / perSecond)) < burst
  ? { rms: 0.5, bass: 1, mid: 0.3, high: 0.2 }
  : { rms: 0.5, bass: 0.05, mid: 0.3, high: 0.2 };

test('buffers round-trip into features', () => {
  const signal = createSignal(exports);
  const { features } = step(signal, loud, 0);
  for (const key of Object.keys(loud)) assert.ok(Math.abs(features[key] - loud[key]) < 1e-3, `${key} ${features[key]}`);
  signal.dispose();
});

test('silence decays everything to rest', () => {
  const signal = createSignal(exports);
  run(signal, { seconds: 5, at: () => loud });
  const ten = run(signal, { from: 5, seconds: 10, at: () => silent });
  assert.ok(ten.cloth - 0.45 * ten.atmosphere < 0.01, JSON.stringify(ten)); // CLOTH_TENSION
  const twenty = run(signal, { from: 15, seconds: 10, at: () => silent });
  assert.ok(twenty.cloth < 0.01 && twenty.strike < 1e-3, JSON.stringify(twenty));
  signal.dispose();
});

// The float (hover, tilt, sway, floatPhase), the body light, the wind, its clocks and the mist's drift survive a reset on purpose:
// Titania glides on and the trees settle instead of snapping. The pulses are put out.
// What glides on across a reset (the unfurl too: geometry settles, never snaps). The cloth
// keeps the unfurl's lift (0.2 x unfurl, rust/src/scene_effects.rs CLOTH_LIFT).
const withoutFloat = ({ hover, tilt, sway, floatPhase, auraOpacity, windPhase, windStrength, clothPhase, flutterPhase, mistDrift, unfurl, cloth, ...rest }) =>
  ({ ...rest, cloth: Math.round((cloth - 0.2 * unfurl) * 1e5) / 1e5 });
test('reset clears every envelope, the detector, the pulses and the events, but not the float', () => {
  const signal = createSignal(exports);
  run(signal, { seconds: 3, at: clicks(2) });
  assert.ok(signal.events.length > 0);
  signal.reset();
  assert.equal(signal.events.length, 0);
  const fresh = createSignal(exports);
  const [after, first] = [step(signal, quiet, 0), step(fresh, quiet, 0)];
  assert.deepEqual(withoutFloat(after), withoutFloat(first));
  assert.notEqual(after.floatPhase, first.floatPhase, 'the float keeps its phase');
  signal.dispose(); fresh.dispose();
});

test('a loop wrap resets the signal by itself, reports jumped once and re-arms', () => {
  const signal = createSignal(exports);
  run(signal, { from: 99, seconds: 0.5, at: () => quiet });
  assert.equal(step(signal, loud, 100).jumped, 0);
  const jumps = [];
  for (let i = 0; i < 30; i++) jumps.push(step(signal, quiet, 1.5 + i * DT).jumped);
  assert.deepEqual(jumps, [1, ...Array(29).fill(0)], 'jumped only on the wrap frame');
  const after = run(signal, { from: 2, seconds: 0.5, at: () => quiet });
  const strike = step(signal, loud, 2.5);
  assert.equal(strike.onsets, after.onsets + 1, 'detector re-armed without reset()');
  // Events restart at the wrap: the fresh baseline fires once on the first quiet frame.
  assert.deepEqual(signal.events.map((e) => e.mediaTime), [1.5, 2.5]);
  signal.dispose();
});

test('never more than 3 flashes in any 1 s window', () => {
  const signal = createSignal(exports);
  const flashes = [];
  let onsets = 0;
  for (let i = 0; i < 5 / DT; i++) {
    const values = step(signal, clicks(8, 0.04)(i * DT), i * DT);
    if (values.flash) flashes.push(i * DT);
    onsets = values.onsets;
  }
  assert.ok(onsets >= 30, `saw ${onsets} of 40 clicks`);
  assert.ok(flashes.length > 0);
  for (const start of flashes) assert.ok(flashes.filter((t) => t >= start && t < start + 1).length <= 3, `window at ${start}`);
  signal.dispose();
});

test('a 0.1 s frame gap equals ten 0.01 s frames within 1e-3 for tension', () => {
  const a = createSignal(exports), b = createSignal(exports);
  for (const s of [a, b]) run(s, { seconds: 5, at: () => loud });
  const gap = step(a, loud, 5.1, { delta: 0.1 });
  let steps;
  for (let i = 1; i <= 10; i++) steps = step(b, loud, 5 + i * 0.01, { delta: 0.01 });
  assert.ok(Math.abs(gap.tension - steps.tension) < 1e-3, `${gap.tension} vs ${steps.tension}`);
  assert.ok(step(a, loud, 60, { delta: 30 }).tension - gap.tension < 0.01);
  a.dispose(); b.dispose();
});

test('reduced motion produces no flash and a slower strike', () => {
  const normal = createSignal(exports), reduced = createSignal(exports);
  const peak = { normal: 0, reduced: 0 };
  let flashes = 0;
  for (let i = 0; i < 4 / DT; i++) {
    const n = step(normal, clicks(1)(i * DT), i * DT);
    const r = step(reduced, clicks(1)(i * DT), i * DT, { reducedMotion: true });
    flashes += r.flash;
    if (i < 0.1 / DT) { peak.normal = Math.max(peak.normal, n.strike); peak.reduced = Math.max(peak.reduced, r.strike); }
  }
  assert.equal(flashes, 0);
  assert.ok(peak.normal > 0.8, `a full-strength click lights up within 0.1 s: ${peak.normal}`);
  assert.ok(peak.reduced < 0.3, `reduced strike should swell, not snap: ${peak.reduced}`);
  assert.equal(step(reduced, silent, 4, { reducedMotion: true }).onsets, 4);
  normal.dispose(); reduced.dispose();
});

test('storm intensity scales the build and hostile input stays in range', () => {
  const calm = createSignal(exports), wild = createSignal(exports);
  assert.ok(run(wild, { seconds: 10, at: () => loud, storm: 1.5 }).tension > run(calm, { seconds: 10, at: () => loud, storm: 0.25 }).tension * 2);
  const signal = createSignal(exports);
  signal.waveform.fill(NaN);
  signal.spectrum.fill(Infinity);
  const values = signal.step({ sampleRate: NaN, fftSize: Infinity, time: NaN, delta: NaN, storm: NaN, release: NaN, reducedMotion: false });
  for (const [key, value] of Object.entries({ ...values, ...values.features })) {
    if (key !== 'features') assert.ok(Number.isFinite(value), `${key} = ${value}`);
  }
  calm.dispose(); wild.dispose(); signal.dispose();
});

test('views survive Wasm memory growth', async () => {
  const own = await instantiate();
  const signal = createSignal(own);
  const before = signal.waveform;
  own.memory.grow(1);
  assert.notEqual(signal.waveform, before, 'getter must re-create a detached view');
  assert.ok(Math.abs(step(signal, loud, 0).features.bass - 0.7) < 1e-3);
  signal.dispose();
});

test('no per-frame allocation: Wasm memory stays the same size over 10,000 steps', async () => {
  const own = await instantiate();
  const signal = createSignal(own);
  step(signal, loud, 0);
  const size = own.memory.buffer.byteLength;
  for (let i = 1; i <= 10000; i++) step(signal, clicks(2)(i * DT), i * DT);
  assert.equal(own.memory.buffer.byteLength, size);
  signal.dispose();
});

test('dispose is idempotent and stops the signal', () => {
  const signal = createSignal(exports);
  signal.dispose();
  signal.dispose();
  assert.throws(() => signal.step({ sampleRate: RATE, fftSize: 2048, time: 0, delta: DT, storm: 1, release: 0.22, reducedMotion: false }), /disposed/);
});

test('a bolt on a gesture is logged at the gesture, not at the last flash', async () => {
  const kernel = (await WebAssembly.instantiate(await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url)))).instance.exports;
  // A sustained loud song: an ordinary hit at 5 s, weak ones, then two gestures at 20 s and 29 s.
  const n = 40 * 60, attacks = [[5, 0.5], [8, 0.3], [9, 0.3], [11, 0.3], [12, 0.3], [20, 0.95], [29, 0.95]];
  const cues = [0, 1 / 60, n, attacks.length];
  for (let c = 0; c < 5; c++) for (let k = 0; k < n; k++) cues.push(c === 0 ? 0.85 : 0.5); // 5 curves; loud 0.5
  cues.push(...attacks.map(([t]) => t), ...attacks.map(([, s]) => s));
  const song = [0.01, 1, 0.01, 1, 0.01, 1, 0.1, 0.5, 0, 0, 0, attacks.length, n, 1];
  assert.equal(song.length, SONG.length);
  const signal = createSignal(kernel);
  signal.useSong(Float32Array.from(song), Float32Array.from(cues), 1);
  // The host's log (main.js): releases, and each bolt at the latest release.
  const releases = [], bolts = [];
  let values = null, lastLightning = 0;
  for (let i = 0; i < n; i++) {
    signal.waveform.fill(0);
    const last = values;
    values = signal.step({ sampleRate: 48000, fftSize: 2048, time: i / 60, delta: 1 / 60, storm: 1, release: 0.22, reducedMotion: false });
    if (released(values, last)) releases.push(i / 60);
    if (values.lightning > 0 && lastLightning < 0.05 && values.lightning > lastLightning) bolts.push(releases.at(-1));
    lastLightning = values.lightning;
  }
  assert.deepEqual(bolts, [20, 29]);
  assert.ok(releases.includes(5) && releases.includes(20) && releases.includes(29), `${releases}`);
  signal.dispose();
});
