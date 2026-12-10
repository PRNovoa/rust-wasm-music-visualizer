import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { OUTPUT } from '../src/signal.js';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const k = instance.exports;
const names = ['smooth', 'envelope', 'onset_baseline', 'bass_peak', 'onset', 'flash_allowed', 'tension',
  'intensity', 'cloth', 'glow', 'fireflies', 'fog_density', 'strike_light', 'moonbeam', 'emissive', 'fog_cards',
  'float_curve', 'lightning', 'mist_opacity'];
const signalNames = ['signal_new', 'signal_free', 'signal_waveform', 'signal_spectrum', 'signal_step', 'signal_reset', 'swarm_new', 'swarm_free', 'swarm_step', 'quality_new', 'quality_free', 'quality_step', 'camera_new', 'camera_free', 'camera_step', 'prescan_new', 'prescan_free', 'prescan_input', 'prescan_push', 'prescan_finish', 'prescan_cues', 'prescan_cues_len', 'signal_song_input', 'signal_song', 'signal_cues_input', 'signal_cues', 'foliage_bend', 'foliage_push', 'foliage_kick', 'foliage_open',
  'swarm_values', 'swarm_reseed', 'swarm_clear_transients', 'swarm_perch_input', 'swarm_perch_commit', 'swarm_anchor_input', 'swarm_set_pose', 'swarm_count'];
const OUTPUT_LEN = 64; // 32 scene values + 14 light/pulse/wind/clocks/flare + forward + 14 pulse/breath/warmth (rust/src/scene_effects.rs) + reach, unfurl, gather
assert.equal(OUTPUT.length, OUTPUT_LEN, 'the JS mirror names every Rust output');
// The complete ordered contract (.agent-context/12F-PLAN.md "Output contract"; also in signal.test.mjs).
assert.deepEqual(OUTPUT, ['rms', 'bass', 'mid', 'high', 'cloth', 'glow', 'fireflies', 'fogDensity', 'strike',
  'tension', 'flash', 'onsets', 'fired', 'hover', 'strikeLight', 'moonbeam', 'emissive', 'fogCards', 'jumped',
  'tilt', 'sway', 'beatPeriod', 'tempoConfidence', 'beatPhase', 'downbeat', 'downbeatConfidence', 'floatPhase',
  'lightning', 'mistDrift', 'mistOpacity', 'intensity', 'atmosphere',
  'auraOpacity', 'windPhase', 'windStrength',
  'pulseRadius0', 'pulseRadius1', 'pulseRadius2', 'pulseRadius3',
  'pulseOpacity0', 'pulseOpacity1', 'pulseOpacity2', 'pulseOpacity3',
  'clothPhase', 'flutterPhase', 'flare', 'forward',
  'pulseAge0', 'pulseAge1', 'pulseAge2', 'pulseAge3', 'pulseStrength0', 'pulseStrength1', 'pulseStrength2', 'pulseStrength3',
  'breathRadius', 'breathEnd', 'breathAge', 'breathStrength', 'warmRadius', 'warmLevel', 'reach', 'unfurl', 'gather']);
for (const name of [...names, ...signalNames]) assert.equal(typeof k[name], 'function', `missing export ${name}`);
assert.ok(k.memory instanceof WebAssembly.Memory, 'kernel must export its memory');

const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
const inRange = (value, min, max, label) =>
  assert.ok(Number.isFinite(value) && value >= min - 1e-6 && value <= max + 1e-6, `${label} = ${value}`);
const binary = (value, label) => assert.ok(value === 0 || value === 1, `${label} = ${value}`);

