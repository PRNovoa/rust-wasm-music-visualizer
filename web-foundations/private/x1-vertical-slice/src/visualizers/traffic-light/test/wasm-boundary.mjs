import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const { smooth, select_lamps, follow_peak, relative_level } = instance.exports;
for (const fn of [smooth, select_lamps, follow_peak, relative_level]) assert.equal(typeof fn, 'function');
const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
assert.equal(select_lamps(7, 0, 0, 0), 0, 'silence turns every lamp off');
assert.equal(select_lamps(0, 0.7, 0.1, 0.6), 5, 'bass + highs light red + green');
assert.equal(relative_level(0.03, follow_peak(0, 0.03, 1 / 60)), 1, 'a tone at its new peak is full strength');
for (const input of hostile) {
  for (const previous of hostile) assert.ok([0, 1, 2, 3, 4, 5, 6, 7].includes(select_lamps(previous, input, 0.5, input)));
  for (const other of hostile) {
    const peak = follow_peak(other, input, 1 / 60), level = relative_level(input, other);
    assert.ok(peak >= 0.01 - 1e-6 && peak <= 1 && level >= 0 && level <= 1, `peak ${peak} / level ${level} out of bounds`);
  }
  for (const previous of hostile) {
    const value = smooth(previous, input, 1 / 60, 0.22);
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
  }
}
const replay = (hz) => {
  let state = 0;
  for (let i = 0; i < hz; i++) state = smooth(state, 0.8, 1 / hz, 0.22);
  return state;
};
assert.ok(Math.abs(replay(30) - replay(144)) < 1e-5, 'smoothing must use seconds, not frames');
assert.equal(replay(60), replay(60), 'same inputs must replay identically');
assert.equal(smooth(0.4, 1, 0, 0.22), Math.fround(0.4));
console.log('Wasm ABI: finite bounds, explicit state, replay and frame-rate invariance passed');
