import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { createVisualizer } from '../src/visualizers/night-sanctuary.js';
import { BEND_BOUND, TALLEST } from '../src/visualizers/night/foliage.js';
import { AURA_ANCHORS } from '../src/visualizers/night/cloth.js';
import { inKeepOut } from '../src/visualizers/night/atmosphere.js';
import { groundHeight } from '../src/visualizers/night/forest.js';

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
  lightning: 0, mistDrift: 3, mistOpacity: 0.2, intensity: 0.4, atmosphere: 0.4,
  auraOpacity: 0.1, windPhase: 1, windStrength: 0.3, clothPhase: 0.5, flutterPhase: 2, flare: 0, reach: 0.5, unfurl: 0,
  ...Object.fromEntries([0, 1, 2, 3].flatMap((i) => [[`pulseRadius${i}`, 0], [`pulseOpacity${i}`, 0]])),
  ...overrides,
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

test('the same inputs replay the same scene; only stepped frames move the swarm; reseed restarts it', async () => {
  const play = async () => {
    const { scene, visualizer } = await setup();
    for (let i = 0; i < 120; i++) visualizer.update({ values: values({ forward: 1 / 60 }), time: i / 60, delta: 1 / 60, reducedMotion: false, stepped: true });
    return { scene, visualizer };
  };
  const [a, b] = [await play(), await play()];
  assert.deepEqual(transforms(a.scene), transforms(b.scene));
  const flies = [...fireflies(a.scene).instanceMatrix.array];
  // Paused: the host keeps calling update with the last values (forward still set): nothing moves.
  for (let i = 0; i < 30; i++) a.visualizer.update({ values: values({ forward: 1 / 60 }), time: 2, delta: 1 / 60, reducedMotion: false, stepped: false });
  assert.deepEqual([...fireflies(a.scene).instanceMatrix.array], flies);
  a.visualizer.update({ values: values({ forward: 1 / 60 }), time: 2, delta: 1 / 60, reducedMotion: false, stepped: true });
  assert.notDeepEqual([...fireflies(a.scene).instanceMatrix.array], flies, 'a stepped frame moves them');
  // A seek keeps the fireflies where they are; Reset (reseed) starts them over.
  const moved = [...fireflies(a.scene).instanceMatrix.array];
  a.visualizer.clearTransients();
  a.visualizer.update({ values: values({ forward: 0 }), time: 2, delta: 1 / 60, reducedMotion: false, stepped: true });
  assert.deepEqual([...fireflies(a.scene).instanceMatrix.array], moved);
  a.visualizer.reseed();
  a.visualizer.update({ values: values({ forward: 0 }), time: 0, delta: 1 / 60, reducedMotion: false, stepped: true });
  const fresh = await setup();
  fresh.visualizer.update({ values: values({ forward: 0 }), time: 0, delta: 1 / 60, reducedMotion: false, stepped: true });
  assert.deepEqual([...fireflies(a.scene).instanceMatrix.array], [...fireflies(fresh.scene).instanceMatrix.array]);
  for (const v of [a, b, fresh]) v.visualizer.dispose();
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
  visualizer.update({ values: values({ cloth: 0.9, strike: 0.7, tension: 0.6, atmosphere: 0.2, clothPhase: 4.5 }), time: 3, delta: 0, reducedMotion: false });
  assert.deepEqual([uniforms.uCloth.value, uniforms.uPhase.value, uniforms.uReduced.value], [0.9, 4.5, 0]);
  assert.equal(uniforms.uTime, undefined, "the wave clock is Rust's clothPhase, not media time");
  // Her body light follows Rust's auraOpacity and flare; the anchors are the measured ones.
  visualizer.update({ values: values({ auraOpacity: 0.3, flare: 0.6 }), time: 3, delta: 0, reducedMotion: false });
  assert.deepEqual([uniforms.uAura.value, uniforms.uFlare.value], [0.3, 0.6]);
  assert.deepEqual(uniforms.uAnchors.value.map((v) => v.toArray()), AURA_ANCHORS);
  // Her shadow uses one depth material with the same cloth patch and uniforms.
  const depth = titania(scene).customDepthMaterial;
  assert.ok(depth?.isMeshDepthMaterial);
  assert.equal(depth.userData.cloth, uniforms);
  assert.equal(depth.customProgramCacheKey(), 'night-sanctuary-cloth');
  const depthShader = { uniforms: {}, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader };
  depth.onBeforeCompile(depthShader);
  assert.ok(depthShader.vertexShader.includes('uPhase') && depthShader.vertexShader.includes('attribute float _cloth'));
  assert.ok(!depthShader.fragmentShader.includes('uAnchors'), 'the shadow carries no light');
  assert.equal(uniforms.uStrike, undefined, 'strikes no longer snap the cloth');
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  clothMaterial.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('attribute float _cloth'));
  assert.match(shader.fragmentShader, /uniform vec4 uAnchors\[3\]/);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= uGold \* mask \* gap \* rim/);
  assert.ok(!/uTeal|TEAL/.test(shader.fragmentShader), 'gold only, no teal');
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
  const streak = scene.getObjectByName('LightningBolt');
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
  assert.ok(mist.uStrike.value.distanceTo(new THREE.Vector2(streak.position.x, streak.position.z)) < 1e-6, 'and glows where it lands');
  // The bolt stands on the ground behind Titania's right, facing the clearing, branches fixed.
  assert.ok(streak.position.z <= -4 && streak.position.x >= 4 && Math.hypot(streak.position.x, streak.position.z) > 5, "clear of Titania");
  // The main path ends at the quad's foot, on the ground at the strike.
  assert.ok(streak.material.uniforms.uSegments.value.some((v) => v.z === 0.5 && v.w === 0), 'the main path lands at the foot');
  assert.ok(Math.abs(streak.position.y - 9 - groundHeight(streak.position.x, streak.position.z)) < 1e-6);
  const shape = streak.material.uniforms.uSegments.value.map((v) => v.toArray().join());
  visualizer.update({ values: values({ lightning: 0.4 }), time: 2, delta: 0.016, reducedMotion: false });
  assert.deepEqual(streak.material.uniforms.uSegments.value.map((v) => v.toArray().join()), shape, 'one authored shape');
  assert.ok(streak.material.uniforms.uWidths.value.filter((w) => w > 0).length >= 20, 'a main path and branches');
  visualizer.update({ values: values({ lightning: 0.8 }), time: 2, delta: 0.016, reducedMotion: true });
  assert.ok(!streak.visible && bolt.intensity > 1, 'reduced motion: the light swells, no sharp bolt');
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

