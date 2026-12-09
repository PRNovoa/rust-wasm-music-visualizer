// Tests del driver de presets con MI kernel real (wasm/the_eternal_kernel.wasm).
// Uso: node src/visualizers/the-eternal/scripts/build-wasm.mjs && node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CHANNELS, DEFAULT_PRESET, PRESETS, createPresetDriver } from '../presets.js';

const bytes = await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const kernel = instance.exports;

const quiet = { rms: 0, bass: 0, mid: 0, high: 0, onset: 0 };
const loud = { rms: 1, bass: 1, mid: 1, high: 1, onset: 1 };
const run = (driver, features, preset, seconds, { hz = 60, reducedMotion = false, bpm = 0 } = {}) => {
  let out;
  for (let i = 0; i < Math.round(seconds * hz); i++) out = driver.update({ features, delta: 1 / hz, preset, reducedMotion, bpm });
  return out;
};

test('quedan 3 presets: Pulse, Arms y Pulse + Arms (por defecto)', () => {
  assert.deepEqual(PRESETS.map((p) => p.key), ['pulse', 'arms', 'pulse-arms']);
  assert.equal(DEFAULT_PRESET, 'pulse-arms');
  for (const preset of PRESETS) {
    assert.ok(preset.label && preset.description && preset.perception);
    for (const drive of preset.drives) assert.ok(CHANNELS.includes(drive.channel), drive.channel);
  }
});

test('los 3 presets llevan el aleteo de vuelo (wave), y la combinación suma los canales de los otros dos', () => {
  const driven = (key) => new Set(PRESETS.find((p) => p.key === key).drives.map((d) => d.channel));
  for (const preset of PRESETS) assert.ok(driven(preset.key).has('wave'), `${preset.key} aletea`);
  assert.deepEqual([...driven('pulse')].sort(), ['pulse', 'wave']);
  assert.deepEqual([...driven('arms')].sort(), ['clap', 'stretch', 'wave']);
  assert.deepEqual([...driven('pulse-arms')].sort(), ['clap', 'pulse', 'stretch', 'wave']);
});