for (const a of hostile) {
  inRange(k.glow(a), 0.15, 2.4, 'glow');
  inRange(k.fireflies(a), 0, 1, 'fireflies');
  inRange(k.fog_density(a), 0.035, 0.08, 'fog_density');
  inRange(k.moonbeam(a), 0.35, 0.95, 'moonbeam');
  inRange(k.emissive(a), 0.3, 1.5, 'emissive');
  inRange(k.float_curve(a), -1, 1, 'float_curve');
  inRange(k.mist_opacity(a), 0.12, 0.32, 'mist_opacity');
  inRange(k.fog_cards(a), 0, 0.35, 'fog_cards');
  binary(k.flash_allowed(a), 'flash_allowed');
  for (const b of hostile) {
    inRange(k.intensity(a, b), 0, 1, 'intensity');
    inRange(k.cloth(a, b), 0, 1, 'cloth');
    inRange(k.lightning(a, b), 0, 1, 'lightning');
    for (const c of hostile) {
      inRange(k.onset_baseline(a, b, c), 0, 1, 'onset_baseline');
      inRange(k.bass_peak(a, b, c), 0, 1, 'bass_peak');
      inRange(k.tension(a, b, c), 0, 1, 'tension');
      inRange(k.strike_light(a, b, c), 0, 7.3, 'strike_light');
      for (const d of hostile) {
        inRange(k.smooth(a, b, c, d), 0, 1, 'smooth');
        for (const e of hostile) {
          inRange(k.envelope(a, b, c, d, e), 0, 1, 'envelope');
          binary(k.onset(a, b, c, d, e), 'onset');
        }
      }
    }
  }
}

