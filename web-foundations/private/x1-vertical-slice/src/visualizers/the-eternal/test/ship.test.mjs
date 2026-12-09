// Tests del módulo de la nave (A2): la cabina va pegada a la NAVE y la cámara es la cabeza del piloto
// (decisión 45); mira en el cristal (44), palanca (46), luz interior (47), carga perezosa y dispose.
// Uso: node --test 'src/visualizers/the-eternal/test/*.test.mjs'
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createShip } from '../ship.js';

/** Cabina falsa con los nombres de las mallas del GLB real (cabina y palanca). */
function fakeCockpit() {
  const scene = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1.6, 3), new THREE.MeshStandardMaterial());
  body.name = 'cockpit_cockpit_0';
  const stick = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.09), new THREE.MeshStandardMaterial());
  stick.name = 'steering_center_0';
  stick.position.set(0, 2.41, -0.79);
  scene.add(body, stick);
  return { scene, animations: [] };
}

function deferredLoader() {
  let resolve, reject, calls = 0;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { load: () => { calls++; return promise; }, resolve, reject, calls: () => calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const pose = { position: [0, 2.1, 8], target: [0, 0.1, 0] };
const still = { yaw: 0, pitch: 0 };
const forward = (object) => new THREE.Vector3(0, 0, -1).applyQuaternion(object.getWorldQuaternion(new THREE.Quaternion()));

function make(loader = deferredLoader()) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  scene.add(camera);
  const statuses = [];
  const ship = createShip({ THREE, scene, camera, options: { loadModel: loader.load, onStatus: (state, message) => statuses.push({ state, message }) } });
  return { scene, camera, ship, statuses, loader };
}
async function flying(loader = deferredLoader()) {
  const made = make(loader);
  made.ship.setActive(true);
  loader.resolve(fakeCockpit());
  await tick();
  return made;
}

test('apagada al crear: no carga la cabina (4,5 MB) y no se ve nada de la nave', () => {
  const { ship, loader } = make();
  assert.equal(ship.active, false);
  assert.equal(loader.calls(), 0);
  assert.equal(ship.rig.visible, false);
  ship.dispose();
});

test('al activarla carga la cabina en la nave (no en la cámara) y avisa de que está lista', async () => {
  const { ship, camera, scene, statuses } = await flying();
  assert.equal(statuses.at(-1).state, 'ready');
  assert.ok(ship.rig.getObjectByName('cockpit_cockpit_0'), 'la cabina cuelga de la nave');
  assert.equal(camera.getObjectByName('cockpit_cockpit_0'), undefined, 'ya no cuelga de la cámara');
  assert.equal(ship.rig.parent, scene);
  assert.equal(ship.rig.visible, true);
  ship.dispose();
});

test('la nave se coloca en la pose del vuelo y apunta a la criatura; el ojo del piloto cae en la nave', async () => {
  const { ship, scene } = await flying();
  ship.update({ pose, head: still, stick: { x: 0, y: 0 } });
  scene.updateMatrixWorld(true);
  assert.ok(ship.rig.position.distanceTo(new THREE.Vector3(...pose.position)) < 1e-9);
  const toTarget = new THREE.Vector3(...pose.target).sub(ship.rig.position).normalize();
  assert.ok(forward(ship.rig).angleTo(toTarget) < 1e-6, 'la nave mira a la criatura');
  const eye = ship.cockpit.localToWorld(ship.eye.clone());
  assert.ok(eye.distanceTo(ship.rig.position) < 1e-6, 'ojo del piloto en la nave');
  ship.dispose();
});

test('la cámara es la cabeza: sin giro mira donde la nave; con yaw mira a un lado y la nave sigue apuntando', async () => {
  const { ship, camera, scene } = await flying();
  ship.update({ pose, head: still, stick: { x: 0, y: 0 } });
  scene.updateMatrixWorld(true);
  assert.ok(camera.position.distanceTo(ship.rig.position) < 1e-9);
  assert.ok(forward(camera).angleTo(forward(ship.rig)) < 1e-6);
  ship.update({ pose, head: { yaw: 0.6, pitch: 0.2 }, stick: { x: 0, y: 0 } });
  scene.updateMatrixWorld(true);
  const toTarget = new THREE.Vector3(...pose.target).sub(ship.rig.position).normalize();
  assert.ok(Math.abs(forward(camera).angleTo(forward(ship.rig)) - Math.hypot(0.6, 0.2)) < 0.05, 'la cabeza gira');
  assert.ok(forward(ship.rig).angleTo(toTarget) < 1e-6, 'la nave sigue apuntando a la criatura');
  assert.ok(forward(camera).x < 0, 'yaw > 0 mira a la izquierda');
  ship.dispose();
});

test('la mira va en el cristal: delante del ojo, pequeña, y se puede ocultar (HUD None) y cambiar de color', async () => {
  const { ship, scene } = await flying();
  ship.update({ pose, head: still, stick: { x: 0, y: 0 } });
  scene.updateMatrixWorld(true);
  const reticle = ship.rig.getObjectByName('reticle');
  assert.ok(reticle, 'existe');
  const local = ship.rig.worldToLocal(reticle.getWorldPosition(new THREE.Vector3()));
  assert.ok(local.z < -0.5 && local.z > -1.5 && Math.abs(local.x) < 1e-9, `delante del ojo: ${local.toArray()}`);
  const size = new THREE.Box3().setFromObject(reticle).getSize(new THREE.Vector3());
  assert.ok(Math.atan2(size.x / 2, -local.z) < (4 * Math.PI) / 180, 'pequeña: menos de 4° de radio');
  ship.setReticle({ visible: false });
  assert.equal(reticle.visible, false);
  ship.setReticle({ visible: true, color: '#8dff8a' });
  assert.equal(reticle.visible, true);
  reticle.traverse((o) => { if (o.material) assert.equal(o.material.color.getHexString(), '8dff8a'); });
  ship.dispose();
});

test('la palanca se inclina con la velocidad de la nave y vuelve al centro al parar', async () => {
  const { ship } = await flying();
  const pivot = ship.rig.getObjectByName('stick-pivot');
  assert.ok(pivot, 'la palanca tiene un pivote en su base');
  ship.update({ pose, head: still, stick: { x: 1, y: 0 } });
  const side = pivot.rotation.clone();
  ship.update({ pose, head: still, stick: { x: 0, y: -1 } });
  const ahead = pivot.rotation.clone();
  assert.ok(Math.abs(side.z) > 0.2 && Math.abs(side.x) < 1e-9, `lado: ${side.toArray()}`);
  assert.ok(Math.abs(ahead.x) > 0.2 && Math.abs(ahead.z) < 1e-9, `delante: ${ahead.toArray()}`);
  ship.update({ pose, head: still, stick: { x: 0, y: 0 } });
  assert.ok(Math.abs(pivot.rotation.x) < 1e-12 && Math.abs(pivot.rotation.z) < 1e-12, 'centrada');
  ship.update({ pose, head: still, stick: { x: Number.NaN, y: 9 } });
  assert.ok(Math.abs(pivot.rotation.z) < 1e-12 && Math.abs(pivot.rotation.x) <= 0.35 + 1e-9, 'entradas hostiles acotadas');
  ship.dispose();
});

test('luz interior de corto alcance: ilumina la cabina pero no llega a la criatura (≥ 5 de distancia)', async () => {
  const { ship } = await flying();
  const light = ship.rig.getObjectByName('cockpit-light');
  assert.ok(light?.isLight);
  assert.ok(light.distance > 0 && light.distance < 5, `alcance ${light.distance}`);
  ship.dispose();
});

test('al desactivarla se oculta, y al volver a activarla no se descarga otra vez', async () => {
  const loader = deferredLoader();
  const { ship } = await flying(loader);
  ship.setActive(false);
  assert.equal(ship.rig.visible, false);
  ship.setActive(true);
  assert.equal(ship.rig.visible, true);
  assert.equal(loader.calls(), 1);
  ship.dispose();
});

test('si la cabina no carga, el error es legible y el modo nave sigue funcionando', async () => {
  const { ship, loader, statuses, camera } = make();
  ship.setActive(true);
  loader.reject(new Error('HTTP 404'));
  await tick();
  assert.equal(statuses.at(-1).state, 'error');
  assert.match(statuses.at(-1).message, /404/);
  ship.update({ pose, head: still, stick: { x: 1, y: 1 } });
  assert.ok(camera.position.distanceTo(new THREE.Vector3(...pose.position)) < 1e-9, 'la cámara vuela igual');
  ship.dispose();
});

test('dispose dos veces es seguro, quita la nave de la escena y libera sus recursos', async () => {
  const { ship, scene } = await flying();
  let freed = 0;
  ship.rig.getObjectByName('cockpit_cockpit_0').geometry.addEventListener('dispose', () => freed++);
  ship.dispose();
  ship.dispose();
  assert.equal(freed, 1);
  assert.equal(scene.getObjectByName('cockpit_cockpit_0'), undefined);
});

test('dispose antes de que termine la carga: la cabina que llega tarde no entra y se libera', async () => {
  const { ship, loader, scene } = make();
  ship.setActive(true);
  ship.dispose();
  const gltf = fakeCockpit();
  let freed = false;
  gltf.scene.children[0].geometry.addEventListener('dispose', () => { freed = true; });
  loader.resolve(gltf);
  await tick();
  assert.equal(scene.getObjectByName('cockpit_cockpit_0'), undefined);
  assert.ok(freed);
});

test('los dos cañones están a los lados de la nave, por delante y por debajo del ojo, y viajan con ella', async () => {
  const { ship, scene } = await flying();
  ship.update({ pose, head: still, stick: { x: 0, y: 0 } });
  scene.updateMatrixWorld(true);
  const muzzles = ship.muzzles([new THREE.Vector3(), new THREE.Vector3()]);
  const [left, right] = muzzles.map((m) => ship.rig.worldToLocal(m.clone()));
  assert.ok(left.x < -0.3 && right.x > 0.3, 'uno a cada lado');
  assert.ok(left.y < 0 && left.z < 0, 'por debajo y por delante del ojo');
  ship.dispose();
});

// ---------- Cañones visibles y fogonazo (el láser no debe salir "de la nada") ----------

test('hay dos cañones dibujados cuya boca coincide con el origen del láser', async () => {
  const { ship, scene } = await flying();
  ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0 });
  scene.updateMatrixWorld(true);
  const muzzles = ship.muzzles([new THREE.Vector3(), new THREE.Vector3()]);
  ['gun-left', 'gun-right'].forEach((name, i) => {
    const gun = ship.rig.getObjectByName(name);
    assert.ok(gun, name);
    const tip = gun.getObjectByName('muzzle').getWorldPosition(new THREE.Vector3());
    assert.ok(tip.distanceTo(muzzles[i]) < 1e-6, `${name}: la boca está donde nace el rayo`);
  });
  ship.dispose();
});

