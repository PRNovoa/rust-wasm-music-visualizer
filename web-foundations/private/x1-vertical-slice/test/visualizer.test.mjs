import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { createVisualizer } from '../src/visualizers/night-sanctuary.js';
import { inKeepOut } from '../src/visualizers/night/atmosphere.js';

// The real kernel: the firefly swarm runs in Rust.
const kernel = (await WebAssembly.instantiate(await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url)))).instance.exports;

const FOREST = ['Rock', 'Ground', 'FarCard', ...[1, 2, 3, 4, 5].map((n) => `HeroTree_${n}`),
  ...['A', 'B', 'C'].flatMap((x) => [`TreeProto_${x}`, `FloraProto_${x}`])];
const material = () => new THREE.MeshStandardMaterial({ map: new THREE.Texture() });

// A tiny stand-in for the two GLBs: the forest node names and Titania with a `_cloth` attribute.
function stubModels() {
  const made = { geometries: [], materials: [], textures: [], disposed: new Set() };
  const mesh = (name, geometry = new THREE.BoxGeometry(1, 1, 1)) => {
    const m = new THREE.Mesh(geometry, material());
    m.name = name;
    made.geometries.push(geometry);
    geometry.addEventListener('dispose', () => made.disposed.add(geometry));
    made.materials.push(m.material);
    made.textures.push(m.material.map);
    return m;
  };
  function loadModel(url) {
    const scene = new THREE.Group();
    if (url.includes('forest')) {
      for (const name of FOREST) scene.add(mesh(name, name === 'Rock' ? new THREE.BoxGeometry(2.6, 0.55, 2) : undefined));
      scene.getObjectByName('Rock').position.y = 0.275;
      const instances = new THREE.Object3D();
      instances.name = 'Instances';
      for (const name of FOREST.filter((n) => n.includes('Proto'))) instances.userData[name] = JSON.stringify([[3, -4, 10, 0.5], [-6, 2, 12, 1]]);
      scene.add(instances);
    } else {
      const geometry = new THREE.BoxGeometry(0.5, 1.9, 0.4, 2, 4, 2);
      geometry.setAttribute('_cloth', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(0.5), 1));
      scene.add(mesh('Titania', geometry));
    }
    return Promise.resolve({ scene });
  }
  return { loadModel, made };
}

// Signal values as Rust hands them over, including the scene mappings.
const values = (overrides = {}) => ({
  cloth: 0.5, glow: 0.8, fireflies: 0.6, fogDensity: 0.04, strike: 0.3, tension: 0.4, flash: 0,
  hover: 0.12, tilt: 0.02, sway: -0.01, strikeLight: 1.6, moonbeam: 0.55, emissive: 0.7, fogCards: 0.2,
  lightning: 0, mistDrift: 3, mistOpacity: 0.2, ...overrides,
});

async function setup({ quality = 'high', loadModel } = {}) {
  const scene = new THREE.Scene();
  const models = stubModels();
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { kernel, loadModel: loadModel ?? models.loadModel, quality, modelBase: '/models/' } });
  await visualizer.ready.catch(() => {});
  return { scene, visualizer, models };
}

function transforms(scene) {
  scene.updateMatrixWorld(true);
  const out = [];
  scene.traverse((o) => {
    out.push(o.matrixWorld.elements.map((v) => Math.round(v * 1e6)));
    if (o.isInstancedMesh) out.push([...o.instanceMatrix.array.slice(0, o.count * 16)].map((v) => Math.round(v * 1e6)));
  });
  return out;
}
const fireflies = (scene) => scene.getObjectByName('Fireflies');
const titania = (scene) => scene.getObjectByName('Titania');

test('identical time and values replay identical transforms; changed time moves fireflies', async () => {
  const { scene, visualizer } = await setup();
  const at = (time) => visualizer.update({ values: values(), time, delta: 1 / 60, reducedMotion: false });
  at(10);
  const first = transforms(scene);
  const flies = [...fireflies(scene).instanceMatrix.array];
  at(20);
  assert.notDeepEqual([...fireflies(scene).instanceMatrix.array], flies);
  at(10);
  assert.deepEqual(transforms(scene), first);
  visualizer.dispose();
});

test('pause freezes: same time different delta gives same transforms', async () => {
  const { scene, visualizer } = await setup();
  visualizer.update({ values: values(), time: 5, delta: 1 / 60, reducedMotion: false });
  const first = transforms(scene);
  visualizer.update({ values: values(), time: 5, delta: 0.1, reducedMotion: false });
  visualizer.update({ values: values(), time: 5, delta: 0, reducedMotion: false });
  assert.deepEqual(transforms(scene), first);
  visualizer.dispose();
});

test('reduced motion: no firefly motion; bob and flash come from Rust values', async () => {
  const { scene, visualizer } = await setup();
  const still = (time, extra) => visualizer.update({ values: values(extra), time, delta: 1 / 60, reducedMotion: true });
  still(1.5);
  const y = titania(scene).position.y;
  const flies = [...fireflies(scene).instanceMatrix.array];
  still(4.5);
  assert.equal(titania(scene).position.y, y, 'same hover value, same height at any time');
  assert.deepEqual([...fireflies(scene).instanceMatrix.array], flies, 'no firefly motion');
  still(5, { strikeLight: 3.1 });
  assert.equal(scene.getObjectByName('StrikeGlow').intensity, 3.1, 'the light shows what Rust decided');
  visualizer.dispose();
});