test("the aura draws only the ground ripples: Rust's four rings, nothing while none travels", async () => {
  const { scene, visualizer } = await setup();
  const ripples = scene.getObjectByName('AuraRipples');
  let spheres = 0, auraMeshes = 0;
  scene.traverse((o) => {
    if (o.geometry?.type === 'SphereGeometry') spheres++;
    if (o.isMesh && /^Aura/.test(o.name)) auraMeshes++;
  });
  assert.equal(spheres, 0, 'no shell around Titania');
  assert.equal(auraMeshes, 1, 'the disc is the aura\'s only mesh');
  assert.equal(scene.getObjectByName('TitaniaAura'), undefined);
  const at = (overrides) => visualizer.update({ values: values(overrides), time: 1, delta: 1 / 60, reducedMotion: false });
  at({ auraOpacity: 0.2 });
  assert.ok(!ripples.visible, 'no ring: no draw');
  at({ pulseRadius2: 4, pulseOpacity2: 0.3 });
  assert.ok(ripples.visible);
  assert.deepEqual(ripples.material.uniforms.uRadius.value.toArray(), [0, 0, 4, 0]);
  assert.ok(Math.abs(ripples.material.uniforms.uOpacity.value.z - 0.3) < 1e-6);
  // Paused mid-ring, then reduced motion: the held ring is not drawn.
  visualizer.update({ values: values({ pulseRadius2: 4, pulseOpacity2: 0.3 }), time: 1, delta: 1 / 60, reducedMotion: true });
  assert.ok(!ripples.visible && ripples.material.uniforms.uOpacity.value.z === 0);
  // The ripple disc lies on the ground and keeps the rock clear.
  const p = ripples.geometry.attributes.position;
  let inner = Infinity;
  for (let i = 0; i < p.count; i++) inner = Math.min(inner, Math.hypot(p.getX(i), p.getZ(i)));
  assert.ok(inner >= 1.3, `inner radius ${inner}`);
  // Repeated updates create nothing new.
  const count = () => { let n = 0; scene.traverse((o) => { if (o.geometry) n++; }); return n; };
  const before = count();
  for (let i = 0; i < 50; i++) at({ pulseOpacity0: i % 2 ? 0.2 : 0 });
  assert.equal(count(), before);
  visualizer.dispose();
});