test('al disparar con destello, fogonazo y luz en la boca que se apagan solos en ~0,25 s', async () => {
  const { ship } = await flying();
  const glow = ship.rig.getObjectByName('gun-left').getObjectByName('muzzle-flash');
  const light = ship.rig.getObjectByName('gun-left').getObjectByName('muzzle-light');
  ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0 });
  assert.equal(glow.visible, false);
  assert.equal(light.intensity, 0);
  ship.flashGuns({ flash: true, reducedMotion: false });
  ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0 });
  assert.ok(glow.visible && light.intensity > 1, `luz ${light.intensity}`);
  for (let i = 0; i < 18; i++) ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 1 / 60 });
  assert.equal(glow.visible, false);
  assert.equal(light.intensity, 0);
  ship.dispose();
});

test('sin destello o con movimiento reducido: brillo suave en la boca, sin destello de luz', async () => {
  for (const shot of [{ flash: false, reducedMotion: false }, { flash: true, reducedMotion: true }]) {
    const { ship } = await flying();
    ship.flashGuns(shot);
    ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0 });
    const gun = ship.rig.getObjectByName('gun-right');
    assert.ok(gun.getObjectByName('muzzle-flash').visible, 'se ve que dispara');
    assert.equal(gun.getObjectByName('muzzle-light').intensity, 0, `sin destello: ${JSON.stringify(shot)}`);
    ship.dispose();
  }
});

