// Tests de la lógica de disparo (A2, decisiones 19, 38, 41 y 42). Sin gráficos.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import { HIT_PARTS, MAX_FLASHES_PER_S, createFiring, partForOnset } from '../firing.js';

/** Simula una canción: onsets (beatPulse = 1 durante un frame y cae) a `bpm` durante `seconds`. */
function play(firing, { seconds, bpm = 120, energy = 0.8, hz = 60, active = true, reducedMotion = false, startTime = 0 }) {
  const out = { lasers: [], tracers: 0 };
  const period = 60 / bpm;
  let nextOnset = startTime;
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    const time = startTime + i / hz;
    let onsetPulse = 0;
    if (time >= nextOnset) { onsetPulse = 1; nextOnset += period; }
    const shots = firing.update({ onsetPulse, energy, time, delta: 1 / hz, active, reducedMotion });
    out.lasers.push(...shots.lasers.map((l) => ({ ...l, time })));
    out.tracers += shots.tracers;
  }
  return out;
}

test('un láser en cada onset de graves, ni uno más', () => {
  const { lasers } = play(createFiring(), { seconds: 4, bpm: 120 });
  assert.equal(lasers.length, 8);
  for (const laser of lasers) assert.ok(HIT_PARTS.includes(laser.part), laser.part);
});

test('blancos repetibles: la misma canción da las mismas partes, también tras un seek', () => {
  const a = play(createFiring(), { seconds: 6 }).lasers.map((l) => l.part);
  const b = play(createFiring(), { seconds: 6 }).lasers.map((l) => l.part);
  assert.deepEqual(a, b);
  assert.ok(new Set(a).size >= 3, `varía de parte: ${a}`);
  // La parte depende del instante del onset en la pista, no de cuántos disparos llevamos.
  assert.equal(partForOnset(2.5), partForOnset(2.5));
  const afterSeek = play(createFiring(), { seconds: 2, startTime: 3 }).lasers;
  const fromStart = play(createFiring(), { seconds: 5 }).lasers.filter((l) => l.time >= 3);
  assert.deepEqual(afterSeek.map((l) => l.part), fromStart.map((l) => l.part));
});

test('seguridad: como mucho 3 destellos por segundo aunque haya más onsets; el láser dispara igual', () => {
  const { lasers } = play(createFiring(), { seconds: 4, bpm: 300 });
  assert.equal(lasers.length, 20, 'todos los onsets disparan');
  const flashes = lasers.filter((l) => l.flash).map((l) => l.time);
  assert.equal(MAX_FLASHES_PER_S, 3);
  for (let i = 0; i < flashes.length; i++) {
    const inWindow = flashes.filter((t) => t >= flashes[i] && t < flashes[i] + 1);
    assert.ok(inWindow.length <= 3, `${inWindow.length} destellos en 1 s desde ${flashes[i]}`);
  }
  assert.ok(flashes.length >= 10, 'sí hay destellos, hasta el límite');
});

test('movimiento reducido: sin destellos', () => {
  const { lasers } = play(createFiring(), { seconds: 4, reducedMotion: true });
  assert.equal(lasers.length, 8);
  assert.ok(lasers.every((l) => !l.flash));
});

test('trazadoras con la energía: hasta 10 por segundo, ninguna sin energía', () => {
  assert.equal(play(createFiring(), { seconds: 3, energy: 0 }).tracers, 0);
  const full = play(createFiring(), { seconds: 3, energy: 1 }).tracers;
  const half = play(createFiring(), { seconds: 3, energy: 0.5 }).tracers;
  assert.ok(full >= 29 && full <= 30, `energía plena: ${full} en 3 s`);
  assert.ok(half >= 14 && half <= 15, `media energía: ${half}`);
});

test('sin modo nave o sin música no se dispara nada, y al volver no sale una ráfaga acumulada', () => {
  const firing = createFiring();
  const idle = play(firing, { seconds: 3, active: false });
  assert.deepEqual([idle.lasers.length, idle.tracers], [0, 0]);
  const resumed = play(firing, { seconds: 0.05, energy: 1 });
  assert.ok(resumed.tracers <= 1, `sin ráfaga: ${resumed.tracers}`);
});

test('entradas hostiles no disparan ni rompen', () => {
  const firing = createFiring();
  const shots = firing.update({ onsetPulse: Number.NaN, energy: Infinity, time: Number.NaN, delta: -1, active: true, reducedMotion: false });
  assert.deepEqual(shots, { lasers: [], tracers: 0, onset: false });
});

test('A3: devuelve onset=true solo en el frame del onset, también fuera de la nave', () => {
  const firing = createFiring();
  const step = (pulse, active) => firing.update({ onsetPulse: pulse, energy: 0, time: 1, delta: 1 / 60, active, reducedMotion: false }).onset;
  assert.equal(step(0, false), false);
  assert.equal(step(1, false), true);
  assert.equal(step(1, false), false, 'sigue alto: no es otro onset');
  assert.equal(step(0.5, true), false);
  assert.equal(step(1, true), true);
});