test('values drive heights, lights and uniforms exactly', async () => {
  const { scene, visualizer } = await setup();
  const base = titania(scene).position.y;
  assert.ok(base > 1, 'Titania floats above the rock');
  visualizer.update({ values: values({ hover: 0 }), time: 0, delta: 0, reducedMotion: true });
  const low = titania(scene).position.y;
  visualizer.update({ values: values({ hover: 0.3, moonbeam: 0.75, emissive: 1.1, fogDensity: 0.065, fogCards: 0.35, glow: 1.6 }), time: 0, delta: 0, reducedMotion: true });
  assert.ok(Math.abs(titania(scene).position.y - low - 0.3) < 1e-6, 'hover adds metres');
  assert.equal(scene.getObjectByName('Moonbeam').material.uniforms.uIntensity.value, 0.75);
  assert.equal(titania(scene).material.emissiveIntensity, 1.1);
  assert.equal(scene.fog.density, 0.065);
  const cards = scene.getObjectByName('FogCards').material.uniforms;
  assert.deepEqual([cards.uDensity.value, cards.uGlow.value], [0.35, 1.6]);
  // Cloth uniforms follow the values; the patch adds them and reads `_cloth`.
  const clothMaterial = titania(scene).material;
  const uniforms = clothMaterial.userData.cloth;
  visualizer.update({ values: values({ cloth: 0.9, strike: 0.7, tension: 0.2 }), time: 3, delta: 0, reducedMotion: false });
  assert.deepEqual([uniforms.uCloth.value, uniforms.uWind.value, uniforms.uTime.value, uniforms.uReduced.value], [0.9, 0.2, 3, 0]);
  assert.equal(uniforms.uStrike, undefined, 'strikes no longer snap the cloth');
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  clothMaterial.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('attribute float _cloth'));
  assert.equal(shader.uniforms.uCloth, uniforms.uCloth);
  // Fog cards read the shared light list: the strike light, the four brightest fireflies and
  // the lightning.
  assert.equal(visualizer.lights.length, 6);
  for (const light of visualizer.lights) assert.ok(Number.isFinite(light.intensity()) && light.intensity() >= 0);
  assert.ok(visualizer.lights.slice(1).some((l) => l.intensity() > 0), 'lit fireflies feed the fog');
  visualizer.dispose();
});

test('tilt, sway, lightning, mist and the reveal fog come from Rust values', async () => {
  const { scene, visualizer } = await setup();
  const pose = titania(scene).rotation.clone();
  visualizer.update({ values: values({ tilt: 0.04, sway: -0.03 }), time: 1, delta: 0, reducedMotion: false });
  assert.ok(Math.abs(titania(scene).rotation.x - pose.x - 0.04) < 1e-6 && Math.abs(titania(scene).rotation.z - pose.z + 0.03) < 1e-6);
  visualizer.update({ values: values({ tilt: 0, sway: 0 }), time: 1, delta: 0, reducedMotion: false });
  assert.ok(Math.abs(titania(scene).rotation.x - pose.x) < 1e-6, 'tilt does not accumulate');
  // No light of its own (each one costs every forest shader, even at 0): a bolt brightens the sky light.
  let lightCount = 0;
  scene.traverse((o) => { if (o.isLight) lightCount++; });
  assert.equal(lightCount, 4, 'hemisphere, moon, fill and strike glow only');
  let sky; scene.traverse((o) => { if (o.isHemisphereLight) sky = o; });
  const streak = scene.getObjectByName('LightningStreak');
  const calm = sky.intensity;
  assert.equal(streak.visible, false);
  const dark = scene.background.clone();
  visualizer.update({ values: values({ lightning: 1 }), time: 1, delta: 0, reducedMotion: false });
  assert.ok(sky.intensity > calm * 2 && streak.visible);
  assert.ok(scene.background.b > dark.b, 'the sky turns blue');
  assert.ok(visualizer.lights.at(-1).intensity() > 0, 'lightning lights the fog cards');
  const mist = scene.getObjectByName('GroundMist').material.uniforms;
  assert.deepEqual([mist.uDrift.value, mist.uOpacity.value, mist.uLightning.value], [3, 0.2, 1]);
  visualizer.update({ values: values({ fogDensity: 0.05 }), time: 1, delta: 0, reducedMotion: false, fogScale: 5 });
  assert.ok(Math.abs(scene.fog.density - 0.25) < 1e-9, 'the reveal thickens the fog');
  visualizer.dispose();
});

