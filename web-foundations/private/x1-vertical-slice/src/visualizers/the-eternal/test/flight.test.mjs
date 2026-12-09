// Tests del vuelo de la nave (A2, decisión 40) con MI kernel real (spring_pos / spring_vel).
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { FLIGHT_LIMITS, HEAD_LIMITS, createFlight, createHeadLook } from '../flight.js';

const bytes = await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const kernel = instance.exports;

const none = { forward: false, back: false, left: false, right: false, up: false, down: false };
const hold = (flight, keys, seconds, hz = 60) => {
  let pose;
  for (let i = 0; i < Math.round(seconds * hz); i++) pose = flight.update({ keys: { ...none, ...keys }, delta: 1 / hz });
  return pose;
};
const start = () => { const f = createFlight(kernel); f.setPose({ azimuth: 0, distance: 8, height: 2 }); return f; };
const horizontal = ([x, , z]) => Math.hypot(x, z);

test('sin teclas la nave se queda quieta y siempre mira a la criatura', () => {
  const flight = start();
  const pose = hold(flight, {}, 1);
  assert.deepEqual(flight.state, { azimuth: 0, distance: 8, height: 2 });
  assert.deepEqual(pose.target, [0, FLIGHT_LIMITS.centerY, 0]);
  assert.ok(Math.abs(horizontal(pose.position) - 8) < 1e-9);
});

test('D rodea la criatura hacia la derecha y A hacia la izquierda, a la misma distancia', () => {
  const right = hold(start(), { right: true }, 1);
  const left = hold(start(), { left: true }, 1);
  assert.ok(right.position[0] > 1, `D mueve a +X visto desde +Z: ${right.position}`);
  assert.ok(left.position[0] < -1, `A mueve a −X: ${left.position}`);
  assert.ok(Math.abs(horizontal(right.position) - 8) < 1e-6, 'rodear no cambia la distancia');
});

test('W acerca, S aleja, Space sube y Shift baja', () => {
  assert.ok(hold(start(), { forward: true }, 0.5).position[2] < 7.5);
  assert.ok(hold(start(), { back: true }, 0.5).position[2] > 8.5);
  assert.ok(hold(start(), { up: true }, 0.5).position[1] > FLIGHT_LIMITS.centerY + 2.5);
  assert.ok(hold(start(), { down: true }, 0.5).position[1] < FLIGHT_LIMITS.centerY + 1.5);
});

test('hay inercia: arranca suave y al soltar frena sin dar marcha atrás', () => {
  const flight = start();
  hold(flight, { right: true }, 1 / 60);
  const firstStep = flight.state.azimuth;
  hold(flight, { right: true }, 1);
  const cruising = flight.state.azimuth;
  let previous = cruising;
  for (let i = 0; i < 120; i++) {
    hold(flight, {}, 1 / 60);
    assert.ok(flight.state.azimuth >= previous - 1e-9, 'al frenar nunca retrocede');
    previous = flight.state.azimuth;
  }
  const coasted = previous - cruising;
  assert.ok(firstStep > 0 && firstStep < 0.01, `arranque suave: ${firstStep}`);
  assert.ok(coasted > 0.05 && coasted < 1, `sigue un poco por inercia y se para: ${coasted}`);
  const stopped = flight.state.azimuth;
  hold(flight, {}, 1);
  assert.ok(Math.abs(flight.state.azimuth - stopped) < 1e-3, 'parada');
});

test('límites: distancia 5–14 y altura de −4 a +6; nunca se pasa en ningún frame', () => {
  const flight = start();
  for (const [keys, check] of [
    [{ forward: true }, (s) => s.distance >= FLIGHT_LIMITS.minDistance - 1e-9],
    [{ back: true }, (s) => s.distance <= FLIGHT_LIMITS.maxDistance + 1e-9],
    [{ up: true }, (s) => s.height <= FLIGHT_LIMITS.maxHeight + 1e-9],
    [{ down: true }, (s) => s.height >= FLIGHT_LIMITS.minHeight - 1e-9],
  ]) {
    for (let i = 0; i < 600; i++) { hold(flight, keys, 1 / 60); assert.ok(check(flight.state), JSON.stringify(flight.state)); }
  }
  assert.deepEqual([FLIGHT_LIMITS.minDistance, FLIGHT_LIMITS.maxDistance, FLIGHT_LIMITS.minHeight, FLIGHT_LIMITS.maxHeight], [5, 14, -4, 6]);
  assert.equal(flight.state.height, -4);
});

