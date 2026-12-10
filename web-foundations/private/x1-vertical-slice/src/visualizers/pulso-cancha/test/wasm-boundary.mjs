import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const {
  sim_reset,
  sim_step,
  sim_step_full,
  sim_ball_height,
  sim_floor_impact,
  sim_player_crouch,
  sim_arm_drive,
  sim_crossover,
  sim_crowd_cheer,
  sim_rim_glow,
  sim_court_glow,
  sim_onset_pulse,
  sim_onset_count,
  sim_onset_bpm,
} = instance.exports;

for (const fn of [
  sim_reset,
  sim_step,
  sim_step_full,
  sim_ball_height,
  sim_floor_impact,
  sim_player_crouch,
  sim_arm_drive,
  sim_crossover,
  sim_crowd_cheer,
  sim_rim_glow,
  sim_court_glow,
  sim_onset_pulse,
  sim_onset_count,
  sim_onset_bpm,
]) {
  assert.equal(typeof fn, 'function');
}

const snapshot = () => [
  sim_ball_height(),
  sim_floor_impact(),
  sim_player_crouch(),
  sim_arm_drive(),
  sim_crossover(),
  sim_crowd_cheer(),
  sim_rim_glow(),
  sim_court_glow(),
  sim_onset_pulse(),
];

const assertBounded = (arr) => {
  for (const v of arr) {
    assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `Value out of [0, 1]: ${v}`);
  }
};

// 1. Full-stroke dribble, mid-band crowd cheer, onset pulse & crossover
sim_reset();
sim_step_full(0.65, 0.95, 0.0, 0.0, 1 / 60, 0.3, 0.55, 1);
const first = snapshot();
assertBounded(first);
assert.ok(first[0] > 0, 'Basketball must lift off court on bass input');
assert.equal(first[6], 0, 'Pure bass input must not light treble rim_glow');
assert.equal(sim_onset_count(), 1, 'Initial bass step registers 1 attack onset');
assert.ok(sim_onset_pulse() > 0.8, 'Initial onset triggers visible onset_pulse');

// Sustained constant bass must NOT keep triggering false beat onsets
for (let i = 0; i < 180; i++) sim_step_full(0.65, 0.95, 0.0, 0.0, 1 / 60, 0.3, 0.55, 1);
assert.equal(sim_onset_count(), 1, 'Sustained flat bass must remain at 1 onset');
assert.ok(sim_onset_pulse() < 0.02, 'Onset LED pulse extinguishes during sustained bass');

// Mid-band lifts crowd_cheer
for (let i = 0; i < 45; i++) sim_step_full(0.3, 0.0, 0.9, 0.0, 1 / 60, 0.3, 0.55, 1);
assert.ok(sim_crowd_cheer() > 0.55, 'Mid-band vocals/melody must lift crowd_cheer');

let sawCrossover = false;
for (let i = 0; i < 140; i++) {
  sim_step_full(0.7, 0.85, 0.6, 0.85, 1 / 60, 0.25, 0.65, 1);
  const cur = snapshot();
  assertBounded(cur);
  if (cur[4] > 0.7) sawCrossover = true;
}
assert.ok(sawCrossover, 'Energized sequence must trigger hand crossover');

// 2. Hostile inputs across Wasm boundary
const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
for (const input of hostile) {
  for (const dt of [NaN, -1, 0, 1 / 60, 100, Infinity]) {
    const glow = sim_step_full(input, input, input, input, dt, input, input, 1);
    assert.ok(Number.isFinite(glow) && glow >= 0 && glow <= 1);
    assertBounded(snapshot());
  }
}

// 3. Prolonged silence settles cleanly at exact 0
sim_reset();
for (let i = 0; i < 60; i++) sim_step_full(0.8, 0.9, 0.8, 0.8, 1 / 60, 0.4, 0.6, 1);
assert.ok(sim_court_glow() > 0.3);
for (let i = 0; i < 600; i++) sim_step_full(0, 0, 0, 0, 1 / 60, 0.4, 0.6, 1);
assert.deepEqual(snapshot(), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
assert.equal(sim_onset_bpm(), 0);

// 4. Deterministic replay after sim_reset()
sim_reset();
sim_step_full(0.5, 0.85, 0.5, 0.4, 0.016, 0.35, 0.55, 1);
const runA = snapshot();
sim_step_full(1, 1, 1, 1, 50, 0, 1, 0);
sim_reset();
assert.deepEqual(snapshot(), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
sim_step_full(0.5, 0.85, 0.5, 0.4, 0.016, 0.35, 0.55, 1);
assert.deepEqual(snapshot(), runA);

console.log('Wasm ABI: 4-band physics, crowd cheer, onset A/B hysteresis, hostile bounds, silence and reset passed');
