// Tests del respaldo de rendimiento (A3, decisión 64): automático por p95 del intervalo de frame, y forzable.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import { QUALITY, QUALITY_LEVELS, createQuality } from '../quality.js';

/** Alimenta `seconds` de frames de `ms` milisegundos. */
const feed = (quality, ms, seconds) => { for (let i = 0; i < Math.round((seconds * 1000) / ms); i++) quality.sample(ms / 1000); };

test('niveles: High > Medium > Low en pixel ratio, estrellas y chispas; Low sin trazadoras', () => {
  const { high, medium, low } = QUALITY_LEVELS;
  assert.deepEqual(high, { pixelRatio: 1.5, stars: 1, sparks: 1, tracers: true });
  assert.ok(medium.pixelRatio === 1 && medium.stars === 0.5 && medium.sparks === 0.5 && medium.tracers);
  assert.ok(low.pixelRatio === 0.75 && low.stars === 0.25 && low.sparks === 0.25 && !low.tracers);
});

test('Auto empieza en High y, con frames rápidos (16,7 ms), no baja', () => {
  const quality = createQuality();
  assert.equal(quality.mode, 'auto');
  feed(quality, 16.7, 20);
  assert.equal(quality.level, 'high');
  assert.ok(quality.p95 > 16 && quality.p95 < 17.5, `p95 ${quality.p95}`);
});

test('Auto: con p95 por encima de 33,3 ms baja UN nivel por ventana, tras una ventana de calentamiento, y se queda en Low', () => {
  const quality = createQuality();
  feed(quality, 50, QUALITY.windowSeconds); // calentamiento (compilar shaders, cargar el modelo): no cuenta
  assert.equal(quality.level, 'high');
  feed(quality, 50, QUALITY.windowSeconds);
  assert.equal(quality.level, 'medium');
  feed(quality, 50, QUALITY.windowSeconds);
  assert.equal(quality.level, 'low');
  feed(quality, 50, QUALITY.windowSeconds * 3);
  assert.equal(quality.level, 'low');
});

test('el p95 no se deja engañar por unos pocos tirones (menos del 5 %)', () => {
  const quality = createQuality();
  for (let w = 0; w < 4; w++) {
    for (let i = 0; i < 180; i++) quality.sample(i % 50 === 0 ? 0.1 : 1 / 60); // 2 % de frames de 100 ms
  }
  assert.equal(quality.level, 'high');
});

test('nunca sube sola: aunque luego vaya rápido, se queda donde bajó', () => {
  const quality = createQuality();
  feed(quality, 50, QUALITY.windowSeconds * 2);
  assert.equal(quality.level, 'medium');
  feed(quality, 10, QUALITY.windowSeconds * 5);
  assert.equal(quality.level, 'medium');
});

test('forzar un nivel ignora la medición; volver a Auto empieza de nuevo en High', () => {
  const quality = createQuality();
  quality.setMode('low');
  assert.equal(quality.level, 'low');
  feed(quality, 10, 10);
  assert.equal(quality.level, 'low');
  quality.setMode('high');
  feed(quality, 80, 20);
  assert.equal(quality.level, 'high');
  quality.setMode('auto');
  assert.equal(quality.level, 'high');
  assert.equal(quality.mode, 'auto');
});

test('entradas hostiles: NaN, negativos y pausas largas (pestaña oculta, > 1 s) no cuentan; modo desconocido = auto', () => {
  const quality = createQuality();
  for (let i = 0; i < 1000; i++) { quality.sample(Number.NaN); quality.sample(-1); quality.sample(5); }
  assert.equal(quality.level, 'high');
  assert.equal(quality.p95, 0);
  quality.setMode('ultra');
  assert.equal(quality.mode, 'auto');
});

test('settings devuelve los valores del nivel actual', () => {
  const quality = createQuality();
  quality.setMode('medium');
  assert.deepEqual(quality.settings, QUALITY_LEVELS.medium);
});
