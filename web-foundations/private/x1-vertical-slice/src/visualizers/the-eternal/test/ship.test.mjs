// Tests del módulo de la nave (A2): cabina pegada a la cámara, carga perezosa, estados y dispose.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createShip } from '../ship.js';

/** Cabina falsa: una malla con el nombre de la del GLB real. */
function fakeCockpit() {
  const scene = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1.6, 3), new THREE.MeshStandardMaterial());
  mesh.name = 'cockpit_cockpit_0';
  scene.add(mesh);
  return { scene, animations: [] };
}

function deferredLoader() {
  let resolve, reject, calls = 0;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { load: () => { calls++; return promise; }, resolve, reject, calls: () => calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function make(loader = deferredLoader()) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  scene.add(camera);
  const statuses = [];
  const ship = createShip({ THREE, camera, options: { loadModel: loader.load, onStatus: (state, message) => statuses.push({ state, message }) } });
  return { scene, camera, ship, statuses, loader };
}

test('apagada al crear: no carga la cabina (4,5 MB) hasta que se activa el modo nave', () => {
  const { ship, loader, camera } = make();
  assert.equal(ship.active, false);
  assert.equal(loader.calls(), 0);
  assert.equal(camera.getObjectByName('cockpit_cockpit_0'), undefined);
  ship.dispose();
});

test('al activarla carga la cabina, la pega a la cámara y avisa de que está lista', async () => {
  const { ship, loader, camera, statuses } = make();
  ship.setActive(true);
  assert.equal(statuses.at(-1).state, 'loading');
  loader.resolve(fakeCockpit());
  await tick();
  assert.equal(statuses.at(-1).state, 'ready');
  const cockpit = camera.getObjectByName('cockpit_cockpit_0');
  assert.ok(cockpit, 'la cabina cuelga de la cámara');
  assert.equal(ship.root.visible, true);
  ship.dispose();
});

test('la cabina viaja con la cámara: el ojo del piloto coincide con la cámara', async () => {
  const { ship, loader, camera, scene } = make();
  ship.setActive(true);
  loader.resolve(fakeCockpit());
  await tick();
  camera.position.set(3, 2, 7);
  camera.lookAt(0, 0, 0);
  scene.updateMatrixWorld(true);
  const eye = ship.root.localToWorld(ship.eye.clone());
  assert.ok(eye.distanceTo(camera.position) < 1e-6, `ojo ${eye.toArray()} cámara ${camera.position.toArray()}`);
  ship.dispose();
});

test('al desactivarla se oculta, y al volver a activarla no se descarga otra vez', async () => {
  const { ship, loader } = make();
  ship.setActive(true);
  loader.resolve(fakeCockpit());
  await tick();
  ship.setActive(false);
  assert.equal(ship.active, false);
  assert.equal(ship.root.visible, false);
  ship.setActive(true);
  assert.equal(ship.root.visible, true);
  assert.equal(loader.calls(), 1);
  ship.dispose();
});

test('si la cabina no carga, el error es legible y el modo nave sigue funcionando', async () => {
  const { ship, loader, statuses } = make();
  ship.setActive(true);
  loader.reject(new Error('HTTP 404'));
  await tick();
  assert.equal(statuses.at(-1).state, 'error');
  assert.match(statuses.at(-1).message, /404/);
  ship.setActive(false);
  ship.setActive(true);
  ship.dispose();
});

test('dispose dos veces es seguro, quita la cabina de la cámara y libera sus recursos', async () => {
  const { ship, loader, camera } = make();
  ship.setActive(true);
  loader.resolve(fakeCockpit());
  await tick();
  let freed = 0;
  const mesh = camera.getObjectByName('cockpit_cockpit_0');
  mesh.geometry.addEventListener('dispose', () => freed++);
  ship.dispose();
  ship.dispose();
  assert.equal(freed, 1);
  assert.equal(camera.getObjectByName('cockpit_cockpit_0'), undefined);
});

test('dispose antes de que termine la carga: la cabina que llega tarde no se pega y se libera', async () => {
  const { ship, loader, camera } = make();
  ship.setActive(true);
  ship.dispose();
  const gltf = fakeCockpit();
  let freed = false;
  gltf.scene.children[0].geometry.addEventListener('dispose', () => { freed = true; });
  loader.resolve(gltf);
  await tick();
  assert.equal(camera.getObjectByName('cockpit_cockpit_0'), undefined);
  assert.ok(freed);
});
