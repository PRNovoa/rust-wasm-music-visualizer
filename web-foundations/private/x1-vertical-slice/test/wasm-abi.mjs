import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const k = instance.exports;
const names = ['smooth', 'envelope', 'onset_baseline', 'bass_peak', 'onset', 'flash_allowed', 'strike', 'tension',
  'intensity', 'cloth', 'glow', 'fireflies', 'fog_density', 'strike_light', 'moonbeam', 'emissive', 'fog_cards',
  'float_curve', 'lightning', 'mist_opacity'];
const signalNames = ['signal_new', 'signal_free', 'signal_waveform', 'signal_spectrum', 'signal_step', 'signal_reset', 'swarm_new', 'swarm_free', 'swarm_step', 'quality_new', 'quality_free', 'quality_step', 'camera_new', 'camera_free', 'camera_step'];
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
      inRange(k.strike(a, b, c), 0, 1, 'strike');
      inRange(k.tension(a, b, c), 0, 1, 'tension');
      inRange(k.strike_light(a, b, c, a), 0, 14.8, 'strike_light');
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
assert.equal(k.signal_step(0, 48000, 2048, 0, 0.016, 1, 0.22, 0), 0, 'null signal returns null');
k.signal_reset(0);
k.signal_free(0);
const signal = k.signal_new();
new Float32Array(k.memory.buffer, k.signal_waveform(signal), 2048).fill(NaN);
new Float32Array(k.memory.buffer, k.signal_spectrum(signal), 1024).fill(Infinity);
for (const a of hostile) {
  for (const b of hostile) {
    const out = new Float32Array(k.memory.buffer, k.signal_step(signal, a, b, a, b, a, b, a), 30);
    assert.ok(out.every(Number.isFinite), `signal_step(${a}, ${b}) = ${out}`);
  }
}
k.signal_free(signal);
const fresh = k.signal_new();
const jumped = (time) => new Float32Array(k.memory.buffer, k.signal_step(fresh, 48000, 2048, time, 1 / 60, 1, 0.22, 0), 30)[18];
assert.deepEqual([jumped(100), jumped(100.02), jumped(3), jumped(3.02)], [0, 0, 1, 0], 'a loop wrap reports jumped once');
k.signal_free(fresh);
// Swarm ABI: null ignored, hostile time and values stay finite, count is clamped.
assert.equal(k.swarm_step(0, 1, 0.5, 0.5, 0, 300), 0, 'null swarm returns null');
k.swarm_free(0);
const swarm = k.swarm_new(427);
for (const a of hostile) {
  const out = new Float32Array(k.memory.buffer, k.swarm_step(swarm, a, a, a, 0, 1e6), 300 * 19 + 16);
  assert.ok(out.every(Number.isFinite), `swarm_step(${a})`);
}
k.swarm_free(swarm);
// Quality ABI: null ignored, hostile arguments stay finite, pixel ratio stays in 0.5..1.5.
assert.equal(k.quality_step(0, 0.016, 1, 1280, 1, -1, 720, 1, 0), 0, 'null quality returns null');
k.quality_free(0);
const stats = k.quality_new();
for (const a of hostile) {
  const out = new Float32Array(k.memory.buffer, k.quality_step(stats, a, a, a, a, a, a, a, a), 17);
  assert.ok(out.every(Number.isFinite) && out[2] >= 0.5 && out[2] <= 1.5, `quality_step(${a}) = ${out}`);
  assert.ok(out[13] >= 0 && out[13] <= 0.5 && out[14] >= 0 && out[14] <= 1, `letterbox/reveal(${a}) = ${out}`);
}
k.quality_free(stats);
// Camera ABI: null ignored, hostile time, nudge and aspect stay finite.
assert.equal(k.camera_step(0, 0, 0.016, 0, 0, 0, 0, 0, 1.5), 0, 'null camera returns null');
k.camera_free(0);
const camera = k.camera_new();
for (const a of hostile) {
  for (const b of hostile) {
    const out = new Float32Array(k.memory.buffer, k.camera_step(camera, a, b, a, b, a, b, a, b), 6);
    assert.ok(out.every(Number.isFinite), `camera_step(${a}, ${b}) = ${out}`);
  }
}
k.camera_free(camera);
console.log(`Wasm ABI: ${names.length + signalNames.length} exports, finite bounds, binary onset, replay and frame-rate invariance passed`);
