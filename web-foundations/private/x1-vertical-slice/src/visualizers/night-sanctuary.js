// Night Sanctuary: Titania floats above a rock in a night forest. Every moving value comes
// from Rust: the host passes the Signal's values, and the firefly swarm runs in the kernel
// (options.kernel). This module only applies them to Three.js objects. No audio or DOM here.
import { createAura } from './night/aura.js';
import { patchCloth, clothUniforms } from './night/cloth.js';
import { createFireflies } from './night/fireflies.js';
import { createFoliage } from './night/foliage.js';
import { createFogCards, createMoonbeam } from './night/atmosphere.js';
import { layoutForest } from './night/forest.js';
import { createLightning, LIGHTNING_FROM, STRIKE } from './night/lightning.js';
import { createMist } from './night/mist.js';

const SEED = 427;
const HOVER = 0.5; // metres between the rock and her lowest point
const BELOW_PELVIS = 0.8; // the posed mesh reaches this far under its origin (export_titania.py)
const MOON_FROM = [-6, 14, -8];
const SKY = '#05080f';
const SKY_FLASH = '#1b2d66'; // the sky tint at full lightning
// Hemisphere intensity calm / added at full lightning: a small lift, the bolt's own light does
// the rest from its side (lightning.js).
const SKY_LIGHT = 0.35, SKY_LIGHT_FLASH = 0.6;
// The glowing ground flora is authored at emissive strength 2; at that level its bloom out-
// shines Titania in the calm frames (Task 12c captures). Designed.
const FLORA_GLOW = 1.0;

// How long each model may take to arrive (10 MB together; a slow link needs a while).
export const MODEL_MS = 120000;