test('no fog card stands between Titania and any reachable camera', async () => {
  const { scene, visualizer } = await setup();
  const cards = scene.getObjectByName('FogCards');
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), size = new THREE.Vector3();
  for (let i = 0; i < 36; i++) {
    cards.getMatrixAt(i, m);
    m.decompose(p, q, size);
    assert.ok(!inKeepOut(p.x, p.z, size.x), `card ${i} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    assert.ok(size.x > 0, `card ${i} placed`);
  }
  visualizer.dispose();
});

test('a missing kernel is a clear error', () => {
  assert.throws(() => createVisualizer({ scene: new THREE.Scene(), THREE, features: {}, options: {} }), /options\.kernel/);
});

test('dispose twice frees each geometry, material, texture once and empties the scene', async () => {
  const { scene, visualizer, models } = await setup();
  visualizer.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false });
  const resources = new Set([...models.made.geometries, ...models.made.materials, ...models.made.textures]);
  scene.traverse((o) => {
    if (o.geometry) resources.add(o.geometry);
    for (const m of [o.material].flat().filter(Boolean)) resources.add(m);
  });
  const counts = new Map([...resources].map((r) => [r, 0]));
  for (const r of resources) r.addEventListener('dispose', () => counts.set(r, counts.get(r) + 1));
  visualizer.dispose();
  visualizer.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(scene.fog, null);
  const wrong = [...counts].filter(([, n]) => n !== 1).map(([r, n]) => `${r.type}:${n}`);
  assert.deepEqual(wrong, []);
});

test('model load failure rejects ready, keeps update/dispose safe', async () => {
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { kernel, loadModel: () => Promise.reject(Error('404')), quality: 'high', modelBase: '/models/' } });
  await assert.rejects(visualizer.ready, (error) => error instanceof Error && /The forest could not load \(404\)\. Titania could not load \(404\)/.test(error.message));
  visualizer.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false });
  assert.ok(fireflies(scene), 'the procedural scene still renders');
  visualizer.dispose();
  assert.equal(scene.children.length, 0);
});

test('model resolving after dispose adds nothing to the scene', async () => {
  const scene = new THREE.Scene();
  const { loadModel, made } = stubModels();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { kernel, loadModel: (url) => gate.then(() => loadModel(url)), quality: 'high', modelBase: '/models/' } });
  visualizer.dispose();
  release();
  await visualizer.ready.catch(() => {});
  assert.equal(scene.children.length, 0);
  assert.ok(made.geometries.length > 0);
  assert.equal(made.disposed.size, made.geometries.length, 'late models are freed, not kept');
  visualizer.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false });
});

const LOW = { fireflies: 120, fogCards: 14, shadowSize: 1024, mist: 0 };
const HIGH = { fireflies: 300, fogCards: 36, shadowSize: 2048, mist: 1 };

test("setQuality with Rust's low tier reduces firefly and fog card counts without leaking resources", async () => {
  const { scene, visualizer } = await setup();
  const count = () => ({ flies: fireflies(scene).count, cards: scene.getObjectByName('FogCards').count });
  assert.deepEqual(count(), { flies: 300, cards: 36 });
  const before = new Set();
  scene.traverse((o) => { if (o.geometry) before.add(o.geometry); });
  visualizer.setQuality(LOW);
  visualizer.update({ values: values(), time: 2, delta: 1 / 60, reducedMotion: false });
  assert.deepEqual(count(), { flies: 120, cards: 14 });
  assert.equal(scene.getObjectByName('GroundMist').visible, false, 'low drops the mist');
  const after = new Set();
  scene.traverse((o) => { if (o.geometry) after.add(o.geometry); });
  assert.deepEqual([...after].filter((g) => !before.has(g)), [], 'no new geometry');
  visualizer.setQuality(HIGH);
  assert.deepEqual(count(), { flies: 300, cards: 36 });
  assert.equal(scene.getObjectByName('GroundMist').visible, true);
  visualizer.dispose();
});

test('low quality loads the 1k Titania', async () => {
  const urls = [];
  const { loadModel } = stubModels();
  const { visualizer } = await setup({ quality: 'low', loadModel: (url) => { urls.push(url); return loadModel(url); } });
  assert.deepEqual(urls.sort(), ['/models/forest.glb', '/models/titania-1k.glb']);
  visualizer.dispose();
});

test('creating and disposing visualizers does not grow Wasm memory (swarm is freed)', async () => {
  const own = (await WebAssembly.instantiate(await readFile(new URL('../public/wasm/visualizer_kernel.wasm', import.meta.url)))).instance.exports;
  const cycle = () => {
    const v = createVisualizer({ scene: new THREE.Scene(), THREE, features: {}, options: { kernel: own, loadModel: () => Promise.reject(Error('none')) } });
    v.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false });
    v.dispose();
  };
  cycle();
  const size = own.memory.buffer.byteLength;
  for (let i = 0; i < 200; i++) cycle();
  assert.equal(own.memory.buffer.byteLength, size);
});

test('models: false (software renderer) loads nothing and still resolves ready', async () => {
  const scene = new THREE.Scene();
  const loads = [];
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { kernel, models: false, loadModel: (url) => { loads.push(url); return Promise.reject(Error('should not load')); } } });
  await visualizer.ready;
  assert.deepEqual(loads, []);
  visualizer.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false });
  assert.ok(fireflies(scene) && scene.getObjectByName('FogCards'), 'the light scene still renders');
  visualizer.dispose();
});
