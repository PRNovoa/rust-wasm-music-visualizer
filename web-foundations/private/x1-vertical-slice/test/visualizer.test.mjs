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
      Object.assign(scene.getObjectByName('FloraProto_A').material, { name: 'flora_glow', emissiveIntensity: 2 });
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
  lightning: 0, mistDrift: 3, mistOpacity: 0.2, intensity: 0.4, atmosphere: 0.4, ...overrides,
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
  visualizer.update({ values: values({ cloth: 0.9, strike: 0.7, tension: 0.6, atmosphere: 0.2 }), time: 3, delta: 0, reducedMotion: false });
  assert.deepEqual([uniforms.uCloth.value, uniforms.uWind.value, uniforms.uTime.value, uniforms.uReduced.value], [0.9, 0.2, 3, 0]);
  assert.equal(uniforms.uStrike, undefined, 'strikes no longer snap the cloth');
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  clothMaterial.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('attribute float _cloth'));
  assert.equal(shader.uniforms.uCloth, uniforms.uCloth);
  // Fog cards read the shared light list: the strike light, four fixed fireflies and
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
  // One light from the bolt's side (Task 12c: a plausible source direction); the sky light only
  // lifts a little, so the foreground is not washed uniformly blue.
  let lightCount = 0;
  scene.traverse((o) => { if (o.isLight) lightCount++; });
  assert.equal(lightCount, 5, 'hemisphere, moon, fill, strike glow and the lightning light');
  let sky; scene.traverse((o) => { if (o.isHemisphereLight) sky = o; });
  const bolt = scene.getObjectByName('LightningLight');
  const streak = scene.getObjectByName('LightningStreak');
  const calm = sky.intensity;
  assert.equal(streak.visible, false);
  assert.equal(bolt.intensity, 0);
  const from = bolt.position.clone().sub(bolt.target.position).normalize();
  const toStreak = streak.position.clone().setY(0).normalize();
  assert.ok(from.clone().setY(0).normalize().dot(toStreak) > 0.99, 'the light comes from the streak');
  const dark = scene.background.clone();
  visualizer.update({ values: values({ lightning: 1 }), time: 1, delta: 0, reducedMotion: false });
  assert.ok(sky.intensity > calm && sky.intensity < calm * 4 && streak.visible && bolt.intensity > 1);
  assert.ok(scene.background.b > dark.b, 'the sky turns blue');
  assert.ok(visualizer.lights.at(-1).intensity() > 0, 'lightning lights the fog cards');
  const mist = scene.getObjectByName('GroundMist').material.uniforms;
  assert.deepEqual([mist.uDrift.value, mist.uOpacity.value, mist.uLightning.value], [3, 0.2, 1]);
  assert.ok(mist.uFrom.value.clone().normalize().dot(new THREE.Vector2(toStreak.x, toStreak.z)) > 0.99, 'the mist lights up toward the bolt');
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

// Every pose the Rust camera reaches: calm, build and storm over its whole arc, the nudge
// extremes (held), and the portrait pull-back. Positions in metres (x, y, z).
function reachableCameras() {
  const poses = [];
  for (const aspect of [16 / 9, 0.56]) {
    for (const tension of [0, 0.25, 1]) {
      const c = kernel.camera_new();
      const at = (t, nudge = [0, 0, 0], held = 0) => [...new Float32Array(kernel.memory.buffer, kernel.camera_step(c, t, 1 / 30, ...nudge, held, 0, aspect, tension), 3)];
      for (let i = 1; i <= 30 * 30; i++) at(i / 30); // settle on the tension
      for (let i = 0; i <= 90 * 2; i++) poses.push(at(30 + i / 2)); // the whole arc
      for (const nudge of [[-9, 0, 9], [9, 0, 9], [-9, -9, 9], [9, -9, 9], [-9, 9, -9], [9, 9, -9]]) poses.push(at(140, nudge, 1));
      kernel.camera_free(c);
    }
  }
  return poses;
}

// Horizontal distance from point p to the sight line from camera a to Titania at b (x, z only);
// Infinity when p is not between them (behind her or behind the lens cannot cover her).
function toSegment([px, pz], [ax, az], [bx, bz]) {
  const [dx, dz] = [bx - ax, bz - az];
  const t = ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz);
  return t > 0 && t < 1 ? Math.hypot(px - ax - t * dx, pz - az - t * dz) : Infinity;
}

