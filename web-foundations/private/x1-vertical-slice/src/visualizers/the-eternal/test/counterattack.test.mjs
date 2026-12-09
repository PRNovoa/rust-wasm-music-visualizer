// Tests del contraataque (A3, decisiones 59, 61 y 63): lo que nota el jugador.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNTER, createCounterAttack, stunWobble } from '../counterattack.js';

const HOMES = Array.from({ length: 7 }, (_, i) => [Math.cos(i) * 0.5, 2, Math.sin(i) * 0.5]);
const RADII = HOMES.map(() => 0.1);
const SHIP = [0, 2, 8];

/** Avanza `seconds` a `hz` con el mismo estado de entrada; devuelve la última salida y los impactos. */
function run(counter, { seconds, hz = 60, fury = 1, ship = SHIP, onsetFirst = false, reducedMotion = false }) {
  const steps = Math.round(seconds * hz);
  let out;
  let hits = 0;
  for (let i = 0; i < steps; i++) {
    const at = typeof ship === 'function' ? ship(i / hz) : ship;
    out = counter.update({ delta: 1 / hz, fury, onset: onsetFirst && i === 0, ship: at, homes: HOMES, reducedMotion });
    hits += Number(out.hit);
  }
  return { out, hits };
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('empieza con 3 corazones y todos los planetas en casa', () => {
  const { out } = run(createCounterAttack({ radii: RADII }), { seconds: 0.1, fury: 0 });
  assert.equal(out.hearts, 3);
  assert.ok(out.planets.every((p) => p.state === 'home'));
});

test('sin furia, un onset no lanza nada', () => {
  const { out } = run(createCounterAttack({ radii: RADII }), { seconds: 0.1, fury: 0, onsetFirst: true });
  assert.ok(out.planets.every((p) => p.state === 'home'));
});

test('en furia, cada onset lanza UN planeta', () => {
  const counter = createCounterAttack({ radii: RADII });
  run(counter, { seconds: 0.1, onsetFirst: true });
  const { out } = run(counter, { seconds: 0.1, onsetFirst: true });
  assert.equal(out.planets.filter((p) => p.state === 'flying').length, 2);
});

test('apunta a donde estaba la nave: si te quedas quieto, te da y quita medio corazón', () => {
  const { out, hits } = run(createCounterAttack({ radii: RADII }), { seconds: 1.5, onsetFirst: true });
  assert.equal(hits, 1);
  assert.equal(out.hearts, 2.5);
});

test('llega en ~1,4 s (más despacio, pedido del usuario)', () => {
  assert.equal(COUNTER.flightSeconds, 1.4);
  const counter = createCounterAttack({ radii: RADII });
  let when = null;
  for (let i = 0; i < 180 && when === null; i++) {
    if (counter.update({ delta: 1 / 60, fury: 1, onset: i === 0, ship: SHIP, homes: HOMES }).hit) when = (i + 1) / 60;
  }
  assert.ok(when > 0.6 * COUNTER.flightSeconds && when <= COUNTER.flightSeconds + 1e-9, `impacto a los ${when} s`);
});

test('no persigue: si te apartas después del lanzamiento, no hay daño', () => {
  const dodge = (t) => [Math.min(t, 0.5) * 10, 2, 8]; // 5 unidades a un lado en medio segundo
  const { out, hits } = run(createCounterAttack({ radii: RADII }), { seconds: 2, onsetFirst: true, ship: dodge });
  assert.equal(hits, 0);
  assert.equal(out.hearts, 3);
});

test('un planeta solo golpea una vez aunque siga atravesando la nave', () => {
  const { hits } = run(createCounterAttack({ radii: RADII }), { seconds: 3, onsetFirst: true });
  assert.equal(hits, 1);
});

test('tras un impacto, 1,5 s sin recibir más daño (aturdido)', () => {
  const counter = createCounterAttack({ radii: RADII });
  const first = run(counter, { seconds: 1.3, onsetFirst: true });
  assert.equal(first.out.hearts, 2.5);
  assert.ok(first.out.stunned > 0);
  const second = run(counter, { seconds: 1.3, onsetFirst: true }); // llega dentro del aturdimiento
  assert.equal(second.out.hearts, 2.5);
});

test('mismo resultado a 30 y a 144 Hz (el planeta rápido no atraviesa la nave sin tocarla)', () => {
  for (const hz of [30, 144]) {
    const { out, hits } = run(createCounterAttack({ radii: RADII }), { seconds: 1.5, hz, onsetFirst: true });
    assert.equal(hits, 1, `${hz} Hz`);
    assert.equal(out.hearts, 2.5, `${hz} Hz`);
  }
});

test('crece ×3 en vuelo, y vuelve a casa con su tamaño normal', () => {
  const counter = createCounterAttack({ radii: RADII });
  const flying = run(counter, { seconds: 0.4, onsetFirst: true }).out.planets.find((p) => p.state !== 'home');
  assert.ok(Math.abs(flying.scale - 3) < 1e-9, `escala ${flying.scale}`);
  const { out } = run(counter, { seconds: 5, fury: 0 });
  const back = out.planets[flying.index];
  assert.equal(back.state, 'home');
  assert.equal(back.scale, 1);
});

test('al volver, la última posición antes de "home" está pegada a casa (sin salto)', () => {
  const counter = createCounterAttack({ radii: RADII });
  run(counter, { seconds: 0.1, onsetFirst: true });
  let last = null;
  for (let i = 0; i < 600; i++) {
    const out = counter.update({ delta: 1 / 60, fury: 0, onset: false, ship: [20, 2, 8], homes: HOMES });
    const p = out.planets[0];
    if (p.state === 'home') break;
    last = p.position;
  }
  assert.ok(distance(last, HOMES[0]) < 0.05, `salto de ${distance(last, HOMES[0])}`);
});

test('sin corazones: derrota y deja de lanzar', () => {
  const counter = createCounterAttack({ radii: RADII });
  let out;
  for (let round = 0; round < 6; round++) out = run(counter, { seconds: 1.6, onsetFirst: true }).out; // 6 impactos
  assert.equal(out.hearts, 0);
  assert.equal(out.defeated, true);
  const after = run(counter, { seconds: 0.1, onsetFirst: true }).out;
  assert.equal(after.planets.filter((p) => p.state === 'flying').length, 0);
});

test('con movimiento reducido vuelan más despacio (~2,5 s)', () => {
  const counter = createCounterAttack({ radii: RADII });
  const { hits } = run(counter, { seconds: 1, onsetFirst: true, reducedMotion: true });
  assert.equal(hits, 0, 'a 1 s todavía no ha llegado');
  assert.equal(run(counter, { seconds: 0.8, reducedMotion: true }).hits, 0, 'a 1,8 s tampoco');
  assert.equal(run(counter, { seconds: 0.6, reducedMotion: true }).hits, 1);
});

test('reset: 3 corazones, sin aturdir y todos en casa', () => {
  const counter = createCounterAttack({ radii: RADII });
  run(counter, { seconds: 1.3, onsetFirst: true });
  counter.reset();
  const { out } = run(counter, { seconds: 0.02, fury: 0 });
  assert.equal(out.hearts, 3);
  assert.equal(out.stunned, 0);
  assert.ok(out.planets.every((p) => p.state === 'home'));
});

test('entradas hostiles (NaN, sin planetas) no rompen', () => {
  const counter = createCounterAttack({ radii: [] });
  const out = counter.update({ delta: NaN, fury: NaN, onset: true, ship: [NaN, 0, 0], homes: [] });
  assert.equal(out.hearts, 3);
  assert.deepEqual(out.planets, []);
});

test('al chocar, el planeta se deshace (invisible, no atraviesa la cámara) y reaparece en su órbita', () => {
  const counter = createCounterAttack({ radii: RADII });
  let hitFrame = null;
  for (let i = 0; i < 120 && !hitFrame; i++) {
    const out = counter.update({ delta: 1 / 60, fury: 1, onset: i === 0, ship: SHIP, homes: HOMES });
    if (out.hit) hitFrame = out;
  }
  const struck = hitFrame.planets.find((p) => p.state !== 'home');
  assert.equal(struck.state, 'returning');
  assert.equal(struck.visible, false);
  const { out } = run(counter, { seconds: 2, fury: 0 });
  assert.equal(out.planets[struck.index].state, 'home');
  assert.equal(out.planets[struck.index].visible, true);
});

test('tambaleo: acotado a ±0,12 rad, se mueve mientras dura y es 0 sin aturdir o con movimiento reducido', () => {
  const samples = Array.from({ length: 300 }, (_, i) => stunWobble(1, i / 60, false));
  assert.ok(samples.every((v) => Math.abs(v) <= 0.12 + 1e-12));
  assert.ok(Math.max(...samples) > 0.08 && Math.min(...samples) < -0.08, 'se nota a los dos lados');
  assert.equal(stunWobble(0, 1.3, false), 0);
  assert.equal(stunWobble(1, 1.3, true), 0);
  assert.equal(stunWobble(Number.NaN, Number.NaN, false), 0);
  assert.ok(Math.abs(stunWobble(0.1, 0.2, false)) < Math.abs(stunWobble(1, 0.2, false)) + 1e-12, 'se apaga al acabar');
});

test('dos planetas seguidos (un onset tras otro): el segundo no afecta', () => {
  const counter = createCounterAttack({ radii: RADII });
  let hits = 0;
  let hearts;
  for (let i = 0; i < 240; i++) { // dos lanzamientos separados 0,3 s, sin moverse
    const out = counter.update({ delta: 1 / 60, fury: 1, onset: i === 0 || i === 18, ship: SHIP, homes: HOMES });
    hits += Number(out.hit);
    hearts = out.hearts;
  }
  assert.equal(hits, 1);
  assert.equal(hearts, 2.5);
});

test('tiempo aguantado: cuenta en la nave, se para en la derrota y reset lo pone a 0', () => {
  const counter = createCounterAttack({ radii: RADII });
  assert.ok(Math.abs(run(counter, { seconds: 2, fury: 0 }).out.survived - 2) < 1e-6);
  let out;
  for (let round = 0; round < 6; round++) out = run(counter, { seconds: 1.6, onsetFirst: true }).out;
  assert.equal(out.defeated, true);
  const frozen = out.survived;
  assert.equal(run(counter, { seconds: 1, fury: 0 }).out.survived, frozen, 'derrotado: ya no cuenta');
  counter.reset();
  assert.ok(run(counter, { seconds: 0.5, fury: 0 }).out.survived < 0.51);
});

test('defeat() (atajo de ?test=1): 0 corazones y derrota en el siguiente update', () => {
  const counter = createCounterAttack({ radii: RADII });
  counter.defeat();
  const { out } = run(counter, { seconds: 0.02, fury: 0 });
  assert.equal(out.hearts, 0);
  assert.equal(out.defeated, true);
});