test('the loading reveal draws the unlit ripples and the dark bolt once, so the first hit compiles nothing', async () => {
  const { scene, visualizer } = await setup();
  const [ripples, bolt] = ['AuraRipples', 'LightningBolt'].map((n) => scene.getObjectByName(n));
  const at = (fogScale) => visualizer.update({ values: values(), time: 1, delta: 1 / 60, reducedMotion: false, fogScale });
  at(5);
  assert.ok(ripples.visible && bolt.visible, 'drawn during the reveal');
  assert.equal(ripples.material.uniforms.uOpacity.value.length(), 0, 'fully transparent');
  assert.equal(bolt.material.uniforms.uLevel.value, 0, 'adds black');
  at(1);
  assert.ok(!ripples.visible && !bolt.visible, 'hidden once revealed');
  visualizer.dispose();
});

test('foliage: every part of one tree bends with the same height, so trunk and branches stay joined', async () => {
  const { loadModel } = stubModels();
  const multipart = async (url) => {
    const gltf = await loadModel(url);
    const tree = gltf.scene.getObjectByName('HeroTree_4');
    if (tree) {
      const branches = new THREE.Mesh(new THREE.BoxGeometry(2, 13, 2).translate(0, 6.5, 0), new THREE.MeshStandardMaterial({ name: 'bare_branches' }));
      tree.geometry = new THREE.BoxGeometry(1, 8.26, 1).translate(0, 4.13, 0);
      tree.add(branches);
    }
    return gltf;
  };
  const { scene, visualizer } = await setup({ loadModel: multipart });
  const tree = scene.getObjectByName('HeroTree_4');
  const height = (material) => {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader);
    return shader.uniforms.uHeight.value;
  };
  assert.equal(height(tree.material), 13);
  assert.equal(height(tree.children[0].material), 13);
  visualizer.dispose();
});

test('no Titania: the ripples still work and nothing is drawn at the origin', async () => {
  const scene = new THREE.Scene();
  const { loadModel } = stubModels();
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { kernel, loadModel: (url) => (url.includes('titania') ? Promise.reject(Error('404')) : loadModel(url)), modelBase: '/models/' } });
  await visualizer.ready.catch(() => {});
  visualizer.update({ values: values({ auraOpacity: 0.3, flare: 0.5, pulseOpacity0: 0.3, pulseRadius0: 3 }), time: 1, delta: 1 / 60, reducedMotion: false });
  assert.ok(scene.getObjectByName('AuraRipples').visible);
  assert.equal(scene.getObjectByName('TitaniaAura'), undefined);
  visualizer.dispose();
});

test('foliage: trees and plants bend from their roots, flora glows with the ripples, ground/rock/cards untouched', async () => {
  const { scene, visualizer } = await setup();
  const byName = (n) => { const out = []; scene.traverse((o) => { if (o.name === n || o.name.startsWith(`${n}_`)) out.push(o); }); return out; };
  for (const n of ['Ground', 'Rock', 'FarCard']) for (const o of byName(n)) assert.equal(o.material.userData.foliage, undefined, n);
  const hero = byName('HeroTree_1')[0], trees = byName('TreeProto_A_instances')[0], flora = byName('FloraProto_A_instances')[0];
  for (const o of [hero, trees, flora]) assert.ok(o.material.userData.foliage, o.name);
  assert.equal(flora.material.customProgramCacheKey(), 'night-foliage-glow');
  assert.equal(hero.material.customProgramCacheKey(), 'night-foliage');
  // The patch compiles against three's real standard shader chunks: every hook is found.
  for (const o of [hero, flora]) {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    o.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /transformed \+= transpose\(turn\)/);
    assert.equal(/uRadius/.test(shader.fragmentShader), o === flora, o.name);
    assert.equal(shader.uniforms.uWindPhase, o.material.userData.foliage.uWindPhase, 'shared Rust-driven uniforms');
  }
  // Rust's values reach the shared uniforms; the ripples are the aura's own.
  visualizer.update({ values: values({ windPhase: 2, windStrength: 0.7, emissive: 1.5, pulseRadius1: 3, pulseOpacity1: 0.2 }), time: 1, delta: 1 / 60, reducedMotion: false });
  const u = flora.material.userData.foliage;
  assert.deepEqual([u.uWindPhase.value, u.uWindStrength.value, u.uFlutter.value, u.uSwell.value], [2, 0.7, 2, 0]);
  assert.ok(Math.abs(u.uPhrase.value - 1.4) < 1e-9);
  assert.equal(u.uRadius, scene.getObjectByName('AuraRipples').material.uniforms.uRadius);
  // Reduced motion: no ring travels, Rust's slow swell warms the flora instead.
  visualizer.update({ values: values({ strike: 0.5 }), time: 1, delta: 1 / 60, reducedMotion: true });
  assert.ok(Math.abs(u.uSwell.value - 0.4) < 1e-9);
  // Bounds widened for the largest bend, so culling never pops a swaying crown.
  const plain = new THREE.InstancedMesh(trees.geometry, trees.material, trees.count);
  for (let i = 0; i < trees.count; i++) { const m = new THREE.Matrix4(); trees.getMatrixAt(i, m); plain.setMatrixAt(i, m); }
  plain.computeBoundingSphere();
  assert.ok(trees.boundingSphere.radius >= plain.boundingSphere.radius + BEND_BOUND - 0.01, `${trees.boundingSphere.radius} vs ${plain.boundingSphere.radius}`);
  visualizer.dispose();
});

