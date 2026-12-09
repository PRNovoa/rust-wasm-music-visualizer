// Tests del driver de presets con MI kernel real (wasm/the_eternal_kernel.wasm).
// Uso: node src/visualizers/the-eternal/scripts/build-wasm.mjs && node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CHANNELS, PRESETS, createPresetDriver } from '../presets.js';

const bytes = await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const kernel = instance.exports;

const quiet = { rms: 0, bass: 0, mid: 0, high: 0, onset: 0 };
const loud = { rms: 1, bass: 1, mid: 1, high: 1, onset: 1 };
const run = (driver, features, preset, seconds, hz = 60, reducedMotion = false) => {
  let out;
  for (let i = 0; i < Math.round(seconds * hz); i++) out = driver.update({ features, delta: 1 / hz, preset, reducedMotion });
  return out;
};

test('hay 5 presets con nombre y cada uno mueve al menos un canal conocido', () => {
  assert.deepEqual(PRESETS.map((p) => p.key), ['breath', 'ripple', 'pulse', 'sway', 'arms']);
  for (const preset of PRESETS) {
    assert.ok(preset.label && preset.description);
    assert.ok(preset.drives.length > 0);
    for (const drive of preset.drives) assert.ok(CHANNELS.includes(drive.channel), drive.channel);
  }
});

test('silencio → todos los canales en reposo (0)', () => {
  const driver = createPresetDriver(kernel);
  const out = run(driver, quiet, 'breath', 2);
  for (const channel of CHANNELS) assert.equal(out[channel], 0, channel);
});

test('cada preset mueve sus canales y deja quietos los demás', () => {
  for (const preset of PRESETS) {
    const out = run(createPresetDriver(kernel, preset.key), loud, preset.key, 2);
    const driven = new Set(preset.drives.map((d) => d.channel));
    for (const channel of CHANNELS) {
      if (driven.has(channel)) assert.ok(out[channel] > 0.5, `${preset.key}.${channel} = ${out[channel]}`);
      else assert.equal(out[channel], 0, `${preset.key} no debe mover ${channel}`);
    }
  }
});

test('los canales siempre quedan en 0..1, también con entradas hostiles', () => {
  const driver = createPresetDriver(kernel);
  for (const value of [Number.NaN, Infinity, -Infinity, -5, 5]) {
    const out = run(driver, { rms: value, bass: value, mid: value, high: value, onset: value }, 'arms', 0.2);
    for (const channel of CHANNELS) assert.ok(out[channel] >= 0 && out[channel] <= 1, `${channel} = ${out[channel]}`);
  }
});

test('cambiar de preset funde en ~0,4 s, sin saltos bruscos', () => {
  const driver = createPresetDriver(kernel);
  run(driver, loud, 'breath', 2);
  let previous = driver.update({ features: loud, delta: 1 / 60, preset: 'ripple', reducedMotion: false });
  let maxStep = 0;
  for (let i = 0; i < 120; i++) {
    const next = driver.update({ features: loud, delta: 1 / 60, preset: 'ripple', reducedMotion: false });
    for (const channel of CHANNELS) maxStep = Math.max(maxStep, Math.abs(next[channel] - previous[channel]));
    previous = next;
  }
  assert.ok(maxStep < 0.1, `salto máximo por frame: ${maxStep}`);
  assert.ok(previous.breathe < 0.05 && previous.wave > 0.5, 'tras 2 s solo queda el preset nuevo');
});

test('mismo resultado a 30 y a 144 Hz (segundos, no frames)', () => {
  const at = (hz) => run(createPresetDriver(kernel, 'pulse'), loud, 'pulse', 1, hz);
  const a = at(30);
  const b = at(144);
  for (const channel of CHANNELS) assert.ok(Math.abs(a[channel] - b[channel]) < 1e-3, channel);
});

test('movimiento reducido: amplitudes mínimas (≤ 15 %) en todos los presets', () => {
  for (const preset of PRESETS) {
    const out = run(createPresetDriver(kernel, preset.key), loud, preset.key, 2, 60, true);
    for (const channel of CHANNELS) assert.ok(out[channel] <= 0.15 + 1e-6, `${preset.key}.${channel} = ${out[channel]}`);
  }
});

test('reset vuelve al reposo al instante (seek, reinicio)', () => {
  const driver = createPresetDriver(kernel);
  run(driver, loud, 'pulse', 1);
  driver.reset();
  const out = driver.update({ features: quiet, delta: 0, preset: 'pulse', reducedMotion: false });
  for (const channel of CHANNELS) assert.equal(out[channel], 0, channel);
});

test('Arms: la palmada sale de los onsets y el estiramiento de la energía', () => {
  const clapOnly = run(createPresetDriver(kernel, 'arms'), { ...quiet, onset: 1 }, 'arms', 0.3);
  assert.ok(clapOnly.clap > 0.5 && clapOnly.stretch === 0, `onset → clap ${clapOnly.clap}, stretch ${clapOnly.stretch}`);
  const stretchOnly = run(createPresetDriver(kernel, 'arms'), { ...quiet, rms: 1 }, 'arms', 2);
  assert.ok(stretchOnly.stretch > 0.5 && stretchOnly.clap === 0, `rms → stretch ${stretchOnly.stretch}, clap ${stretchOnly.clap}`);
});