export function createVisualizer({ scene, THREE, features, options = {} }) {
  const { kernel, loadModel = () => Promise.reject(Error('No model loader')), modelBase = '/models/', modelMs = MODEL_MS } = options;
  if (!kernel) throw Error('createVisualizer needs options.kernel (the Wasm exports) for the firefly swarm');
  const root = new THREE.Group();
  root.name = 'Night Sanctuary';
  scene.add(root);
  const previous = { fog: scene.fog, background: scene.background };
  scene.fog = new THREE.FogExp2('#0b1622', 0.035);
  scene.background = new THREE.Color(SKY);
  const sky = [new THREE.Color(SKY), new THREE.Color(SKY_FLASH)];

  // ---------- lights
  const skyLight = new THREE.HemisphereLight('#3a4a78', '#0b0f0a', SKY_LIGHT);
  root.add(skyLight);
  const moon = new THREE.DirectionalLight('#9fb8ff', 0.8);
  moon.position.set(...MOON_FROM);
  // Moonlight is the only shadow caster: Titania onto the rock and ground (the clearing).
  moon.castShadow = true;
  Object.assign(moon.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 40 });
  moon.shadow.bias = -0.0005;
  root.add(moon, moon.target);
  // The moon is behind her as the camera sees her: a narrow cool fill from the camera side
  // lights Titania and the rock only (Designed; without it she reads as a silhouette).
  const fill = new THREE.SpotLight('#b8c8ff', 120, 14, 0.26, 0.6, 2);
  fill.name = 'TitaniaFill';
  fill.position.set(-2.2, 3.4, 6.2);
  fill.target.position.set(0, 2.1, 0);
  root.add(fill, fill.target);
  let rockTop = 0.55;
  const glow = new THREE.PointLight('#ffc27a', 0, 8, 1.5);
  glow.name = 'StrikeGlow';
  glow.position.set(0, rockTop + 0.3, 0.3);
  root.add(glow);

  // ---------- procedural layers: these render even if the models never arrive
  const fireflies = createFireflies(THREE, { kernel, seed: SEED });
  const lightning = createLightning(THREE);
  const lights = [{ position: glow.position, color: glow.color, intensity: () => glow.intensity * 0.12 }, ...fireflies.lights, lightning.fogLight];
  const fog = createFogCards(THREE, { lights, seed: SEED });
  const aura = createAura(THREE); // hidden until Titania arrives
  const mist = createMist(THREE, { from: [LIGHTNING_FROM[0], LIGHTNING_FROM[2]], strike: STRIKE, ripples: aura.ripples });
  const beam = createMoonbeam(THREE, { target: new THREE.Vector3(0, 1.6, 0), from: new THREE.Vector3(...MOON_FROM) });
  const foliage = createFoliage(THREE, { ripples: aura.ripples }); // patches the forest on arrival
  root.add(fireflies.mesh, fog.mesh, mist.mesh, beam.mesh, ...lightning.objects, ...aura.objects);

  // ---------- models
  const cloth = clothUniforms();
  let titania = null, titaniaMaterials = [], pose = null;
  let disposed = false;
  const baseY = () => rockTop + HOVER + BELOW_PELVIS;
  const files = { forest: `${modelBase}forest.glb`, titania: `${modelBase}titania-2k.glb` };
  // Models that arrived but are not in the scene yet: dispose frees them at once, without
  // waiting for the other model.
  const arrived = new Set();
  // Deadlines still running: dispose clears them and ends the wait at once.
  const deadlines = new Set();
  // A stalled download must not hold Play forever: each model has modelMs to arrive. One that
  // comes later (timed out, or the scene was disposed) is freed instead of kept.
  const bounded = (url) => new Promise((resolve, reject) => {
    let over = false;
    const deadline = { timer: 0, end: (error) => { over = true; deadlines.delete(deadline); clearTimeout(deadline.timer); reject(error); } };
    deadline.timer = setTimeout(() => deadline.end(Error(`timed out after ${Math.round(modelMs / 1000)} s`)), modelMs);
    deadlines.add(deadline);
    loadModel(url).then((gltf) => {
      deadlines.delete(deadline);
      clearTimeout(deadline.timer);
      if (over || disposed) {
        if (gltf?.scene) release(gltf.scene);
        if (!over) reject(Error('the scene was closed'));
        return;
      }
      if (gltf?.scene) arrived.add(gltf.scene);
      resolve(gltf);
    }, (error) => { deadlines.delete(deadline); clearTimeout(deadline.timer); reject(error); });
  });
  const ready = Promise.allSettled([bounded(files.forest), bounded(files.titania)]).then(([forest, figure]) => {
    if (disposed) return; // dispose freed what had arrived
    arrived.clear(); // added below: the root owns them now
    if (forest.value?.scene) {
      ({ rockTop } = layoutForest(THREE, forest.value.scene));
      // Instanced trees (most of the triangles) skip shadows: they cost the Intel GPU its 30 fps.
      forest.value.scene.traverse((o) => {
        if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true;
        if (o.material?.name === 'flora_glow') o.material.emissiveIntensity = FLORA_GLOW;
      });
      foliage.apply(forest.value.scene);
      glow.position.y = rockTop + 0.3;
      root.add(forest.value.scene);
    }
    if (figure.value?.scene) {
      titania = figure.value.scene.getObjectByName('Titania') ?? figure.value.scene;
      titania.position.y = baseY();
      pose = titania.rotation.clone(); // tilt and sway are added to the exported pose
      // Her shadow moves with the cloth: one depth material with the same patch (the moon is a
      // directional light, so no distance material is needed).
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      patchCloth(depth, cloth);
      titania.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.customDepthMaterial = depth;
        titaniaMaterials.push(...[o.material].flat());
      });
      titaniaMaterials = [...new Set(titaniaMaterials)];
      titaniaMaterials.forEach((m) => patchCloth(m, cloth));
      root.add(titania === figure.value.scene ? titania : figure.value.scene);
      // Her bounds once, at rest: the aura follows her position (the GLB root is at the origin,
      // so her parent's frame is the root's).
      root.updateMatrixWorld(true);
      aura.setAnchor(new THREE.Box3().setFromObject(titania), titania.position);
    }
    const failed = [[forest, 'The forest'], [figure, 'Titania']].filter(([r]) => r.status === 'rejected');
    if (failed.length) {
      throw Error(failed.map(([r, name]) => `${name} could not load (${r.reason?.message ?? 'unknown error'}).`).join(' '));
    }
  });
  ready.catch(() => {}); // the host reads the rejection; never leave it unhandled

  // Rust's authored numbers (rust/src/quality.rs): counts and the shadow map size.
  function setQuality({ fireflies: flies, fogCards, shadowSize }) {
    fireflies.setCount(flies);
    fog.setCount(fogCards);
    if (moon.shadow.mapSize.x !== shadowSize) {
      moon.shadow.mapSize.set(shadowSize, shadowSize);
      moon.shadow.map?.dispose(); // the renderer re-creates it at the new size
      moon.shadow.map = null;
    }
  }

  return {
    ready,
    lights,
    // fogScale: Rust's loading reveal (rust/src/quality.rs), 1 once the scene is revealed.
    update({ values, time, reducedMotion, fogScale = 1 }) {
      if (disposed) return;
      const t = Number.isFinite(time) ? time : 0;
      if (titania) {
        titania.position.y = baseY() + values.hover;
        titania.rotation.set(pose.x + values.tilt, pose.y, pose.z + values.sway);
        for (const m of titaniaMaterials) if ('emissiveIntensity' in m) m.emissiveIntensity = values.emissive;
      }
      cloth.uPhase.value = values.clothPhase;
      cloth.uCloth.value = values.cloth;
      cloth.uReduced.value = reducedMotion ? 1 : 0;
      const warm = fogScale > 1; // the loading reveal: link the effects' programs before playback
      if (titania) aura.update({ values, position: titania.position, reducedMotion, warm });
      foliage.update({ values, reducedMotion });
      glow.intensity = values.strikeLight; // Rust already swapped the flash for a swell if reduced
      scene.fog.density = values.fogDensity * fogScale;
      scene.background.lerpColors(sky[0], sky[1], values.lightning);
      lightning.update(values.lightning, reducedMotion, warm);
      skyLight.intensity = SKY_LIGHT + SKY_LIGHT_FLASH * values.lightning;
      mist.update({ values });
      beam.update({ values });
      fireflies.update({ time: t, fireflies: values.fireflies, tension: values.atmosphere, reducedMotion });
      fog.update({ time: t, values, reducedMotion });
    },
    resize({ width, height, pixelRatio }) {
      root.userData.viewport = { width, height, pixelRatio }; // layout belongs to the host camera
    },
    setQuality,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const model of arrived) release(model);
      arrived.clear();
      for (const deadline of [...deadlines]) deadline.end(Error('the scene was closed'));
      scene.remove(root);
      fireflies.dispose();
      release(root);
      moon.dispose(); // its shadow map
      scene.fog = previous.fog;
      scene.background = previous.background;
    },
  };
}

/** Dispose every geometry, material and texture under `root` exactly once. */
function release(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  root.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    for (const m of [o.material, o.customDepthMaterial].flat()) if (m) materials.add(m);
    if (o.isInstancedMesh) o.dispose();
  });
  for (const m of materials) {
    for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
    for (const u of Object.values(m.uniforms ?? {})) if (u.value?.isTexture) textures.add(u.value);
  }
  for (const set of [geometries, materials, textures]) for (const r of set) r.dispose();
  root.clear();
}
