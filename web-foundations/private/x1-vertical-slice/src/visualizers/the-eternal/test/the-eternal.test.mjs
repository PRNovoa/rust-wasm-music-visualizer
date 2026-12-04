// Tests del visualizador de The Eternal en Node, con un GLB falso inyectado (patrón de test/visualizer.test.mjs del host).
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createVisualizer } from '../the-eternal.js';

/** GLB falso: una malla con material emisivo y un clip de 10 s que gira la malla. */
function fakeGltf() {
  const scene = new THREE.Group();
  const eyes = new THREE.MeshStandardMaterial({ name: 'eyes', emissive: '#ffffff', emissiveIntensity: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), eyes);
  body.name = 'body';
  scene.add(body);
  const track = new THREE.NumberKeyframeTrack('body.rotation[y]', [0, 10], [0, Math.PI]);
  return { scene, animations: [new THREE.AnimationClip('Rig|GalaxyBuilding', 10, [track])] };
}

/** Cargador controlable: la promesa se resuelve o falla cuando el test quiere. */
function deferredLoader() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { load: () => promise, resolve, reject };
}

const silence = () => ({ rms: 0, bass: 0, mid: 0, high: 0, bpm: 0, beatPulse: 0 });
const frame = (overrides = {}) => ({ values: { glow: 0.2 }, time: 0, motionTime: 0, delta: 1 / 60, reducedMotion: false, ...overrides });
const tick = () => new Promise((r) => setTimeout(r, 0));

function make(loader = deferredLoader()) {
  const scene = new THREE.Scene();
  const statuses = [];
  const visualizer = createVisualizer({
    scene, THREE, features: silence(),
    options: { loadModel: loader.load, onStatus: (state, message) => statuses.push({ state, message }), starCount: 50 },
  });
  return { scene, visualizer, statuses, loader };
}

test('devuelve el contrato enseguida, con un solo grupo raíz y estado de carga', () => {
  const { scene, visualizer, statuses } = make();
  for (const name of ['update', 'resize', 'dispose']) assert.equal(typeof visualizer[name], 'function');
  assert.equal(scene.children.length, 1);
  assert.equal(statuses.at(-1).state, 'loading');
  visualizer.update(frame()); // update antes de cargar no rompe
});

test('al cargar el GLB añade el modelo al grupo raíz y avisa de que está listo', async () => {
  const { scene, visualizer, statuses, loader } = make();
  loader.resolve(fakeGltf());
  await tick();
  assert.equal(statuses.at(-1).state, 'ready');
  assert.ok(scene.getObjectByName('body'), 'el modelo cuelga de la escena');
  assert.equal(scene.children.length, 1, 'sigue habiendo un solo grupo raíz');
  visualizer.dispose();
});

test('si el GLB no carga, muestra un error legible y sigue funcionando sin modelo', async () => {
  const { visualizer, statuses, loader } = make();
  loader.reject(new Error('HTTP 404'));
  await tick();
  assert.equal(statuses.at(-1).state, 'error');
  assert.match(statuses.at(-1).message, /404/);
  visualizer.update(frame({ values: { glow: 2 } }));
  visualizer.dispose();
});

test('el brillo sigue a values.glow y el silencio vuelve al suelo de 0,2', async () => {
  const { scene, visualizer, loader } = make();
  loader.resolve(fakeGltf());
  await tick();
  const eyes = scene.getObjectByName('body').material;
  visualizer.update(frame({ values: { glow: 2.5 } }));
  assert.equal(eyes.emissiveIntensity, 2.5);
  visualizer.update(frame({ values: { glow: 0.2 } }));
  assert.equal(eyes.emissiveIntensity, 0.2);
  visualizer.update(frame({ values: { glow: Number.NaN } }));
  assert.equal(eyes.emissiveIntensity, 0.2, 'un valor no finito cuenta como silencio');
  visualizer.dispose();
});

test('la pose es reproducible: misma secuencia de frames, misma rotación', async () => {
  const run = async () => {
    const { scene, visualizer, loader } = make();
    loader.resolve(fakeGltf());
    await tick();
    for (let i = 1; i <= 120; i++) visualizer.update(frame({ motionTime: i / 60 }));
    const y = scene.getObjectByName('body').rotation.y;
    visualizer.dispose();
    return y;
  };
  const a = await run();
  assert.ok(a > 0, 'el clip del autor avanza con el tiempo de movimiento');
  assert.equal(a, await run());
});

test('con movimiento reducido la criatura casi no se mueve', async () => {
  const travel = async (reducedMotion) => {
    const { scene, visualizer, loader } = make();
    loader.resolve(fakeGltf());
    await tick();
    for (let i = 1; i <= 120; i++) visualizer.update(frame({ motionTime: i / 60, reducedMotion }));
    const y = scene.getObjectByName('body').rotation.y;
    visualizer.dispose();
    return y;
  };
  assert.ok(await travel(true) < 0.25 * await travel(false));
});

test('dispose dos veces es seguro y libera geometrías y materiales una sola vez', async () => {
  const { scene, visualizer, loader } = make();
  loader.resolve(fakeGltf());
  await tick();
  const disposed = [];
  scene.traverse((o) => {
    if (o.geometry) o.geometry.addEventListener('dispose', () => disposed.push('geometry'));
    if (o.material) o.material.addEventListener('dispose', () => disposed.push('material'));
  });
  visualizer.dispose();
  const count = disposed.length;
  visualizer.dispose();
  assert.ok(count >= 4, `estrellas y modelo liberados: ${count}`);
  assert.equal(disposed.length, count, 'el segundo dispose no repite nada');
  assert.equal(scene.children.length, 0);
});

test('dispose antes de que termine la carga: el modelo que llega tarde no entra en la escena y se libera', async () => {
  const { scene, visualizer, statuses, loader } = make();
  visualizer.dispose();
  const gltf = fakeGltf();
  let freed = false;
  gltf.scene.children[0].geometry.addEventListener('dispose', () => { freed = true; });
  loader.resolve(gltf);
  await tick();
  assert.equal(scene.children.length, 0);
  assert.ok(freed, 'la geometría que llegó tarde se libera');
  assert.notEqual(statuses.at(-1).state, 'ready');
});