// BEND_BOUND covers the most rust/src/foliage.rs `bend` moves any plant up to TALLEST m, over
// every phase, the strongest wind and the top of the plant (the shader mirrors `bend`).
test('the culling bound covers the largest bend', () => {
  let most = 0;
  for (let tall = 0.25; tall <= TALLEST; tall += 0.25) {
    for (let wind = 0; wind < 2 * Math.PI; wind += 0.05) {
      for (const flutter of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
        const x = kernel.foliage_bend(0, 1.3, -2.1, tall, 1, wind, 1, flutter);
        const z = kernel.foliage_bend(2, 1.3, -2.1, tall, 1, wind, 1, flutter);
        most = Math.max(most, Math.hypot(x, z));
      }
    }
  }
  // The breath's push and four pulse kicks at their peaks, added on top (foliage.rs).
  let push = 0, kick = 0;
  for (let tall = 0.25; tall <= TALLEST; tall += 0.25) {
    for (let age = 0; age < 3; age += 0.01) {
      push = Math.max(push, Math.abs(kernel.foliage_push(0, 2, 0, tall, 1, 6.5, age, 1)));
      kick = Math.max(kick, Math.abs(kernel.foliage_kick(0, 1.5, 0, tall, 1, age, 1)));
    }
  }
  assert.ok(push > 0.7 && kick > 0.15, `push ${push} m, kick ${kick} m`);
  // And the unfurl of a small plant up to twice as wide as it is tall, fully open.
  let opened = 0;
  for (let tall = 0.25; tall < 1.5; tall += 0.05) {
    const [x, y, z] = [0, 1, 2].map((axis) => kernel.foliage_open(axis, 2 * tall, 0, tall, 1, 1));
    opened = Math.max(opened, Math.hypot(x, y, z));
  }
  assert.ok(opened > 0.3, `unfurl ${opened} m`);
  most += push + 4 * kick + opened;
  assert.ok(most > 0.9 && most <= BEND_BOUND, `largest bend ${most} m, bound ${BEND_BOUND} m`);
});

test('the unfurl and the reach reach the foliage uniforms', async () => {
  const { scene, visualizer } = await setup();
  let foliage;
  scene.traverse((o) => { if (o.material?.userData?.foliage) foliage = o.material.userData.foliage; });
  visualizer.update({ values: values({ unfurl: 0.6, reach: 0 }), time: 1, delta: 1 / 60, reducedMotion: false, stepped: true });
  assert.deepEqual([foliage.uUnfurl.value, foliage.uReachRadius.value], [0.6, 3]);
  visualizer.update({ values: values({ unfurl: 0.6, reach: 1 }), time: 1, delta: 1 / 60, reducedMotion: true, stepped: true });
  assert.deepEqual([foliage.uUnfurl.value, foliage.uReachRadius.value], [0.6, 6.5]);
  visualizer.dispose();
});

