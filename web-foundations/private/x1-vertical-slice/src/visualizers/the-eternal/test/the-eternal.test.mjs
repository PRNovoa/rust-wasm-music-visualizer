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

// ---------- Universo: pulso y brillo (decisión 26) ----------

const starsOf = (scene) => scene.getObjectByName('stars');

test('en cada onset las estrellas se acercan un poco y en silencio vuelven a su sitio', () => {
  const { scene, visualizer } = make();
  const stars = starsOf(scene);
  visualizer.update(frame({ values: { glow: 0.2, onsetPulse: 1 } }));
  const pulled = stars.scale.x;
  assert.ok(pulled < 1 && pulled >= 0.9, `escala en el onset: ${pulled}`);
  visualizer.update(frame({ values: { glow: 0.2, onsetPulse: 0 } }));
  assert.equal(stars.scale.x, 1);
  visualizer.dispose();
});

test('con movimiento reducido el universo no se mueve con los onsets', () => {
  const { scene, visualizer } = make();
  visualizer.update(frame({ values: { glow: 0.2, onsetPulse: 1 }, reducedMotion: true }));
  assert.equal(starsOf(scene).scale.x, 1);
  visualizer.dispose();
});

test('la energía hace brillar las estrellas; silencio y NaN vuelven al brillo de reposo', () => {
  const { scene, visualizer } = make();
  const material = starsOf(scene).material;
  visualizer.update(frame({ values: { glow: 0.2, starGlow: 0 } }));
  const rest = material.color.r;
  visualizer.update(frame({ values: { glow: 0.2, starGlow: 1 } }));
  assert.ok(material.color.r > rest, `brillo ${material.color.r} > reposo ${rest}`);
  visualizer.update(frame({ values: { glow: 0.2, starGlow: Number.NaN } }));
  assert.equal(material.color.r, rest);
  visualizer.dispose();
});

test('los agudos hacen titilar las estrellas, de forma repetible, y nunca con movimiento reducido', () => {
  const colors = (twinkle, reducedMotion, motionTime = 1.3) => {
    const { scene, visualizer } = make();
    visualizer.update(frame({ values: { glow: 0.2, twinkle }, motionTime, reducedMotion }));
    const copy = Array.from(starsOf(scene).instanceColor.array);
    visualizer.dispose();
    return copy;
  };
  const base = colors(0, false);
  assert.notDeepEqual(colors(1, false), base, 'con agudos los colores cambian');
  assert.deepEqual(colors(1, false), colors(1, false), 'mismo tiempo, mismo titileo');
  assert.deepEqual(colors(1, true), base, 'movimiento reducido: sin titileo');
});

test('tras titilar, si los agudos callan las estrellas recuperan su color', () => {
  const { scene, visualizer } = make();
  visualizer.update(frame({ values: { glow: 0.2, twinkle: 0 } }));
  const base = Array.from(starsOf(scene).instanceColor.array);
  visualizer.update(frame({ values: { glow: 0.2, twinkle: 1 }, motionTime: 2 }));
  visualizer.update(frame({ values: { glow: 0.2, twinkle: 0 }, motionTime: 2.1 }));
  assert.deepEqual(Array.from(starsOf(scene).instanceColor.array), base);
  visualizer.dispose();
});

// ---------- Presets: canales → huesos (paso 6) ----------
// Esqueleto falso con los nombres que deja GLTFLoader en el GLB real (sin puntos): cuerpo, cabeza, Sun,
// una cadena de tentáculo de 3 huesos y un anillo. La ola la calcula MI kernel real (tentacle_wave).
import { readFile } from 'node:fs/promises';
const wasm = await WebAssembly.instantiate(await readFile(new URL('../wasm/the_eternal_kernel.wasm', import.meta.url)));
const tentacleWave = wasm.instance.exports.tentacle_wave;

