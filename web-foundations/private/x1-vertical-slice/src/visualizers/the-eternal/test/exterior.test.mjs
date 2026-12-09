// Tests de la vista exterior del modo nave (A2, decisión 52; prueba que se puede quitar).
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { createExteriorView } from '../exterior.js';
import { createShip } from '../ship.js';

const bytes = await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url));
const kernel = (await WebAssembly.instantiate(bytes)).instance.exports;

const pose = { position: [0, 2.1, 8], target: [0, 0.1, 0] };
const still = { yaw: 0, pitch: 0 };

function make() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  scene.add(camera);
  const ship = createShip({ THREE, scene, camera, options: { loadModel: () => new Promise(() => {}) } });
  ship.setActive(true);
  const view = createExteriorView({ THREE, kernel, ship });
  /** Un frame como en main.js: la nave coloca la cámara en la cabina y la vista exterior la mueve si toca. */
  const frame = ({ head = still, delta = 1 / 60, reducedMotion = false } = {}) => {
    ship.update({ pose, head, stick: { x: 0, y: 0 }, delta });
    view.update({ camera, head, delta, reducedMotion });
    scene.updateMatrixWorld(true);
  };
  const run = (seconds, options) => { for (let i = 0; i < Math.round(seconds * 60); i++) frame(options); };
  const inShip = () => ship.rig.worldToLocal(camera.position.clone());
  const forward = (o) => new THREE.Vector3(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
  return { scene, camera, ship, view, frame, run, inShip, forward };
}

test('por defecto es la vista de cabina: la vista exterior no toca la cámara', () => {
  const { view, frame, inShip } = make();
  frame();
  assert.equal(view.outside, false);
  assert.ok(inShip().length() < 1e-6, 'la cámara sigue en el ojo del piloto');
});

test('fuera: la cámara va detrás, en tres cuartos y por encima de la nave, y mira hacia donde apunta', () => {
  const { view, run, inShip, forward, camera, ship } = make();
  view.setOutside(true);
  run(1.5);
  const p = inShip();
  assert.ok(p.z > 2.5 && p.y > 0.5, `detrás y arriba: ${p.toArray()}`);
  assert.ok(p.x > 1.5, `en tres cuartos, a un lado (desde detrás solo se veía el respaldo oscuro): ${p.toArray()}`);
  assert.ok(forward(camera).dot(forward(ship.rig)) > 0.75, 'mira hacia delante, a la criatura');
});

test('el cambio es suave (~0,5 s) y con movimiento reducido es un corte directo', () => {
  const { view, frame, run, inShip } = make();
  view.setOutside(true);
  frame();
  assert.ok(inShip().length() < 0.6, `primer frame: apenas se ha movido (${inShip().length()})`);
  run(0.6);
  assert.ok(inShip().z > 2.3, 'a los 0,6 s ya casi está');
  const reduced = make();
  reduced.view.setOutside(true);
  reduced.frame({ reducedMotion: true });
  assert.ok(reduced.inShip().z > 2.5, 'reducido: llega en el mismo frame');
});

test('arrastrar rodea la nave y al soltar (cabeza al frente) vuelve a la vista de tres cuartos', () => {
  const { view, run, inShip } = make();
  view.setOutside(true);
  run(1.5);
  const home = inShip().clone();
  run(0.1, { head: { yaw: -1.2, pitch: 0 } });
  assert.ok(inShip().x < -1, `rodea al otro lado: ${inShip().toArray()}`);
  run(0.1, { head: still });
  assert.ok(inShip().distanceTo(home) < 1e-3, 'con la cabeza al frente, de vuelta a tres cuartos');
});

test('al volver dentro la cámara regresa al ojo del piloto', () => {
  const { view, run, inShip } = make();
  view.setOutside(true);
  run(1.5);
  view.setOutside(false);
  run(1.5);
  assert.ok(inShip().length() < 1e-3, `de vuelta en la cabina: ${inShip().toArray()}`);
});

test('brillo de motor detrás de la cápsula, visible solo desde fuera; dispose doble lo quita', () => {
  const { view, ship, run } = make();
  const glow = ship.rig.getObjectByName('engine-glow');
  assert.ok(glow, 'existe');
  run(0.1);
  assert.equal(glow.visible, false);
  view.setOutside(true);
  run(0.5);
  assert.equal(glow.visible, true);
  assert.ok(ship.rig.worldToLocal(glow.getWorldPosition(new THREE.Vector3())).z > 1.4, 'detrás de la cabina');
  view.dispose();
  view.dispose();
  assert.equal(ship.rig.getObjectByName('engine-glow'), undefined);
});

test('luces exteriores: iluminan la cápsula desde fuera y no llegan a la criatura (≥ 5 por delante de la nave)', () => {
  const { view, ship, run } = make();
  const lights = ['exterior-light-0', 'exterior-light-1'].map((n) => ship.rig.getObjectByName(n));
  assert.ok(lights.every((l) => l?.isLight && !l.visible), 'existen, apagadas dentro');
  view.setOutside(true);
  run(0.5);
  for (const light of lights) {
    assert.ok(light.visible, 'encendidas fuera');
    const toCreature = light.position.distanceTo(new THREE.Vector3(0, 0, -5)); // la criatura, como poco, 5 por delante
    assert.ok(light.distance < toCreature, `alcance ${light.distance} < ${toCreature.toFixed(2)}`);
    assert.ok(light.position.z > 0, 'por detrás de la cabina');
  }
  view.dispose();
  assert.equal(ship.rig.getObjectByName('exterior-light-0'), undefined);
});