test('nunca dentro de la criatura: la distancia real a su centro es siempre ≥ 5', () => {
  const flight = start();
  for (const keys of [{ forward: true, down: true }, { forward: true, up: true, left: true }]) {
    const pose = hold(flight, keys, 5);
    const [x, y, z] = pose.position;
    assert.ok(Math.hypot(x, y - FLIGHT_LIMITS.centerY, z) >= 5 - 1e-9);
  }
});

test('segundos, no frames: la misma pose a 30 y a 144 Hz', () => {
  const a = hold(start(), { right: true, forward: true, up: true }, 1, 30).position;
  const b = hold(start(), { right: true, forward: true, up: true }, 1, 144).position;
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k] - b[k]) < 0.02, `${a} frente a ${b}`);
});

test('entradas hostiles (delta NaN o enorme) no mueven ni rompen la nave', () => {
  const flight = start();
  flight.update({ keys: { ...none, right: true }, delta: Number.NaN });
  assert.deepEqual(flight.state, { azimuth: 0, distance: 8, height: 2 });
  const pose = flight.update({ keys: { ...none, back: true, up: true }, delta: 1e9 });
  assert.ok(pose.position.every(Number.isFinite));
  assert.ok(flight.state.distance <= FLIGHT_LIMITS.maxDistance && flight.state.height <= FLIGHT_LIMITS.maxHeight);
});

test('al entrar en la nave se parte de donde está la cámara, recortado a los límites y sin inercia', () => {
  const flight = createFlight(kernel);
  flight.fromPosition([0, FLIGHT_LIMITS.centerY + 3.15, 8.3]);
  assert.ok(Math.abs(flight.state.distance - 8.3) < 1e-9 && Math.abs(flight.state.height - 3.15) < 1e-9);
  flight.fromPosition([0, 50, 1]);
  assert.deepEqual([flight.state.distance, flight.state.height], [5, 6]);
  assert.deepEqual(hold(flight, {}, 1).position, hold(flight, {}, 1).position, 'sin velocidad heredada');
});

// ---------- Mirar dentro de la cabina con el ratón (decisión 45) ----------

const look = (head, seconds, hz = 60) => { let out; for (let i = 0; i < Math.round(seconds * hz); i++) out = head.update(1 / hz); return out; };

test('arrastrar a la derecha mira a la derecha (yaw < 0) y hacia arriba mira arriba (pitch > 0)', () => {
  const head = createHeadLook(kernel);
  head.drag(100, -60);
  const { yaw, pitch } = look(head, 0.5);
  assert.ok(yaw < -0.4 && pitch > 0.25, `yaw ${yaw} pitch ${pitch}`);
});

test('la cabeza no gira más de ±70° a los lados ni ±40° arriba o abajo', () => {
  const head = createHeadLook(kernel);
  head.drag(-100000, 100000);
  const { yaw, pitch } = look(head, 2);
  assert.deepEqual([HEAD_LIMITS.yaw, HEAD_LIMITS.pitch].map((r) => Math.round(r * 180 / Math.PI)), [70, 40]);
  assert.ok(yaw <= HEAD_LIMITS.yaw + 1e-9 && pitch >= -HEAD_LIMITS.pitch - 1e-9, `yaw ${yaw} pitch ${pitch}`);
  assert.ok(Math.abs(yaw - HEAD_LIMITS.yaw) < 1e-3 && Math.abs(pitch + HEAD_LIMITS.pitch) < 1e-3);
});

test('al soltar vuelve sola al frente, suave y sin pasarse', () => {
  const head = createHeadLook(kernel);
  head.drag(200, 0);
  look(head, 0.5);
  head.release();
  let previous = head.update(0).yaw;
  for (let i = 0; i < 120; i++) {
    const { yaw } = head.update(1 / 60);
    assert.ok(yaw >= previous - 1e-9 && yaw <= 1e-9, `vuelve sin cruzar el centro: ${yaw}`);
    previous = yaw;
  }
  assert.ok(Math.abs(look(head, 1).yaw) < 1e-3, 'de frente otra vez');
});