test('los cañones se crean una sola vez: disparar mil veces no crea geometrías ni materiales', async () => {
  const { ship } = await flying();
  const count = () => { const set = new Set(); ship.rig.traverse((o) => { if (o.geometry) set.add(o.geometry); if (o.material) set.add(o.material); }); return set.size; };
  const before = count();
  for (let i = 0; i < 1000; i++) { ship.flashGuns({ flash: i % 2 === 0, reducedMotion: false }); ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 1 / 60 }); }
  assert.equal(count(), before);
  ship.dispose();
});

test('cada cañón va unido al casco con un soporte que llega desde el cañón hasta el lateral de la cabina', async () => {
  const { ship, scene } = await flying();
  ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0 });
  scene.updateMatrixWorld(true);
  for (const name of ['gun-left', 'gun-right']) {
    const gun = ship.rig.getObjectByName(name);
    const mount = gun.getObjectByName('gun-mount');
    assert.ok(mount, `${name} tiene soporte`);
    const box = new THREE.Box3().setFromObject(mount);
    const inRig = [box.min, box.max].map((p) => ship.rig.worldToLocal(p.clone()));
    const xs = inRig.map((p) => Math.abs(p.x));
    assert.ok(Math.min(...xs) <= 0.45, `${name}: llega hasta el casco (|x| ≤ 0,45): ${xs}`);
    const gunX = Math.abs(ship.rig.worldToLocal(gun.getWorldPosition(new THREE.Vector3())).x);
    assert.ok(Math.max(...xs) >= gunX - 1e-6, `${name}: llega hasta el cañón (|x| = ${gunX}): ${xs}`);
  }
  ship.dispose();
});

