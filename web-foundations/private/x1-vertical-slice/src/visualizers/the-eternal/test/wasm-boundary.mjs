// Frontera Wasm: carga MI binario real y repite las garantías clave de los tests nativos.
// Patrón copiado de test/wasm-boundary.mjs del host, adaptado a mis exports.
// Uso: node src/visualizers/the-eternal/scripts/build-wasm.mjs && node src/visualizers/the-eternal/test/wasm-boundary.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const bytes = await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const { envelope, shape, tentacle_wave, glow } = instance.exports;
for (const fn of [envelope, shape, tentacle_wave, glow]) assert.equal(typeof fn, 'function');

const hostile = [-Infinity, -100, 0, 0.5, 1, 100, Infinity, NaN];
const inRange = (v, min, max) => Number.isFinite(v) && v >= min - 1e-6 && v <= max + 1e-6;
for (const a of hostile) for (const b of hostile) for (const c of hostile) {
  assert.ok(inRange(envelope(a, b, c, c, c), 0, 1), `envelope(${a},${b},${c})`);
  assert.ok(inRange(shape(a, b, c), 0, 1), `shape(${a},${b},${c})`);
  assert.ok(inRange(tentacle_wave(a, b, c), -0.6, 0.6), `tentacle_wave(${a},${b},${c})`);
  assert.ok(inRange(glow(a, b, c), 0.2, 2.5), `glow(${a},${b},${c})`);
}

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
console.log('The Eternal Wasm ABI: 4 exports, límites, silencio, 30/144 Hz y curva no lineal OK');