test('silencio → todos los canales en reposo (0)', () => {
  const out = run(createPresetDriver(kernel), quiet, DEFAULT_PRESET, 2);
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

test('Arms: la palmada sale de los onsets y el estiramiento de la energía', () => {
  const clapOnly = run(createPresetDriver(kernel, 'arms'), { ...quiet, onset: 1 }, 'arms', 0.3);
  assert.ok(clapOnly.clap > 0.5 && clapOnly.stretch === 0, `onset → clap ${clapOnly.clap}, stretch ${clapOnly.stretch}`);
  const stretchOnly = run(createPresetDriver(kernel, 'arms'), { ...quiet, rms: 1 }, 'arms', 2);
  assert.ok(stretchOnly.stretch > 0.5 && stretchOnly.clap === 0, `rms → stretch ${stretchOnly.stretch}, clap ${stretchOnly.clap}`);
});

test('el aleteo se termina: tras callar la música la fuerza cae despacio (caída ≥ 1 s)', () => {
  const driver = createPresetDriver(kernel, 'pulse');
  run(driver, loud, 'pulse', 2);
  const after = run(driver, quiet, 'pulse', 0.5).wave;
  assert.ok(after > 0.3, `medio segundo después aún aletea: ${after}`);
});

test('los canales siempre quedan en 0..1, también con entradas hostiles', () => {
  const driver = createPresetDriver(kernel);
  for (const value of [Number.NaN, Infinity, -Infinity, -5, 5]) {
    const out = run(driver, { rms: value, bass: value, mid: value, high: value, onset: value }, 'pulse-arms', 0.2, { bpm: value });
    for (const channel of CHANNELS) assert.ok(out[channel] >= 0 && out[channel] <= 1, `${channel} = ${out[channel]}`);
    assert.ok(Number.isFinite(out.phase), `fase finita con bpm ${value}`);
  }
});

test('cambiar de preset funde sin saltos bruscos', () => {
  const driver = createPresetDriver(kernel, 'pulse');
  run(driver, loud, 'pulse', 2);
  let previous = driver.update({ features: loud, delta: 1 / 60, preset: 'arms', reducedMotion: false, bpm: 0 });
  let maxStep = 0;
  for (let i = 0; i < 120; i++) {
    const next = driver.update({ features: loud, delta: 1 / 60, preset: 'arms', reducedMotion: false, bpm: 0 });
    for (const channel of CHANNELS) maxStep = Math.max(maxStep, Math.abs(next[channel] - previous[channel]));
    previous = next;
  }
  assert.ok(maxStep < 0.1, `salto máximo por frame: ${maxStep}`);
  assert.ok(previous.pulse < 0.05 && previous.clap > 0.5, 'tras 2 s solo queda el preset nuevo');
});

// ---------- Fase del aleteo: 1 aleteo completo (2π) cada 2 golpes del BPM del host ----------

const TAU = Math.PI * 2;
const phaseAfter = (seconds, bpm, hz = 60) => run(createPresetDriver(kernel), loud, DEFAULT_PRESET, seconds, { hz, bpm }).phase;
/** Distancia angular más corta entre dos fases (0..π). */
const apart = (a, b) => { const d = (((b - a) % TAU) + TAU) % TAU; return Math.min(d, TAU - d); };

test('a 120 BPM (2 golpes por segundo) el aleteo da 1 vuelta por segundo', () => {
  assert.ok(apart(0, phaseAfter(0.5, 120)) > Math.PI - 1e-3, 'medio segundo = 1 golpe = media vuelta');
  assert.ok(Math.abs(apart(0, phaseAfter(0.25, 120)) - Math.PI / 2) < 1e-3, 'un cuarto de segundo = un cuarto de vuelta');
});

test('a 60 BPM un aleteo dura 2 s (2 golpes); sin BPM va a un ritmo lento fijo de 0,4 vueltas/s', () => {
  assert.ok(apart(0, phaseAfter(1, 60)) > Math.PI - 1e-3, '1 s a 60 BPM = 1 golpe = media vuelta');
  assert.ok(Math.abs(apart(0, phaseAfter(0.5, 0)) - 0.2 * TAU) < 1e-3, 'sin BPM: 0,4 vueltas/s');
});

test('la fase usa segundos, no frames: igual a 30 y a 144 Hz', () => {
  // 1 s: número entero de frames a las dos frecuencias (0,9 s a 144 Hz serían 129,6 frames).
  assert.ok(apart(phaseAfter(1, 110, 30), phaseAfter(1, 110, 144)) < 1e-3);
});

test('si cambia el BPM, la fase sigue sin saltar', () => {
  const driver = createPresetDriver(kernel);
  const a = run(driver, loud, DEFAULT_PRESET, 1, { bpm: 100 }).phase;
  const b = driver.update({ features: loud, delta: 1 / 60, preset: DEFAULT_PRESET, reducedMotion: false, bpm: 160 }).phase;
  // Sin salto: el paso es exactamente el avance normal de un frame al BPM nuevo (π · 160/60 · 1/60).
  const expected = (Math.PI * 160) / 60 / 60;
  assert.ok(Math.abs(apart(a, b) - expected) < 1e-6, `paso ${apart(a, b)} frente a ${expected}`);
});

test('movimiento reducido: amplitudes mínimas (≤ 15 %) en todos los presets', () => {
  for (const preset of PRESETS) {
    const out = run(createPresetDriver(kernel, preset.key), loud, preset.key, 2, { reducedMotion: true });
    for (const channel of CHANNELS) assert.ok(out[channel] <= 0.15 + 1e-6, `${preset.key}.${channel} = ${out[channel]}`);
  }
});

test('reset vuelve al reposo al instante (seek, reinicio), con la fase a 0', () => {
  const driver = createPresetDriver(kernel);
  run(driver, loud, DEFAULT_PRESET, 1, { bpm: 120 });
  driver.reset();
  const out = driver.update({ features: quiet, delta: 0, preset: DEFAULT_PRESET, reducedMotion: false, bpm: 120 });
  for (const channel of CHANNELS) assert.equal(out[channel], 0, channel);
  assert.equal(out.phase, 0);
});
