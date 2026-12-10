// Checks the compiled kernel exactly as JavaScript sees it: exports, bounds, silence and replay.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const { smooth, wind, lean_velocity, lean_step, ripple, sunlight, assembly_twist } = instance.exports;
for (const fn of [smooth, wind, lean_velocity, lean_step, ripple, sunlight, assembly_twist]) assert.equal(typeof fn, 'function');

const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
const inside = (value, min, max) => Number.isFinite(value) && value >= min - 1e-6 && value <= max + 1e-6;
for (const input of hostile) {
  for (const previous of hostile) {
    assert.ok(inside(smooth(previous, input, 1 / 60, 0.22), 0, 1));
    assert.ok(inside(lean_velocity(previous, input, input, 1 / 60), -6, 6));
    assert.ok(inside(lean_step(previous, input, 1 / 60), -0.3, 0.75));
    assert.ok(inside(assembly_twist(input), 0, 0.55));
  }
  assert.ok(inside(wind(input, input), 0, 0.75));
  assert.ok(inside(ripple(input), 0, 0.18));
  assert.ok(inside(sunlight(input), 0.25, 1.6));
}

// Silence: no wind, no waves, the field goes back to rest by itself.
assert.equal(wind(0, 3), 0);
assert.ok(wind(0.13, 3) > 0.2, 'ordinary bass must visibly bend the wheat at the default strength');
assert.equal(ripple(0), 0);
let lean = 0.7;
let velocity = 0;
for (let i = 0; i < 180; i++) {
  velocity = lean_velocity(lean, velocity, wind(0, 3), 1 / 60);
  lean = lean_step(lean, velocity, 1 / 60);
}
assert.ok(Math.abs(lean) < 0.01, `stalks must settle in silence, got ${lean}`);

const replay = (hz) => {
  let state = 0;
  for (let i = 0; i < hz; i++) state = smooth(state, 0.8, 1 / hz, 0.22);
  return state;
};
assert.ok(Math.abs(replay(30) - replay(144)) < 1e-5, 'smoothing must use seconds, not frames');
assert.equal(replay(60), replay(60), 'same inputs must replay identically');
console.log('Wasm ABI: finite bounds, silence at rest, replay and frame-rate invariance passed');