test('mapa de entorno solo para la nave: se aplica a la cabina (aunque cargue después) y a los cañones', async () => {
  const loader = deferredLoader();
  const { ship } = make(loader);
  const environment = new THREE.Texture();
  ship.setEnvironment(environment);
  ship.setActive(true);
  loader.resolve(fakeCockpit());
  await tick();
  const materials = new Set();
  ship.rig.traverse((o) => { if (o.isMesh && o.material?.isMeshStandardMaterial) materials.add(o.material); });
  assert.ok(materials.size >= 3, 'cabina, palanca y cañones');
  for (const material of materials) {
    assert.equal(material.envMap, environment);
    assert.ok(material.envMapIntensity > 0 && material.envMapIntensity <= 1);
  }
  ship.dispose();
});

// ---------- Pantallas de la cabina: vida y BPM en los 3 monitores (decisión 43) ----------

/** Canvas falso (en Node no hay DOM): registra lo que se escribe. */
function fakeCanvas() {
  const texts = [];
  const ctx = new Proxy({ fillText: (text) => texts.push(String(text)) }, { get: (target, key) => (key in target ? target[key] : () => {}), set: () => true });
  return { canvas: { width: 0, height: 0, getContext: () => ctx }, texts };
}
function cockpitWithMonitors() {
  const gltf = fakeCockpit();
  const monitors = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), new THREE.MeshStandardMaterial({ name: 'displ' }));
  monitors.name = 'monitors_displ_0';
  gltf.scene.add(monitors);
  return gltf;
}
async function withMonitors() {
  const loader = deferredLoader();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  scene.add(camera);
  const fake = fakeCanvas();
  const ship = createShip({ THREE, scene, camera, options: { loadModel: loader.load, createCanvas: () => fake.canvas } });
  ship.setActive(true);
  loader.resolve(cockpitWithMonitors());
  await tick();
  return { ship, fake, monitors: ship.rig.getObjectByName('monitors_displ_0') };
}

test('las pantallas de la cabina pasan a mostrar una textura dibujada (vida y BPM), también como emisivo', async () => {
  const { ship, monitors } = await withMonitors();
  assert.ok(monitors.material.map?.isCanvasTexture, 'map = canvas');
  assert.equal(monitors.material.emissiveMap, monitors.material.map, 'brillan como pantallas');
  assert.equal(monitors.material.map.flipY, false, 'misma orientación que las texturas glTF (UV del atlas)');
  ship.dispose();
});

test('muestran el % de vida y el BPM, y FURY durante la furia', async () => {
  const { ship, fake } = await withMonitors();
  ship.setDisplay({ health: 0.64, bpm: 108, fury: 0 });
  ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0.25 });
  assert.ok(fake.texts.some((t) => t.includes('64%')), fake.texts.join(' | '));
  assert.ok(fake.texts.some((t) => t.includes('108')));
  ship.setDisplay({ health: 0, bpm: 108, fury: 1 });
  // El paso de tiempo se recorta a 0,1 s por frame (como todo el sistema): 0,3 s en tres frames.
  for (let i = 0; i < 3; i++) ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0.1 });
  assert.ok(fake.texts.some((t) => t.includes('FURY')));
  ship.dispose();
});

test('se redibujan como mucho 5 veces por segundo (no en cada frame)', async () => {
  const { ship, fake } = await withMonitors();
  ship.setDisplay({ health: 1, bpm: 0, fury: 0 });
  for (let i = 0; i < 60; i++) { ship.setDisplay({ health: 1 - i / 100, bpm: 100, fury: 0 }); ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 1 / 60 }); }
  const draws = fake.texts.filter((t) => t.includes('%')).length;
  assert.ok(draws >= 4 && draws <= 6, `${draws} redibujos en 1 s`);
  ship.dispose();
});

test('sin monitores en el modelo no pasa nada; dispose libera la textura de las pantallas', async () => {
  const { ship } = await flying(); // la cabina falsa básica no tiene monitores
  ship.setDisplay({ health: 0.5, bpm: 90, fury: 0 });
  ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0.3 });
  ship.dispose();
  const made = await withMonitors();
  let freed = false;
  made.monitors.material.map.addEventListener('dispose', () => { freed = true; });
  made.ship.dispose();
  assert.ok(freed);
});

test('A3: el monitor de arriba muestra los corazones de la nave (2.5/3) y se redibuja al perder medio', async () => {
  const { ship, fake } = await withMonitors();
  ship.setDisplay({ health: 1, bpm: 100, fury: 0, hearts: 3 });
  ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0.25 });
  assert.ok(fake.texts.some((t) => t.includes('3/3')), fake.texts.join(' | '));
  ship.setDisplay({ health: 1, bpm: 100, fury: 0, hearts: 2.5 });
  for (let i = 0; i < 3; i++) ship.update({ pose, head: still, stick: { x: 0, y: 0 }, delta: 0.1 });
  assert.ok(fake.texts.some((t) => t.includes('2.5/3')), fake.texts.join(' | '));
  ship.dispose();
});