function riggedGltf() {
  const gltf = fakeGltf();
  const bone = (name, parent) => { const b = new THREE.Bone(); b.name = name; parent.add(b); return b; };
  const rootBone = bone('root001_030', gltf.scene);
  const body = bone('Tentacle049_0522', rootBone);
  const head = bone('Head_1_0523', body);
  bone('Sun_0506', head);
  let link = body;
  for (const name of ['Tentacle_0532', 'Tentacle001_0533', 'Tentacle002_0534']) { link = bone(name, link); link.position.y = 0.5; }
  bone('Tentacle002_end_0810', link);
  bone('Ring_1_0521', rootBone);
  // Brazos: nombres de los DEF del rig Rigify tras GLTFLoader (sin puntos).
  for (const name of ['DEF-upper_armL_070', 'DEF-upper_armR_0188', 'DEF-upper_armL002_0307', 'DEF-upper_armR002_0430']) bone(name, rootBone);
  // Como en el GLB: el pulgar cuelga de la cadena ORG, con otros ejes locales que la DEF, pero empieza
  // en el mismo sitio que la mano DEF. Marcadores: "hand-tip" (en la cadena DEF) y "thumb-tip" (en la ORG).
  const def = gltf.scene.getObjectByName('DEF-upper_armL_070');
  const org = bone('ORG-upper_armL_034', rootBone);
  org.quaternion.setFromAxisAngle(new THREE.Vector3(0.3, 1, 0.2).normalize(), 1.1);
  const handTip = bone('hand-tip', def);
  handTip.position.set(0, 2, 0);
  const thumbTip = bone('thumb-tip', org);
  gltf.scene.updateMatrixWorld(true);
  thumbTip.position.copy(org.worldToLocal(def.localToWorld(new THREE.Vector3(0, 2, 0))));
  return gltf;
}

async function rigged() {
  const loader = deferredLoader();
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: silence(), options: { loadModel: loader.load, starCount: 10, tentacleWave } });
  loader.resolve(riggedGltf());
  await tick();
  const get = (name) => scene.getObjectByName(name);
  return { scene, visualizer, get };
}

const still = { wave: 0, pulse: 0, clap: 0, stretch: 0, phase: 0 };
const drive = (visualizer, channels) => visualizer.update(frame({ values: { glow: 0.5, channels: { ...still, ...channels } } }));
const angleFromRest = (bone, rest) => bone.quaternion.angleTo(rest);

test('silencio: los huesos quedan en su pose de reposo, también después de haberse movido (no se acumula)', async () => {
  const { visualizer, get } = await rigged();
  const names = ['Tentacle049_0522', 'Head_1_0523', 'Sun_0506', 'Tentacle_0532', 'Tentacle002_0534', 'Ring_1_0521'];
  drive(visualizer, still);
  const rest = names.map((n) => get(n).quaternion.clone());
  for (let i = 0; i < 30; i++) drive(visualizer, { wave: 1, pulse: 1, clap: 1, stretch: 1, phase: i / 5 });
  drive(visualizer, still);
  names.forEach((n, i) => assert.ok(angleFromRest(get(n), rest[i]) < 1e-6, `${n} volvió al reposo`));
  assert.equal(get('Sun_0506').scale.x, 1);
  visualizer.dispose();
});

test('aleteo: la punta del tentáculo se mueve más que la base, y la misma fase da la misma pose', async () => {
  const { visualizer, get } = await rigged();
  drive(visualizer, still);
  const base = get('Tentacle_0532').quaternion.clone();
  const tip = get('Tentacle002_0534').quaternion.clone();
  drive(visualizer, { wave: 1, phase: 1.1 });
  const baseAngle = angleFromRest(get('Tentacle_0532'), base);
  const tipAngle = angleFromRest(get('Tentacle002_0534'), tip);
  assert.ok(tipAngle > baseAngle && tipAngle > 0.05, `punta ${tipAngle} > base ${baseAngle}`);
  const pose = get('Tentacle002_0534').quaternion.toArray();
  drive(visualizer, { wave: 1, phase: 1.1 });
  // Componentes exactos: angleTo() usa acos y cerca de 0 da ~1e-8 aunque los cuaternios sean idénticos.
  assert.deepEqual(get('Tentacle002_0534').quaternion.toArray(), pose, 'determinista');
  visualizer.dispose();
});

test('pulso: el Sun crece y los ojos brillan más que con el glow solo', async () => {
  const { scene, visualizer, get } = await rigged();
  drive(visualizer, { pulse: 1 });
  assert.ok(get('Sun_0506').scale.x > 1.3);
  assert.ok(scene.getObjectByName('body').material.emissiveIntensity > 0.5);
  visualizer.dispose();
});

