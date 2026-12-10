import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Checks the compiled module itself, not the Rust source: names, bounds and replay.
const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const { smooth, bend_target, spring_position, spring_velocity } = instance.exports;
for (const fn of [smooth, bend_target, spring_position, spring_velocity]) assert.equal(typeof fn, 'function');

const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
const inside = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
for (const a of hostile) {
  assert.ok(inside(bend_target(a), 0, 1));
  for (const b of hostile) {
    assert.ok(inside(smooth(b, a, 1 / 60, 0.22), 0, 1));
    for (const c of hostile) {
      for (const d of hostile) {
        assert.ok(inside(spring_position(a, b, c, 1 / 60, d, 0.25), -2, 2));
        assert.ok(inside(spring_velocity(a, b, c, 1 / 60, 1, d), -128, 128));
        assert.ok(inside(spring_position(0.5, 0, 1, a, b, c), -2, 2));
      }
    }
  }
}

// Step one stem toward a constant target for one second at a given refresh rate.
const replay = (hz) => {
  let position = 0, velocity = 0;
  for (let i = 0; i < hz; i++) {
    const next = spring_position(position, velocity, 0.8, 1 / hz, 1.6, 0.25);
    velocity = spring_velocity(position, velocity, 0.8, 1 / hz, 1.6, 0.25);
    position = next;
  }
  return [position, velocity];
};
const [slow, fast] = [replay(30), replay(144)];
assert.ok(Math.abs(slow[0] - fast[0]) < 1e-4, 'the spring must use seconds, not frames');
assert.ok(Math.abs(slow[1] - fast[1]) < 1e-3, 'the spring must use seconds, not frames');
assert.deepEqual(replay(60), replay(60), 'same inputs must replay identically');

assert.equal(spring_position(0, 0, 0, 1 / 60, 0.8, 0.25), 0, 'silence at rest stays at rest');
assert.equal(spring_velocity(0, 0, 0, 1 / 60, 0.8, 0.25), 0, 'silence at rest stays at rest');
assert.equal(spring_position(0.4, 0.3, 1, 0, 1, 0.25), Math.fround(0.4), 'no time, no change');
assert.equal(bend_target(0), bend_target(NaN));
assert.equal(smooth(0.4, 1, 0, 0.22), Math.fround(0.4));
console.log('Wasm ABI: finite bounds, explicit state, replay and frame-rate invariance passed');
