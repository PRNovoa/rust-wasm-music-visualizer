// Tests de la lógica de combate (A2, decisiones 22, 36 y 39) con MI kernel real (health, spring_pos/vel).
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { COMBAT, createCombat } from '../combat.js';
import { HIT_PARTS } from '../firing.js';

const bytes = await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url));
const kernel = (await WebAssembly.instantiate(bytes)).instance.exports;

const run = (combat, seconds, { active = true, hz = 60 } = {}) => {
  let out;
  for (let i = 0; i < Math.round(seconds * hz); i++) out = combat.update({ delta: 1 / hz, active });
  return out;
};

test('empieza con la vida llena, sin furia y sin retroceso', () => {
  const out = run(createCombat(kernel), 0.1);
  assert.equal(out.health, 1);
  assert.equal(out.fury, 0);
  for (const part of HIT_PARTS) assert.equal(out.recoil[part], 0);
});

test('cada impacto quita su daño, y la vida nunca baja de 0', () => {
  const combat = createCombat(kernel);
  combat.hit('head');
  const once = combat.update({ delta: 0, active: true }).health;
  assert.ok(Math.abs(once - (1 - COMBAT.damage)) < 1e-6, `una vez: ${once}`);
  for (let i = 0; i < 100; i++) { combat.hit('body'); combat.update({ delta: 0, active: true }); }
  assert.ok(combat.update({ delta: 0, active: true }).health >= 0);
});

test('se regenera: despacio mientras suena la música y más rápido en silencio, sin pasar de 1', () => {
  const regenWith = (active) => { const c = createCombat(kernel); for (let i = 0; i < 5; i++) c.hit('body'); c.update({ delta: 0, active: true }); const before = c.update({ delta: 0, active }).health; return run(c, 1, { active }).health - before; };
  const playing = regenWith(true), silent = regenWith(false);
  assert.ok(playing > 0 && silent > playing * 3, `sonando ${playing}, en silencio ${silent}`);
  const combat = createCombat(kernel);
  combat.hit('body');
  assert.equal(run(combat, 30, { active: false }).health, 1);
});

test('a 0 se enfurece unos segundos, no recibe daño mientras, y después la vida vuelve llena', () => {
  const combat = createCombat(kernel);
  let out;
  for (let i = 0; i < 40 && combat.update({ delta: 0, active: true }).health > 0; i++) combat.hit('body');
  out = combat.update({ delta: 1 / 60, active: true });
  assert.equal(out.fury, 1, 'furia al llegar a 0');
  combat.hit('head');
  out = run(combat, 1);
  assert.equal(out.fury, 1);
  assert.equal(out.health, 0, 'durante la furia la vida se queda en 0: ni baja más ni se regenera');
  out = run(combat, COMBAT.furySeconds);
  assert.equal(out.fury, 0, 'la furia se acaba');
  assert.equal(out.health, 1, 'y vuelve con la vida llena: es eterna');
  assert.equal(out.furies, 1);
});

test('la furia termina suave (se apaga en su último segundo, sin salto)', () => {
  const combat = createCombat(kernel);
  for (let i = 0; i < 40; i++) { combat.hit('body'); combat.update({ delta: 0, active: true }); }
  let previous = 1, biggestDrop = 0;
  for (let i = 0; i < Math.round((COMBAT.furySeconds + 0.5) * 60); i++) {
    const { fury } = combat.update({ delta: 1 / 60, active: true });
    biggestDrop = Math.max(biggestDrop, previous - fury);
    previous = fury;
  }
  assert.ok(biggestDrop < 0.05, `mayor bajada por frame: ${biggestDrop}`);
});

test('retroceso: la parte golpeada salta, rebota y se calma en unos 2 s; las demás no se mueven', () => {
  const combat = createCombat(kernel);
  combat.hit('upperL');
  const first = run(combat, 0.05).recoil;
  assert.ok(first.upperL > 0.3, `salta: ${first.upperL}`);
  for (const part of HIT_PARTS.filter((p) => p !== 'upperL')) assert.equal(first[part], 0, part);
  let crossed = false, previous = first.upperL;
  for (let i = 0; i < 120; i++) {
    const { upperL } = combat.update({ delta: 1 / 60, active: true }).recoil;
    assert.ok(Math.abs(upperL) <= 1, 'acotado');
    if (Math.sign(upperL) !== Math.sign(previous) && previous !== 0) crossed = true;
    previous = upperL;
  }
  assert.ok(crossed, 'rebota (muelle subamortiguado)');
  assert.ok(Math.abs(run(combat, 0.5).recoil.upperL) < 0.01, 'se calma');
});

test('segundos, no frames: misma vida y retroceso a 30 y a 144 Hz', () => {
  const at = (hz) => { const c = createCombat(kernel); c.hit('head'); c.hit('body'); return run(c, 0.7, { hz }); };
  const a = at(30), b = at(144);
  assert.ok(Math.abs(a.health - b.health) < 1e-4);
  assert.ok(Math.abs(a.recoil.head - b.recoil.head) < 1e-3);
});

test('reset (seek, R, salir de la nave): vida llena, sin furia ni retroceso; partes desconocidas y NaN no rompen', () => {
  const combat = createCombat(kernel);
  combat.hit('nonsense');
  combat.hit('head');
  run(combat, 0.1);
  combat.reset();
  const out = combat.update({ delta: Number.NaN, active: true });
  assert.deepEqual([out.health, out.fury, out.recoil.head], [1, 0, 0]);
});

// ---------- Más rojo con cada disparo y mega explosión a 0 (decisión 57) ----------

test('cada impacto da un golpe de rojo (hitFlash = 1) que se desvanece en ~0,3 s', () => {
  const combat = createCombat(kernel);
  assert.equal(run(combat, 0.1).hitFlash, 0);
  combat.hit('head');
  assert.equal(combat.update({ delta: 0, active: true }).hitFlash, 1);
  const half = run(combat, 0.15).hitFlash;
  assert.ok(half > 0.1 && half < 0.9, `a medio camino: ${half}`);
  assert.equal(run(combat, 0.3).hitFlash, 0);
});

test('al perder toda la vida "explota" una sola vez, justo en el frame en que llega a 0', () => {
  const combat = createCombat(kernel);
  const frames = [];
  for (let i = 0; i < 40; i++) { combat.hit('body'); frames.push(combat.update({ delta: 1 / 60, active: true })); }
  for (let i = 0; i < 120; i++) frames.push(combat.update({ delta: 1 / 60, active: true }));
  const explosions = frames.filter((f) => f.exploded);
  assert.equal(explosions.length, 1, 'una sola explosión');
  const at = frames.findIndex((f) => f.exploded);
  assert.equal(frames[at].health, 0);
  assert.ok(frames[at - 1].health > 0, 'justo al llegar a 0');
});