test('the breath and pulses reach the shared uniforms; reduced motion holds the push and darkens the ring', async () => {
  const { scene, visualizer } = await setup();
  const breath = { breathRadius: 3.2, breathEnd: 6.5, breathAge: 0.9, breathStrength: 0.7, pulseAge1: 0.3, pulseStrength1: 0.6, warmRadius: 4, warmLevel: 0.5 };
  let foliage;
  scene.traverse((o) => { if (o.material?.userData?.foliage) foliage = o.material.userData.foliage; });
  const disc = scene.getObjectByName('AuraRipples').material.uniforms;
  for (const reducedMotion of [false, true]) {
    visualizer.update({ values: values(breath), time: 1, delta: 1 / 60, reducedMotion, stepped: true });
    assert.deepEqual(foliage.uBreath.value.toArray(), [3.2, 6.5, 0.9, 0.7]);
    assert.equal(foliage.uBreath, disc.uBreath, 'one shared uniform');
    assert.deepEqual([foliage.uPulseAge.value.y, foliage.uPulseStrength.value.y], [0.3, 0.6]);
    assert.equal(foliage.uBreathGlow.value, reducedMotion ? 0 : 0.7);
    assert.ok(reducedMotion ? disc.uBreathGlow.value === 0 : disc.uBreathGlow.value > 0);
    assert.deepEqual(disc.uWarmth.value.toArray(), [4, 0.5]);
    assert.equal(scene.getObjectByName('AuraRipples').visible, true);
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
    for (const m of [o.material, o.customDepthMaterial].flat().filter(Boolean)) resources.add(m);
  });
  assert.ok([...resources].some((r) => r.isMeshDepthMaterial), "Titania's shadow depth material is owned and freed");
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

test('the scene hands Rust one perch per glowing plant and Titania\'s pose, once each', async () => {
  const calls = { commit: [], pose: [] };
  const spy = { ...kernel, // the exports object is frozen: copy it and wrap two calls
    swarm_perch_commit: (p, n) => (calls.commit.push(n), kernel.swarm_perch_commit(p, n)),
    swarm_set_pose: (...a) => (calls.pose.push(a.slice(1)), kernel.swarm_set_pose(...a)) };
  const scene = new THREE.Scene();
  const visualizer = createVisualizer({ scene, THREE, features: {}, options: { kernel: spy, loadModel: stubModels().loadModel, quality: 'high', modelBase: '/models/' } });
  await visualizer.ready;
  assert.deepEqual(calls.commit, [2], 'the stub forest has two flora_glow instances');
  assert.equal(calls.pose.length, 1);
  assert.ok(calls.pose[0].every(Number.isFinite) && calls.pose[0][1] > 1, `Titania floats: ${calls.pose[0]}`);
  visualizer.dispose();
});

test('the firefly and mote meshes are disposed exactly once, their shared material too', async () => {
  const { scene, visualizer } = await setup();
  const counts = new Map();
  const meshes = ['Fireflies', 'Motes'].map((name) => scene.getObjectByName(name));
  for (const item of new Set(meshes.flatMap((m) => [m.geometry, m.material]))) {
    counts.set(item, 0);
    item.addEventListener('dispose', () => counts.set(item, counts.get(item) + 1));
  }
  assert.equal(counts.size, 3, 'two geometries, one material');
  visualizer.dispose();
  visualizer.dispose();
  assert.deepEqual([...counts.values()], [1, 1, 1]);
});

test('the ground disc caps every ring at 0.35 of a ring\'s former brightest', async () => {
  const { DISC_PEAK } = await import('../src/visualizers/night/aura.js');
  assert.ok(Math.abs(DISC_PEAK - 0.35 * 0.35) < 1e-9);
  const { scene, visualizer } = await setup();
  const fragment = scene.getObjectByName('AuraRipples').material.fragmentShader;
  assert.match(fragment, /a = 0\.35 \* min\(a, 0\.35\)/, 'every ring, the breath too, is scaled');
  assert.match(fragment, /min\(a, 0\.1225\)/, 'and the whole disc capped');
  visualizer.dispose();
});

test('reduced motion darkens the flare at once, even from values held by a pause', async () => {
  const { scene, visualizer } = await setup();
  let cloth;
  scene.traverse((o) => { if (o.material?.userData?.cloth) cloth = o.material.userData.cloth; });
  const held = values({ flare: 0.8, breathStrength: 0.8 });
  visualizer.update({ values: held, time: 1, delta: 1 / 60, reducedMotion: false, stepped: true });
  assert.equal(cloth.uFlare.value, 0.8);
  visualizer.update({ values: held, time: 1, delta: 1 / 60, reducedMotion: true, stepped: false });
  assert.equal(cloth.uFlare.value, 0);
  visualizer.dispose();
});