// ---------- Universo quieto (botón "Universe", decisión 29) ----------

test('con el universo desactivado las estrellas no se mueven, no laten, no titilan ni cambian de brillo', () => {
  const { scene, visualizer } = make();
  const stars = starsOf(scene);
  visualizer.update(frame({ values: { glow: 0.2 }, motionTime: 0 }));
  const rest = { rotation: stars.rotation.y, color: stars.material.color.r, colors: Array.from(stars.instanceColor.array) };
  const loudUniverse = { glow: 0.2, onsetPulse: 1, starGlow: 1, twinkle: 1, universeStill: true };
  visualizer.update(frame({ values: loudUniverse, motionTime: 40 }));
  assert.equal(stars.scale.x, 1, 'sin pulso');
  assert.equal(stars.rotation.y, rest.rotation, 'sin giro');
  assert.equal(stars.material.color.r, rest.color, 'sin cambio de brillo');
  assert.deepEqual(Array.from(stars.instanceColor.array), rest.colors, 'sin titileo');
  visualizer.dispose();
});

test('al reactivar el universo vuelve a reaccionar', () => {
  const { scene, visualizer } = make();
  visualizer.update(frame({ values: { glow: 0.2, onsetPulse: 1, universeStill: true } }));
  visualizer.update(frame({ values: { glow: 0.2, onsetPulse: 1, universeStill: false } }));
  assert.ok(starsOf(scene).scale.x < 1);
  visualizer.dispose();
});

test('Arms: la palmada junta los brazos de arriba (izquierdo +Z, derecho −Z) y vuelve al reposo', async () => {
  const { visualizer, get } = await rigged();
  drive(visualizer, { clap: 1 });
  assert.ok(get('DEF-upper_armL_070').rotation.z > 0.5, `izquierdo ${get('DEF-upper_armL_070').rotation.z}`);
  assert.ok(get('DEF-upper_armR_0188').rotation.z < -0.5, `derecho ${get('DEF-upper_armR_0188').rotation.z}`);
  // Math.abs: tras restaurar el cuaternio, three.js puede dar -0 (mismo ángulo; assert.equal distingue -0 de 0).
  assert.ok(Math.abs(get('DEF-upper_armL002_0307').rotation.x) < 1e-12, 'la palmada no mueve los de abajo');
  drive(visualizer, still);
  assert.ok(Math.abs(get('DEF-upper_armL_070').rotation.z) < 1e-12, 'vuelve al reposo');
  visualizer.dispose();
});

test('Arms: al estirarse los de arriba se abren y los de abajo se levantan, los cuatro a la vez', async () => {
  const { visualizer, get } = await rigged();
  drive(visualizer, { stretch: 1 });
  assert.ok(get('DEF-upper_armL_070').rotation.z < -0.3 && get('DEF-upper_armR_0188').rotation.z > 0.3, 'arriba: se abren');
  assert.ok(get('DEF-upper_armL002_0307').rotation.x > 0.3 && get('DEF-upper_armR002_0430').rotation.x > 0.3, 'abajo: se levantan');
  visualizer.dispose();
});

test('Arms: el pulgar (cadena ORG) sigue pegado a la mano (cadena DEF) al dar la palmada y al estirarse', async () => {
  const { scene, visualizer, get } = await rigged();
  const gap = () => {
    scene.updateMatrixWorld(true);
    return get('hand-tip').getWorldPosition(new THREE.Vector3()).distanceTo(get('thumb-tip').getWorldPosition(new THREE.Vector3()));
  };
  drive(visualizer, still);
  const restHand = get('hand-tip').getWorldPosition(new THREE.Vector3());
  assert.ok(gap() < 1e-6, 'en reposo están juntos');
  for (const channels of [{ clap: 1 }, { stretch: 1 }, { clap: 0.6, stretch: 0.8 }]) {
    drive(visualizer, channels);
    assert.ok(get('hand-tip').getWorldPosition(new THREE.Vector3()).distanceTo(restHand) > 0.1, 'la mano se ha movido');
    assert.ok(gap() < 1e-5, `pulgar separado de la mano ${gap()} con ${JSON.stringify(channels)}`);
  }
  visualizer.dispose();
});

