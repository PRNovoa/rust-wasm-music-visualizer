// Frontera Wasm: carga MI binario real y repite las garantías clave de los tests nativos.
// Patrón copiado de test/wasm-boundary.mjs del host, adaptado a mis exports.
// Uso: node src/visualizers/the-eternal/scripts/build-wasm.mjs && node src/visualizers/the-eternal/test/wasm-boundary.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const bytes = await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const { envelope, shape, tentacle_wave, glow, spring_pos, spring_vel, health } = instance.exports;
for (const fn of [envelope, shape, tentacle_wave, glow, spring_pos, spring_vel, health]) assert.equal(typeof fn, 'function');

const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
const inRange = (v, min, max) => Number.isFinite(v) && v >= min - 1e-6 && v <= max + 1e-6;
for (const a of hostile) for (const b of hostile) for (const c of hostile) {
  assert.ok(inRange(envelope(a, b, c, c, c), 0, 1), `envelope(${a},${b},${c})`);
  assert.ok(inRange(shape(a, b, c), 0, 1), `shape(${a},${b},${c})`);
  assert.ok(inRange(tentacle_wave(a, b, c), -0.6, 0.6), `tentacle_wave(${a},${b},${c})`);
  assert.ok(inRange(glow(a, b, c), 0.2, 2.5), `glow(${a},${b},${c})`);
  assert.ok(inRange(health(a, b, c, c), 0, 1), `health(${a},${b},${c})`);
  assert.ok(Number.isFinite(spring_pos(a, b, c, c, c, c)) && Number.isFinite(spring_vel(a, b, c, c, c, c)), `spring(${a},${b},${c})`);
}

// Muelle (A2): exacto, así que igual a 30 y a 144 Hz; en silencio no se mueve; se calma en el objetivo.
const springRun = (hz) => {
  let p = 1, v = -2;
  for (let i = 0; i < hz; i++) { const np = spring_pos(p, v, 0.25, 1 / hz, 2.5, 0.3); v = spring_vel(p, v, 0.25, 1 / hz, 2.5, 0.3); p = np; }
  return [p, v];
};
assert.ok(Math.abs(springRun(30)[0] - springRun(144)[0]) < 1e-4, 'muelle dependiente de los frames');
assert.equal(spring_pos(0, 0, 0, 1 / 60, 3, 0.4), 0);
assert.equal(spring_vel(0, 0, 0, 1 / 60, 3, 0.4), 0);
// Vida (A2): el daño resta, nunca baja de 0, y se regenera en segundos.
assert.ok(Math.abs(health(1, 0.2, 0, 0.1) - 0.8) < 1e-6);
assert.equal(health(0.1, 0.5, 0, 0.1), 0);
assert.equal(health(0.5, -3, 0, 0), 0.5);

// Silencio → reposo.
assert.equal(envelope(0, 0, 1 / 60, 0.05, 0.5), 0);
assert.equal(shape(0, 0.1, 2), 0);
assert.equal(tentacle_wave(1.3, 1, 0), 0);
assert.equal(glow(0, 0.1, 2), Math.fround(0.2));
assert.equal(glow(NaN, 0.1, 2), Math.fround(0.2));

// Segundos, no frames: el mismo resultado a 30 y a 144 Hz.
const replay = (hz, start, target) => {
  let state = start;
  for (let i = 0; i < hz; i++) state = envelope(state, target, 1 / hz, 0.05, 0.5);
  return state;
};
assert.ok(Math.abs(replay(30, 0, 0.8) - replay(144, 0, 0.8)) < 1e-4, 'subida dependiente de los frames');
assert.ok(Math.abs(replay(30, 1, 0.2) - replay(144, 1, 0.2)) < 1e-4, 'bajada dependiente de los frames');

// No lineal: suave mueve poco, fuerte mueve mucho.
assert.ok(shape(1, 0.1, 2) - shape(0.9, 0.1, 2) > 3 * (shape(0.3, 0.1, 2) - shape(0.2, 0.1, 2)));
console.log('The Eternal Wasm ABI: 7 exports, límites, silencio, 30/144 Hz, curva no lineal, muelle y vida OK');