test('no fog card or near firefly covers Titania from any pose the camera reaches', async () => {
  const { scene, visualizer } = await setup();
  const poses = reachableCameras();
  const far = Math.max(...poses.map(([x, , z]) => Math.hypot(x, z)));
  assert.ok(far > 11.5, `portrait pull-back reaches ${far} m`);
  const cards = scene.getObjectByName('FogCards');
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), size = new THREE.Vector3();
  for (let i = 0; i < cards.count; i++) {
    cards.getMatrixAt(i, m);
    m.decompose(p, q, size);
    for (const [x, , z] of poses) {
      // Titania is ~0.6 m wide: a card whose half width reaches her sight line covers her.
      assert.ok(toSegment([p.x, p.z], [x, z], [0, 0]) > size.x / 2 + 0.3, `card ${i} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)} covers her from ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
  const flies = scene.getObjectByName('Fireflies');
  for (const time of [0, 7, 31, 66]) {
    visualizer.update({ values: values(), time, delta: 1 / 60, reducedMotion: false });
    for (let i = 0; i < flies.count; i++) {
      flies.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      for (const [x, y, z] of poses) assert.ok(Math.hypot(p.x - x, p.y - y, p.z - z) > 1.5, `firefly ${i} at the lens (t ${time})`);
    }
  }
  visualizer.dispose();
});

test('the ground flora glows below Titania, not over her', async () => {
  const { scene, visualizer } = await setup();
  let flora = null;
  scene.traverse((o) => { if (o.material?.name === 'flora_glow') flora = o.material; });
  assert.ok(flora && flora.emissiveIntensity < 2 && flora.emissiveIntensity > 0, `dimmer than the authored 2: ${flora?.emissiveIntensity}`);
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
  await visualizer.ready.catch(() => {}); // dispose ends the wait at once
  release();
  await new Promise((resolve) => setTimeout(resolve, 20)); // the downloads finish later
  assert.equal(scene.children.length, 0);
  assert.ok(made.geometries.length > 0);
  assert.equal(made.disposed.size, made.geometries.length, 'late models are freed, not kept');
  visualizer.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false });
});

test('a stalled model ends in a timeout error, and dispose frees the one that arrived', async () => {
  const scene = new THREE.Scene();
  const { loadModel, made } = stubModels();
  const stalled = (url) => (url.includes('titania') ? new Promise(() => {}) : loadModel(url));
  const timed = createVisualizer({ scene, THREE, features: {}, options: { kernel, loadModel: stalled, modelBase: '/models/', modelMs: 50 } });
  await assert.rejects(timed.ready, /Titania could not load \(timed out/);
  timed.dispose();
  // Disposed while Titania still loads: the forest that arrived is freed at once.
  const { loadModel: load2, made: made2 } = stubModels();
  const waiting = createVisualizer({ scene: new THREE.Scene(), THREE, features: {}, options: { kernel, loadModel: (url) => (url.includes('titania') ? new Promise(() => {}) : load2(url)), modelBase: '/models/' } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(made2.geometries.length > 0);
  const started = Date.now();
  waiting.dispose();
  assert.equal(made2.disposed.size, made2.geometries.length, 'freed without waiting for Titania');
  // The 120 s deadline is cleared: the wait ends now, and no timer keeps the process alive.
  await waiting.ready.catch(() => {});
  assert.ok(Date.now() - started < 1000);
  assert.ok(made.geometries.length > 0);
});

const HIGH = { fireflies: 300, fogCards: 36, shadowSize: 2048 }; // rust/src/quality.rs

test("setQuality applies Rust's authored counts without new resources", async () => {
  const { scene, visualizer } = await setup();
  const count = () => ({ flies: fireflies(scene).count, cards: scene.getObjectByName('FogCards').count });
  const before = new Set();
  scene.traverse((o) => { if (o.geometry) before.add(o.geometry); });
  visualizer.setQuality(HIGH);
  visualizer.update({ values: values(), time: 2, delta: 1 / 60, reducedMotion: false });
  assert.deepEqual(count(), { flies: 300, cards: 36 });
  assert.equal(scene.getObjectByName('GroundMist').visible, true, 'the mist is part of every screen');
  const after = new Set();
  scene.traverse((o) => { if (o.geometry) after.add(o.geometry); });
  assert.deepEqual([...after].filter((g) => !before.has(g)), [], 'no new geometry');
  visualizer.dispose();
});

test('every screen loads the forest and the full Titania (no model-free or 1k scene)', async () => {
  const urls = [];
  const { loadModel } = stubModels();
  const { visualizer } = await setup({ loadModel: (url) => { urls.push(url); return loadModel(url); } });
  assert.deepEqual(urls.sort(), ['/models/forest.glb', '/models/titania-2k.glb']);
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