test('aleteo: la fase la marca presets.js (no el reloj), así que media vuelta después la ola va al revés', async () => {
  const { visualizer, get } = await rigged();
  drive(visualizer, still);
  const rest = get('Tentacle002_0534').quaternion.clone();
  drive(visualizer, { wave: 1, phase: 0.4 });
  const a = get('Tentacle002_0534').quaternion.clone();
  drive(visualizer, { wave: 1, phase: 0.4 + Math.PI });
  const b = get('Tentacle002_0534').quaternion.clone();
  // Ida y vuelta: los dos giros respecto al reposo tienen el mismo tamaño y sentido opuesto.
  assert.ok(Math.abs(a.angleTo(rest) - b.angleTo(rest)) < 1e-6 && a.angleTo(b) > 0.1);
  visualizer.dispose();
});

// ---------- Punto de mira: el torso real (la nave apunta ahí en modo nave) ----------

test('aimPoint: antes de cargar no hay; después es el punto medio entre el cuerpo y la cabeza, en el mundo', async () => {
  const loader = deferredLoader();
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: silence(), options: { loadModel: loader.load, starCount: 1, tentacleWave } });
  assert.equal(visualizer.aimPoint(new THREE.Vector3()), null);
  const gltf = riggedGltf();
  gltf.scene.getObjectByName('Tentacle049_0522').position.set(0, 0, 1);
  gltf.scene.getObjectByName('Head_1_0523').position.set(0, 2, 0);
  loader.resolve(gltf);
  await tick();
  visualizer.update(frame());
  scene.updateMatrixWorld(true);
  const body = scene.getObjectByName('Tentacle049_0522').getWorldPosition(new THREE.Vector3());
  const head = scene.getObjectByName('Head_1_0523').getWorldPosition(new THREE.Vector3());
  const aim = visualizer.aimPoint(new THREE.Vector3());
  assert.ok(aim.distanceTo(body.clone().add(head).multiplyScalar(0.5)) < 1e-9, `aim ${aim.toArray()}`);
  assert.ok(Math.abs(aim.z) > 0.01, 'no es el centro de la caja: la criatura está curvada');
  visualizer.dispose();
});

test('partPosition: cabeza = hueso de la cabeza; cuerpo = punto de mira; sin ese hueso, el punto de mira', async () => {
  const loader = deferredLoader();
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: silence(), options: { loadModel: loader.load, starCount: 1, tentacleWave } });
  assert.equal(visualizer.partPosition('head', new THREE.Vector3()), null, 'sin modelo, nada');
  const gltf = riggedGltf();
  gltf.scene.getObjectByName('Head_1_0523').position.set(0, 2, 0);
  loader.resolve(gltf);
  await tick();
  visualizer.update(frame());
  scene.updateMatrixWorld(true);
  const head = scene.getObjectByName('Head_1_0523').getWorldPosition(new THREE.Vector3());
  assert.ok(visualizer.partPosition('head', new THREE.Vector3()).distanceTo(head) < 1e-9);
  const aim = visualizer.aimPoint(new THREE.Vector3());
  assert.ok(visualizer.partPosition('body', new THREE.Vector3()).distanceTo(aim) < 1e-9);
  assert.ok(visualizer.partPosition('lowerR', new THREE.Vector3()).distanceTo(aim) < 1e-9, 'el falso no tiene manos: cae en el cuerpo');
  const tip = scene.getObjectByName('Tentacle002_0534').getWorldPosition(new THREE.Vector3());
  assert.ok(visualizer.partPosition('tentacle', new THREE.Vector3()).distanceTo(tip) < 1e-9, 'tentáculo = su punta');
  visualizer.dispose();
});

// ---------- Impactos y furia (A2, paso 5) ----------

const hitFrame = (visualizer, combat, { channels = {}, reducedMotion = false, onsetPulse = 0 } = {}) =>
  visualizer.update(frame({ values: { glow: 0.5, onsetPulse, channels: { ...still, ...channels }, combat: { recoil: {}, fury: 0, ...combat } }, reducedMotion }));