const replay = (hz, step) => {
  let state = 0;
  for (let i = 0; i < hz; i++) state = step(state, 1 / hz);
  return state;
};
for (const [label, step] of [
  ['smooth', (s, dt) => k.smooth(s, 0.8, dt, 0.22)],
  ['envelope', (s, dt) => k.envelope(s, 0.8, dt, 0.05, 0.6)],
  ['tension', (s, dt) => k.tension(s, 0.8, dt)],
]) {
  assert.ok(Math.abs(replay(30, step) - replay(144, step)) < 1e-4, `${label} must use seconds, not frames`);
  assert.equal(replay(60, step), replay(60, step), `${label} must replay identically`);
}
assert.equal(k.smooth(0.4, 1, 0, 0.22), Math.fround(0.4));
assert.equal(k.onset(0.6, 0.05, 0.05, -3, 0.3), 1, 'negative elapsed re-arms the detector');
assert.equal(k.onset(0.6, 0.05, 0.05, 1, 0), 0, 'silence never fires');
assert.equal(k.flash_allowed(0.33), 0);
assert.equal(k.glow(0), k.glow(NaN));
// Signal ABI: null pointers are ignored, hostile buffers and arguments stay finite.
assert.equal(k.signal_step(0, 48000, 2048, 0, 0.016, 1, 0.22, 0, 0), 0, 'null signal returns null');
k.signal_reset(0);
k.signal_free(0);
for (const name of ['signal_waveform', 'signal_spectrum', 'signal_song_input', 'prescan_input']) assert.equal(k[name](0), 0, `null ${name}`);
assert.equal(k.prescan_finish(0, 1, 0.22), 0, 'null prescan_finish');
k.signal_song(0, 0.7); k.prescan_push(0, 10); k.prescan_free(0);
const signal = k.signal_new();
new Float32Array(k.memory.buffer, k.signal_waveform(signal), 2048).fill(NaN);
new Float32Array(k.memory.buffer, k.signal_spectrum(signal), 1024).fill(Infinity);
for (const a of hostile) {
  for (const b of hostile) {
    const out = new Float32Array(k.memory.buffer, k.signal_step(signal, a, b, a, b, a, b, a, b), OUTPUT_LEN);
    assert.ok(out.every(Number.isFinite), `signal_step(${a}, ${b}) = ${out}`);
    const fx = out.slice(32);
    inRange(fx[0], 0, 0.35, 'auraOpacity');
    inRange(fx[1], 0, 2 * Math.PI, 'windPhase'); inRange(fx[2], 0, 1, 'windStrength');
    for (let i = 0; i < 4; i++) {
      inRange(fx[3 + i], 0, 6.5, 'pulseRadius'); inRange(fx[7 + i], 0, 0.35, 'pulseOpacity');
    }
    inRange(fx[11], 0, 2 * Math.PI, 'clothPhase'); inRange(fx[12], 0, 2 * Math.PI, 'flutterPhase');
    inRange(fx[13], 0, 1, 'flare');
  }
}
// 10,000 live frames of a loud click track (accents, pulses, wind): memory never grows.
const signalPages = k.memory.buffer.byteLength;
const wave = () => new Float32Array(k.memory.buffer, k.signal_waveform(signal), 2048);
for (let i = 0; i < 10000; i++) {
  wave().fill(i % 30 < 3 ? 0.8 : 0.01);
  k.signal_step(signal, 48000, 2048, i / 60, 1 / 60, 1, 0.22, 0, 0);
}
assert.equal(k.memory.buffer.byteLength, signalPages, "signal_step allocates nothing per frame");
k.signal_free(signal);
const fresh = k.signal_new();
const jumped = (time) => new Float32Array(k.memory.buffer, k.signal_step(fresh, 48000, 2048, time, 1 / 60, 1, 0.22, 0, 0), OUTPUT_LEN)[18];
assert.deepEqual([jumped(100), jumped(100.02), jumped(3), jumped(3.02)], [0, 0, 1, 0], 'a loop wrap reports jumped once');
// Cue timeline ABI: null ignored, impossible lengths and contents refused, a valid one used,
// and stepping with it does not grow memory.
assert.equal(k.signal_cues_input(0, 10), 0, 'null signal');
assert.equal(k.signal_cues(0), 0);
assert.equal(k.prescan_cues(0), 0);
assert.equal(k.prescan_cues_len(0), 0);
assert.equal(k.signal_cues_input(fresh, 2), 0, 'shorter than the header');
assert.equal(k.signal_cues_input(fresh, 0xffffffff), 0, 'over the one-hour limit');
const timeline = (data) => {
  const at = k.signal_cues_input(fresh, data.length);
  new Float32Array(k.memory.buffer, at, data.length).set(data);
  return k.signal_cues(fresh);
};
const frames = 600, curve = Array(5 * frames).fill(0.5); // intensity, mid, high, rhythm, loud
assert.equal(timeline([0, 1 / 60, frames, 1, ...curve, 2, 0.8]), 1, 'a valid timeline is used');
for (const bad of [[NaN, 1 / 60, frames, 1, ...curve, 2, 0.8], [0, 1 / 60, frames, 1, ...curve, 2, 1.5], [0, 1 / 60, frames, 2, ...curve, 3, 2, 0.5, 0.5]]) {
  assert.equal(timeline(bad), 0, `refused: ${bad.slice(0, 4)}`);
}
assert.equal(timeline([0, 1 / 60, frames, 1, ...curve, 2, 0.8]), 1);
const pages = k.memory.buffer.byteLength;
for (let i = 0; i < 10000; i++) k.signal_step(fresh, 48000, 2048, (i % 600) / 60, 1 / 60, 1, 0.22, 0, 0.03);
assert.equal(k.memory.buffer.byteLength, pages, 'signal steps with a timeline do not grow Wasm memory');
k.signal_free(fresh);
// Foliage ABI: hostile arguments stay finite, an unknown axis is 0.
for (const a of hostile) {
  for (const axis of [0, 1, 2]) {
    assert.ok(Number.isFinite(k.foliage_push(axis, a, 1, a, a, a, a, a)), `foliage_push(${a})`);
    assert.ok(Number.isFinite(k.foliage_kick(axis, 1, a, a, a, a, a)), `foliage_kick(${a})`);
    assert.ok(Number.isFinite(k.foliage_open(axis, a, a, a, a, a)), `foliage_open(${a})`);
  }
}
assert.equal(k.foliage_push(7, 2, 0, 1, 1, 6, 0.5, 1), 0);
// Swarm ABI: null ignored everywhere, hostile values, perches and pose stay finite, count is
// clamped, bad perch input lengths are refused, and 10,000 steps do not grow memory.
const SWARM_LEN = 300 * 19 + 16 + 196 * 19 + 1;
assert.equal(k.swarm_step(0, 1, 0, 300), 0, 'null swarm returns null');
for (const name of ['swarm_values', 'swarm_anchor_input']) assert.equal(k[name](0), 0, name);
assert.equal(k.swarm_perch_input(0, 4), 0);
assert.equal(k.swarm_perch_commit(0, 4), 0);
assert.equal(k.swarm_count(0, 0), 0, 'null swarm counts nothing');
k.swarm_reseed(0, 1); k.swarm_clear_transients(0); k.swarm_set_pose(0, 0, 0, 0, 0, 0, 0); k.swarm_free(0);
const swarm = k.swarm_new(427, NaN, Infinity, 0);
assert.equal(k.swarm_perch_input(swarm, 0), 0, 'no rows');
assert.equal(k.swarm_perch_input(swarm, 4097), 0, 'over the candidate limit');
const rows = k.swarm_perch_input(swarm, 3);
new Float32Array(k.memory.buffer, rows, 24).set([-3, 1, -3, -3, -3, 1.05, 1, 0, NaN, 1, 0, 0, 0, 1, 1, 0, -5, 1, -5, -5, -5, 1.05, 1, 0]);
assert.equal(k.swarm_perch_commit(swarm, 3), 2, 'the non-finite row is refused');
new Float32Array(k.memory.buffer, k.swarm_anchor_input(swarm), 12).fill(NaN);
k.swarm_set_pose(swarm, 0, 2, 0, 0, 0, 0);
for (const a of hostile) {
  new Float32Array(k.memory.buffer, k.swarm_values(swarm), OUTPUT_LEN).fill(a);
  for (const stepped of [0, 1]) {
    const out = new Float32Array(k.memory.buffer, k.swarm_step(swarm, stepped, a, 1e6), SWARM_LEN);
    assert.ok(out.every(Number.isFinite), `swarm_step(${a})`);
  }
}
const swarmPages = k.memory.buffer.byteLength;
const values = () => new Float32Array(k.memory.buffer, k.swarm_values(swarm), OUTPUT_LEN);
for (let i = 0; i < 10000; i++) {
  const v = values();
  v.fill(0);
  v[OUTPUT.indexOf('forward')] = 1 / 60;
  v[OUTPUT.indexOf('intensity')] = (i % 1200) / 1200;
  v[OUTPUT.indexOf('fireflies')] = 0.6;
  k.swarm_step(swarm, 1, 0, 300);
}
assert.equal(k.memory.buffer.byteLength, swarmPages, 'swarm_step allocates nothing per frame');
k.swarm_free(swarm);
// Quality ABI: null ignored, hostile arguments stay finite; 12 values (the authored scene and
// the view), pixel ratio in 0.5..1.5, letterbox 0..0.5, reveal 0..1.
assert.equal(k.quality_step(0, 0.016, 1280, 720, 1, 1, 0), 0, 'null quality returns null');
k.quality_free(0);
const stats = k.quality_new();
for (const a of hostile) {
  const out = new Float32Array(k.memory.buffer, k.quality_step(stats, a, a, a, a, a, a), 12);
  assert.ok(out.every(Number.isFinite) && out[0] >= 0.5 && out[0] <= 1.5, `quality_step(${a}) = ${out}`);
  assert.ok(out[8] >= 0 && out[8] <= 0.5 && out[9] >= 0 && out[9] <= 1, `letterbox/reveal(${a}) = ${out}`);
}
k.quality_free(stats);
// Camera ABI: null ignored, hostile time, nudge, aspect and tension stay finite; six floats.
assert.equal(k.camera_step(0, 0, 0.016, 0, 0, 0, 0, 0, 1.5, 0), 0, 'null camera returns null');
k.camera_free(0);
const camera = k.camera_new();
for (const a of hostile) {
  for (const b of hostile) {
    const out = new Float32Array(k.memory.buffer, k.camera_step(camera, a, b, a, b, a, b, a, b, a), 6);
    assert.ok(out.every(Number.isFinite), `camera_step(${a}, ${b}) = ${out}`);
    assert.ok(Math.hypot(out[0] - out[3], out[1] - out[4], out[2] - out[5]) <= 9 * 1.35 + 1e-3, `camera distance ${out}`);
    assert.deepEqual([...out.slice(3)].map((x) => Math.round(x * 1e4) / 1e4), [0, 1.9, 0], 'the target is Titania');
  }
}
// The same input sequence replays the same path, and 10,000 steps do not grow memory.
const path = () => {
  const c = k.camera_new(), out = [];
  for (let i = 0; i < 10000; i++) out.push(...new Float32Array(k.memory.buffer, k.camera_step(c, i / 60, 1 / 60, 0, 0, 0, 0, 0, 1.5, (i % 600) / 600), 6));
  k.camera_free(c);
  return out;
};
const cameraPages = k.memory.buffer.byteLength;
assert.deepEqual(path(), path(), 'camera replay');
assert.equal(k.memory.buffer.byteLength, cameraPages, 'camera steps do not grow Wasm memory');
k.camera_free(camera);
console.log(`Wasm ABI: ${names.length + signalNames.length} exports, finite bounds, binary onset, replay and frame-rate invariance passed`);
