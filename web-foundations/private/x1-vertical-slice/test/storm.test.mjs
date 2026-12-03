import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { silence } from '../src/features.js';
import { createStorm } from '../src/storm.js';

const bytes = await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url));
const kernel = (await WebAssembly.instantiate(bytes)).instance.exports;

const DT = 1 / 60;
const loud = { rms: 0.4, bass: 0.7, mid: 0.6, high: 0.5 };
const quiet = { rms: 0.4, bass: 0.05, mid: 0.6, high: 0.5 };

// Drive a storm through `seconds` of frames; `at(t)` returns the features for media time t.
function run(storm, { from = 0, seconds, at, reducedMotion = false, storm: intensity = 1, release = 0.22 }) {
  let values;
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    const time = from + i * DT;
    values = storm.step({ features: at(time), time, delta: DT, storm: intensity, release, reducedMotion });
  }
  return values;
}
// Bass bursts of `burst` seconds, `perSecond` times per second.
const clicks = (perSecond, burst = 0.1) => (t) => (t % (1 / perSecond)) < burst
  ? { rms: 0.5, bass: 1, mid: 0.3, high: 0.2 }
  : { rms: 0.5, bass: 0.05, mid: 0.3, high: 0.2 };

test('silence decays everything to rest', () => {
  const storm = createStorm(kernel);
  run(storm, { seconds: 20, at: () => loud });
  const values = run(storm, { from: 20, seconds: 10, at: silence });
  // Bass and strike are gone; only the slow tension term (0.25 * tension) still billows.
  assert.ok(values.cloth - 0.25 * values.tension < 0.01, `cloth ${values.cloth}`);
  assert.ok(run(storm, { from: 30, seconds: 10, at: silence }).cloth < 0.01);
  assert.ok(values.fireflies < 0.01, `fireflies ${values.fireflies}`);
  assert.ok(values.tension < 0.2, `tension ${values.tension}`);
  assert.equal(values.glow, kernel.glow(0));
  assert.equal(values.flash, 0);
});

test('reset clears tension, envelopes and lockout immediately', () => {
  const storm = createStorm(kernel);
  run(storm, { seconds: 15, at: clicks(2) });
  storm.reset();
  const values = storm.step({ features: silence(), time: 15, delta: DT, storm: 1, release: 0.22, reducedMotion: false });
  assert.equal(values.tension, 0);
  assert.equal(values.cloth, 0);
  assert.equal(values.strike, 0);
  assert.equal(values.onsets, 0);
  assert.equal(storm.events.length, 0);
  // Lockout cleared: a strike right after reset fires even though the last one was < 0.12 s ago.
  storm.step({ features: quiet, time: 15.01, delta: DT, storm: 1, release: 0.22, reducedMotion: false });
  assert.equal(storm.step({ features: loud, time: 15.02, delta: DT, storm: 1, release: 0.22, reducedMotion: false }).onsets, 1);
});

test('negative elapsed time after a loop wrap re-arms the detector', () => {
  const storm = createStorm(kernel);
  run(storm, { from: 99, seconds: 0.5, at: () => quiet });
  const warm = storm.events.length;
  const before = storm.step({ features: loud, time: 100, delta: DT, storm: 1, release: 0.22, reducedMotion: false }).onsets;
  assert.equal(before, warm + 1);
  // Half a second of quiet after the wrap, so only the negative elapsed time is under test.
  run(storm, { from: 1.5, seconds: 0.49, at: () => quiet });
  const after = storm.step({ features: loud, time: 2, delta: DT, storm: 1, release: 0.22, reducedMotion: false });
  assert.equal(after.onsets, before + 1);
  assert.deepEqual(storm.events.slice(-2).map((e) => e.mediaTime), [100, 2]);
});

test('never more than 3 flashes in any 1 s window', () => {
  const storm = createStorm(kernel);
  const flashes = [];
  let onsets = 0;
  for (let i = 0; i < 5 / DT; i++) {
    const time = i * DT;
    const values = storm.step({ features: clicks(8, 0.04)(time), time, delta: DT, storm: 1, release: 0.22, reducedMotion: false });
    if (values.flash) flashes.push(time);
    onsets = values.onsets;
  }
  assert.ok(onsets >= 30, `detector should still see most of 40 clicks, saw ${onsets}`);
  assert.ok(flashes.length > 0);
  for (const start of flashes) {
    assert.ok(flashes.filter((t) => t >= start && t < start + 1).length <= 3, `window at ${start}`);
  }
});

test('a 0.1 s frame gap equals ten 0.01 s frames within 1e-3 for tension', () => {
  const a = createStorm(kernel);
  const b = createStorm(kernel);
  for (const storm of [a, b]) run(storm, { seconds: 5, at: () => loud });
  const gap = a.step({ features: loud, time: 5.1, delta: 0.1, storm: 1, release: 0.22, reducedMotion: false });
  let steps;
  for (let i = 1; i <= 10; i++) {
    steps = b.step({ features: loud, time: 5 + i * 0.01, delta: 0.01, storm: 1, release: 0.22, reducedMotion: false });
  }
  assert.ok(Math.abs(gap.tension - steps.tension) < 1e-3, `${gap.tension} vs ${steps.tension}`);
  // A long background-tab gap is capped like any other frame.
  const capped = a.step({ features: loud, time: 60, delta: 30, storm: 1, release: 0.22, reducedMotion: false });
  assert.ok(capped.tension - gap.tension < 0.01);
});

test('reduced motion produces no flash and a slower strike', () => {
  const normal = createStorm(kernel);
  const reduced = createStorm(kernel);
  const peak = { normal: 0, reduced: 0 };
  let flashes = 0;
  for (let i = 0; i < 4 / DT; i++) {
    const time = i * DT;
    const n = normal.step({ features: clicks(1)(time), time, delta: DT, storm: 1, release: 0.22, reducedMotion: false });
    const r = reduced.step({ features: clicks(1)(time), time, delta: DT, storm: 1, release: 0.22, reducedMotion: true });
    flashes += r.flash;
    if (i < 0.1 / DT) { peak.normal = Math.max(peak.normal, n.strike); peak.reduced = Math.max(peak.reduced, r.strike); }
    for (const v of Object.values(r)) assert.ok(Number.isFinite(v));
  }
  assert.equal(flashes, 0);
  assert.equal(peak.normal, 1);
  assert.ok(peak.reduced < 0.3, `reduced strike should swell, not snap: ${peak.reduced}`);
  assert.equal(reduced.step({ features: silence(), time: 4, delta: DT, storm: 1, release: 0.22, reducedMotion: true }).onsets, 4);
});

test('storm intensity scales the build and hostile features stay in range', () => {
  const calm = run(createStorm(kernel), { seconds: 10, at: () => loud, storm: 0.25 });
  const wild = run(createStorm(kernel), { seconds: 10, at: () => loud, storm: 1.5 });
  assert.ok(wild.tension > calm.tension * 2);
  const storm = createStorm(kernel);
  const hostile = { rms: NaN, bass: Infinity, mid: -5, high: 100 };
  const values = storm.step({ features: hostile, time: NaN, delta: NaN, storm: NaN, release: NaN, reducedMotion: false });
  for (const [key, value] of Object.entries(values)) assert.ok(Number.isFinite(value), `${key} = ${value}`);
});