test('retroceso: la cabeza golpeada se echa atrás y vuelve a su pose al calmarse (sin acumularse)', async () => {
  const { visualizer, get } = await rigged();
  hitFrame(visualizer, {});
  const rest = get('Head_1_0523').quaternion.clone();
  const body = get('Tentacle049_0522').quaternion.clone();
  hitFrame(visualizer, { recoil: { head: 1 } });
  assert.ok(get('Head_1_0523').quaternion.angleTo(rest) > 0.3, 'la cabeza retrocede');
  for (let i = 0; i < 5; i++) hitFrame(visualizer, { recoil: { body: 1 } });
  assert.ok(get('Tentacle049_0522').quaternion.angleTo(body) > 0.15, 'el cuerpo retrocede');
  hitFrame(visualizer, {});
  assert.ok(get('Head_1_0523').quaternion.angleTo(rest) < 1e-6 && get('Tentacle049_0522').quaternion.angleTo(body) < 1e-6, 'vuelven sin acumular');
  visualizer.dispose();
});

test('retroceso de un brazo: se abre hacia fuera (lo contrario de la palmada) y el pulgar lo acompaña', async () => {
  const { scene, visualizer, get } = await rigged();
  hitFrame(visualizer, { recoil: { upperL: 1 } });
  assert.ok(get('DEF-upper_armL_070').rotation.z < -0.3, `hacia fuera: ${get('DEF-upper_armL_070').rotation.z}`);
  scene.updateMatrixWorld(true);
  const gap = get('hand-tip').getWorldPosition(new THREE.Vector3()).distanceTo(get('thumb-tip').getWorldPosition(new THREE.Vector3()));
  assert.ok(gap < 1e-5, `pulgar pegado: ${gap}`);
  visualizer.dispose();
});

test('con movimiento reducido el retroceso es mínimo (≤ 15 %)', async () => {
  const angle = async (reducedMotion) => {
    const { visualizer, get } = await rigged();
    hitFrame(visualizer, {}, { reducedMotion });
    const rest = get('Head_1_0523').quaternion.clone();
    hitFrame(visualizer, { recoil: { head: 1 } }, { reducedMotion });
    const a = get('Head_1_0523').quaternion.angleTo(rest);
    visualizer.dispose();
    return a;
  };
  const normal = await angle(false), reduced = await angle(true);
  assert.ok(reduced <= normal * 0.15 + 1e-6, `reducido ${reduced} frente a ${normal}`);
});

test('furia: los ojos se vuelven rojos y brillan más; al acabar recuperan su color', async () => {
  const { scene, visualizer } = await rigged();
  const eyes = scene.getObjectByName('body').material;
  hitFrame(visualizer, {});
  const color = eyes.emissive.clone(), intensity = eyes.emissiveIntensity;
  hitFrame(visualizer, { fury: 1 });
  assert.ok(eyes.emissive.r > 0.9 && eyes.emissive.g < 0.4 && eyes.emissive.b < 0.4, `rojo: ${eyes.emissive.toArray()}`);
  assert.ok(eyes.emissiveIntensity > intensity * 1.5);
  hitFrame(visualizer, { fury: 0 });
  assert.ok(eyes.emissive.equals(color) && eyes.emissiveIntensity === intensity, 'vuelve a su color');
  visualizer.dispose();
});

test('furia: exagera los movimientos (el Sun crece más) y hace latir más fuerte el universo', async () => {
  const sunWith = async (fury) => { const { visualizer, get } = await rigged(); hitFrame(visualizer, { fury }, { channels: { pulse: 1 } }); const s = get('Sun_0506').scale.x; visualizer.dispose(); return s; };
  assert.ok(await sunWith(1) > await sunWith(0) * 1.2);
  const starsWith = (fury) => { const { scene, visualizer } = make(); hitFrame(visualizer, { fury }, { onsetPulse: 1 }); const s = starsOf(scene).scale.x; visualizer.dispose(); return s; };
  assert.ok(starsWith(1) < starsWith(0), 'el campo se encoge más');
});

// ---------- Materiales unlit (como el GLB real: KHR_materials_unlit → MeshBasicMaterial, sin emisivo) ----------

async function unlitCreature() {
  const loader = deferredLoader();
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: silence(), options: { loadModel: loader.load, starCount: 1, tentacleWave } });
  const gltf = riggedGltf();
  const skin = new THREE.MeshBasicMaterial({ color: '#ffffff', name: 'TT_checker_512x512_UV_GRID' });
  gltf.scene.getObjectByName('body').material = skin;
  loader.resolve(gltf);
  await tick();
  return { visualizer, skin };
}

