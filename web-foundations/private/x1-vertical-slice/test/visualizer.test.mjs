import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualizer } from '../src/visualizers/night-sanctuary.js';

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

const values = (overrides = {}) => ({
  cloth: 0.5, lift: 0.1, glow: 0.8, fireflies: 0.6, fogDensity: 0.04, strike: 0.3, tension: 0.4, flash: 0, ...overrides,
});

async function setup({ quality = 'high', loadModel } = {}) {
  const scene = new THREE.Scene();
  const models = stubModels();
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { loadModel: loadModel ?? models.loadModel, quality, modelBase: '/models/' } });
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

test('reduced motion: no bob, no firefly motion, no flash light spike', async () => {
  const { scene, visualizer } = await setup();
  const still = (time, extra) => visualizer.update({ values: values(extra), time, delta: 1 / 60, reducedMotion: true });
  still(1.5);
  const y = titania(scene).position.y;
  const flies = [...fireflies(scene).instanceMatrix.array];
  still(4.5);
  assert.equal(titania(scene).position.y, y, 'no bob');
  assert.deepEqual([...fireflies(scene).instanceMatrix.array], flies, 'no firefly motion');
  const glow = scene.getObjectByName('StrikeGlow');
  still(5, { flash: 1, strike: 1 });
  assert.ok(Math.abs(glow.intensity - (0.8 * 2 + 1.5)) < 1e-6, `reduced strike glow ${glow.intensity}`);
  visualizer.update({ values: values({ flash: 1, strike: 1 }), time: 5, delta: 1 / 60, reducedMotion: false });
  assert.ok(Math.abs(glow.intensity - (0.8 * 2 + 6)) < 1e-6, `flash spike ${glow.intensity}`);
  visualizer.dispose();
});

test('values change lights and uniforms within documented ranges', async () => {
  const { scene, visualizer } = await setup();
  const base = titania(scene).position.y;
  visualizer.update({ values: values({ lift: 0, glow: 0.15 }), time: 0, delta: 0, reducedMotion: true });
  const low = { y: titania(scene).position.y, beam: scene.getObjectByName('Moonbeam').material.uniforms.uIntensity.value };
  visualizer.update({ values: values({ lift: 0.3, glow: 1.6, fogDensity: 0.065 }), time: 0, delta: 0, reducedMotion: true });
  assert.ok(Math.abs(titania(scene).position.y - low.y - 0.3) < 1e-6, 'lift adds metres');
  assert.ok(base > 1, 'Titania floats above the rock');
  assert.ok(Math.abs(low.beam - (0.35 + 0.25 * 0.15)) < 1e-6);
  assert.ok(Math.abs(scene.getObjectByName('Moonbeam').material.uniforms.uIntensity.value - (0.35 + 0.25 * 1.6)) < 1e-6);
  assert.equal(scene.fog.density, 0.065);
  // Cloth uniforms follow the values; the patch adds them and reads `_cloth`.
  const clothMaterial = titania(scene).material;
  const uniforms = clothMaterial.userData.cloth;
  visualizer.update({ values: values({ cloth: 0.9, strike: 0.7, tension: 0.2 }), time: 3, delta: 0, reducedMotion: false });
  assert.deepEqual([uniforms.uCloth.value, uniforms.uStrike.value, uniforms.uWind.value, uniforms.uTime.value, uniforms.uReduced.value], [0.9, 0.7, 0.2, 3, 0]);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  clothMaterial.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('attribute float _cloth'));
  assert.equal(shader.uniforms.uCloth, uniforms.uCloth);
  // Fog cards read the shared light list; it holds finite intensities.
  assert.ok(visualizer.lights.length >= 2);
  for (const light of visualizer.lights) assert.ok(Number.isFinite(light.intensity()) && light.intensity() >= 0);
  visualizer.dispose();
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
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { loadModel: () => Promise.reject(Error('404')), quality: 'high', modelBase: '/models/' } });
  await assert.rejects(visualizer.ready, (error) => error instanceof Error && /forest\.glb|titania/.test(error.message));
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
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { loadModel: (url) => gate.then(() => loadModel(url)), quality: 'high', modelBase: '/models/' } });
  visualizer.dispose();
  release();
  await visualizer.ready.catch(() => {});
  assert.equal(scene.children.length, 0);
  assert.ok(made.geometries.length > 0);
  assert.equal(made.disposed.size, made.geometries.length, 'late models are freed, not kept');
  visualizer.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false });
});

test("setQuality('low') reduces firefly and fog card counts without leaking resources", async () => {
  const { scene, visualizer } = await setup();
  const count = () => ({ flies: fireflies(scene).count, cards: scene.getObjectByName('FogCards').count });
  assert.deepEqual(count(), { flies: 300, cards: 24 });
  const before = new Set();
  scene.traverse((o) => { if (o.geometry) before.add(o.geometry); });
  visualizer.setQuality('low');
  visualizer.update({ values: values(), time: 2, delta: 1 / 60, reducedMotion: false });
  assert.deepEqual(count(), { flies: 120, cards: 10 });
  const after = new Set();
  scene.traverse((o) => { if (o.geometry) after.add(o.geometry); });
  assert.deepEqual([...after].filter((g) => !before.has(g)), [], 'no new geometry');
  visualizer.setQuality('high');
  assert.deepEqual(count(), { flies: 300, cards: 24 });
  visualizer.dispose();
});

test('low quality loads the 1k Titania', async () => {
  const urls = [];
  const { loadModel } = stubModels();
  const { visualizer } = await setup({ quality: 'low', loadModel: (url) => { urls.push(url); return loadModel(url); } });
  assert.deepEqual(urls.sort(), ['/models/forest.glb', '/models/titania-1k.glb']);
  visualizer.dispose();
});