test('mirar: misma pose a 30 y a 144 Hz; arrastres no finitos no cuentan', () => {
  const at = (hz) => { const h = createHeadLook(kernel); h.drag(80, 40); return look(h, 0.4, hz); };
  const a = at(30), b = at(144);
  assert.ok(Math.abs(a.yaw - b.yaw) < 1e-3 && Math.abs(a.pitch - b.pitch) < 1e-3);
  const head = createHeadLook(kernel);
  head.drag(Number.NaN, Infinity);
  assert.deepEqual(look(head, 0.5), { yaw: 0, pitch: 0 });
});

test('motion: velocidad normalizada (−1..1) para mover la palanca; 0 parado', () => {
  const flight = start();
  assert.deepEqual(flight.motion, { azimuth: 0, distance: 0, height: 0 });
  // 0,6 s: aún lejos del límite de 5 (al llegar al límite la velocidad se pone a 0 a propósito).
  hold(flight, { right: true, forward: true }, 0.6);
  assert.ok(flight.motion.azimuth > 0.9 && flight.motion.distance < -0.9, JSON.stringify(flight.motion));
  hold(flight, {}, 3);
  assert.ok(Math.abs(flight.motion.azimuth) < 1e-3 && Math.abs(flight.motion.distance) < 1e-3);
});

// ---------- Apuntar al torso real (no al centro de la caja) ----------

test('la nave apunta al punto de mira que le pasan; sin él, al centro', () => {
  const flight = start();
  assert.deepEqual(hold(flight, {}, 0.1).target, [0, FLIGHT_LIMITS.centerY, 0]);
  const aimed = createFlight(kernel);
  aimed.setPose({ azimuth: Math.PI, distance: 8, height: 2 });
  const pose = aimed.update({ keys: none, delta: 1 / 60, aim: [0.3, 1.2, -0.6] });
  assert.deepEqual(pose.target, [0.3, 1.2, -0.6], 'el primer punto se toma tal cual');
});

test('si el punto de mira salta, la nave lo sigue suave (sin temblar) y llega en menos de 1 s', () => {
  const flight = start();
  flight.update({ keys: none, delta: 1 / 60, aim: [0, 1, 0] });
  const first = flight.update({ keys: none, delta: 1 / 60, aim: [0.5, 1, 0] }).target;
  assert.ok(first[0] > 0 && first[0] < 0.1, `primer frame: ${first[0]}`);
  const later = hold(flight, {}, 0.01) && (() => { let t; for (let i = 0; i < 60; i++) t = flight.update({ keys: none, delta: 1 / 60, aim: [0.5, 1, 0] }).target; return t; })();
  assert.ok(Math.abs(later[0] - 0.5) < 0.01, `tras 1 s: ${later[0]}`);
});

test('el punto de mira usa segundos: igual a 30 y a 144 Hz; uno no finito se ignora', () => {
  const at = (hz) => { const f = start(); f.update({ keys: none, delta: 1 / hz, aim: [0, 0, 0] }); let t; for (let i = 0; i < hz / 2; i++) t = f.update({ keys: none, delta: 1 / hz, aim: [1, 1, 1] }).target; return t; };
  const a = at(30), b = at(144);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k] - b[k]) < 1e-3);
  const flight = start();
  flight.update({ keys: none, delta: 1 / 60, aim: [0.2, 0.4, 0] });
  assert.deepEqual(flight.update({ keys: none, delta: 1 / 60, aim: [Number.NaN, 0, 0] }).target, [0.2, 0.4, 0]);
});

test('A3 aturdido: con slow = 1 los mandos van al 40 %; con slow = 0, igual que siempre', () => {
  const travel = (slow) => {
    const flight = createFlight(kernel);
    flight.setPose({ azimuth: 0, distance: 8, height: 2 });
    for (let i = 0; i < 120; i++) flight.update({ keys: { ...none, right: true }, delta: 1 / 60, slow });
    return flight.state.azimuth;
  };
  const normal = travel(0);
  assert.equal(travel(undefined), normal);
  assert.ok(Math.abs(travel(1) / normal - 0.4) < 1e-6, `proporción ${travel(1) / normal}`);
  assert.equal(travel(Number.NaN), normal, 'NaN = sin aturdir');
});