test('unlit (como el modelo real): el brillo de la música aclara el color de la criatura; en reposo, su color original', async () => {
  const { visualizer, skin } = await unlitCreature();
  hitFrame(visualizer, {}, {});
  visualizer.update(frame({ values: { glow: 0.2, channels: still, combat: { recoil: {}, fury: 0 } } }));
  assert.ok(skin.color.equals(new THREE.Color('#ffffff')), `reposo: ${skin.color.toArray()}`);
  visualizer.update(frame({ values: { glow: 2.5, channels: still, combat: { recoil: {}, fury: 0 } } }));
  assert.ok(skin.color.r > 1.2, `más brillo: ${skin.color.toArray()}`);
  visualizer.dispose();
});

test('unlit: la furia tiñe de rojo toda la criatura y al acabar vuelve exactamente a su color', async () => {
  const { visualizer, skin } = await unlitCreature();
  visualizer.update(frame({ values: { glow: 0.2, channels: still, combat: { recoil: {}, fury: 1 } } }));
  assert.ok(skin.color.r > 2 * skin.color.g && skin.color.r > 2 * skin.color.b, `roja: ${skin.color.toArray()}`);
  visualizer.update(frame({ values: { glow: 0.2, channels: still, combat: { recoil: {}, fury: 0 } } }));
  assert.ok(skin.color.equals(new THREE.Color('#ffffff')), 'vuelve a su color');
  visualizer.dispose();
});

test('más roja con cada disparo: el rojo crece al bajar la vida y cada impacto da un golpe de rojo extra', async () => {
  const { visualizer, skin } = await unlitCreature();
  const greenWith = (combat) => { visualizer.update(frame({ values: { glow: 0.2, channels: still, combat: { recoil: {}, fury: 0, health: 1, hitFlash: 0, ...combat } } })); return skin.color.g; };
  const full = greenWith({});
  assert.equal(full, 1, 'con la vida llena y sin golpe: su color original');
  const half = greenWith({ health: 0.5 });
  const almost = greenWith({ health: 0.1 });
  const hit = greenWith({ health: 0.5, hitFlash: 1 });
  assert.ok(half < full && almost < half, `progresivo: ${full} > ${half} > ${almost}`);
  assert.ok(hit < half, `golpe extra: ${hit} < ${half}`);
  assert.ok(skin.color.r >= skin.color.g, 'tira a rojo');
  visualizer.dispose();
});

test('crece alrededor de su centro: con growth = 1 mide el doble y su centro no se mueve', async () => {
  const { scene, visualizer, get } = await rigged();
  const box = () => { scene.updateMatrixWorld(true); return new THREE.Box3().setFromObject(get('body')); };
  visualizer.update(frame({ values: { glow: 0.2, channels: still, combat: { recoil: {}, fury: 0, growth: 0 } } }));
  const small = box();
  visualizer.update(frame({ values: { glow: 0.2, channels: still, combat: { recoil: {}, fury: 0, growth: 1 } } }));
  const big = box();
  const h = (b) => b.getSize(new THREE.Vector3()).y;
  assert.ok(Math.abs(h(big) / h(small) - 2) < 1e-6, `×2: ${h(big) / h(small)}`);
  assert.ok(big.getCenter(new THREE.Vector3()).distanceTo(small.getCenter(new THREE.Vector3())) < 1e-6, 'no se desplaza');
  visualizer.dispose();
});

test('A3 calidad: setQuality dibuja una fracción de las estrellas sin crear geometría nueva, y vuelve a todas', () => {
  const { scene, visualizer } = make(); // 50 estrellas
  const stars = starsOf(scene);
  const geometry = stars.geometry;
  visualizer.setQuality({ stars: 0.25 });
  assert.equal(stars.count, 12);
  assert.equal(stars.geometry, geometry);
  visualizer.update(frame()); // el bucle del titileo usa el count reducido sin romper
  visualizer.setQuality({ stars: 1 });
  assert.equal(stars.count, 50);
  visualizer.setQuality({ stars: Number.NaN });
  assert.equal(stars.count, 50, 'NaN = todas');
  visualizer.dispose();
});
