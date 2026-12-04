// Night Sanctuary: Titania floats above a rock in a night forest. Every moving value comes
// from Rust: the host passes the Signal's values, and the firefly swarm runs in the kernel
// (options.kernel). This module only applies them to Three.js objects. No audio or DOM here.
import { patchCloth, clothUniforms } from './night/cloth.js';
import { createFireflies } from './night/fireflies.js';
import { createFogCards, createMoonbeam } from './night/atmosphere.js';
import { layoutForest } from './night/forest.js';

const SEED = 427;
const HOVER = 0.5; // metres between the rock and her lowest point
const BELOW_PELVIS = 0.8; // the posed mesh reaches this far under its origin (export_titania.py)
const MOON_FROM = [-6, 14, -8];

export function createVisualizer({ scene, THREE, features, options = {} }) {
  const { kernel, loadModel = () => Promise.reject(Error('No model loader')), modelBase = '/models/' } = options;
  if (!kernel) throw Error('createVisualizer needs options.kernel (the Wasm exports) for the firefly swarm');
  const quality = options.quality === 'low' ? 'low' : 'high';
  const root = new THREE.Group();
  root.name = 'Night Sanctuary';
  scene.add(root);
  const previous = { fog: scene.fog, background: scene.background };
  scene.fog = new THREE.FogExp2('#0a1020', 0.02);
  scene.background = new THREE.Color('#05080f');

  // ---------- lights
  root.add(new THREE.HemisphereLight('#3a4a78', '#0b0f0a', 0.35));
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
  const lights = [{ position: glow.position, color: glow.color, intensity: () => glow.intensity * 0.12 }, ...fireflies.lights];
  const fog = createFogCards(THREE, { lights, seed: SEED });
  const beam = createMoonbeam(THREE, { target: new THREE.Vector3(0, 1.6, 0), from: new THREE.Vector3(...MOON_FROM) });
  root.add(fireflies.mesh, fog.mesh, beam.mesh);

  // ---------- models
  const cloth = clothUniforms();
  let titania = null, titaniaMaterials = [];
  let disposed = false;
  const baseY = () => rockTop + HOVER + BELOW_PELVIS;
  const files = { forest: `${modelBase}forest.glb`, titania: `${modelBase}titania-${quality === 'low' ? '1k' : '2k'}.glb` };
  // models: false is the software-renderer fallback: fog, fireflies and light only.
  const skip = Promise.resolve(null);
  const load = (url) => (options.models === false ? skip : loadModel(url));
  const ready = Promise.allSettled([load(files.forest), load(files.titania)]).then(([forest, figure]) => {
    if (disposed) { // too late: free what arrived instead of adding it
      for (const r of [forest, figure]) if (r.value?.scene) release(r.value.scene);
      return;
    }
    if (forest.value?.scene) {
      ({ rockTop } = layoutForest(THREE, forest.value.scene));
      // Instanced trees (most of the triangles) skip shadows: they cost the Intel GPU its 30 fps.
      forest.value.scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true; });
      glow.position.y = rockTop + 0.3;
      root.add(forest.value.scene);
    }
    if (figure.value?.scene) {
      titania = figure.value.scene.getObjectByName('Titania') ?? figure.value.scene;
      titania.position.y = baseY();
      titania.traverse((o) => { if (o.isMesh) { o.castShadow = true; titaniaMaterials.push(...[o.material].flat()); } });
      titaniaMaterials = [...new Set(titaniaMaterials)];
      titaniaMaterials.forEach((m) => patchCloth(m, cloth));
      root.add(titania === figure.value.scene ? titania : figure.value.scene);
    }
    const failed = [[forest, files.forest], [figure, files.titania]].filter(([r]) => r.status === 'rejected');
    if (failed.length) {
      throw Error(`Could not load ${failed.map(([, f]) => f.split('/').pop()).join(' and ')} (${failed[0][0].reason?.message ?? 'unknown error'}). The forest light and fog still play.`);
    }
  });
  ready.catch(() => {}); // the host reads the rejection; never leave it unhandled

  // Rust's tier values (rust/src/quality.rs): counts and the shadow map size.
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
    update({ values, time, reducedMotion }) {
      if (disposed) return;
      const t = Number.isFinite(time) ? time : 0;
      if (titania) {
        titania.position.y = baseY() + values.hover;
        for (const m of titaniaMaterials) if ('emissiveIntensity' in m) m.emissiveIntensity = values.emissive;
      }
      cloth.uTime.value = t;
      cloth.uCloth.value = values.cloth;
      cloth.uStrike.value = values.strike;
      cloth.uWind.value = values.tension;
      cloth.uReduced.value = reducedMotion ? 1 : 0;
      glow.intensity = values.strikeLight; // Rust already swapped the flash for a swell if reduced
      scene.fog.density = values.fogDensity;
      beam.update({ values });
      fireflies.update({ time: t, fireflies: values.fireflies, tension: values.tension, reducedMotion });
      fog.update({ time: t, values, reducedMotion });
    },
    resize({ width, height, pixelRatio }) {
      root.userData.viewport = { width, height, pixelRatio }; // layout belongs to the host camera
    },
    setQuality,
    dispose() {
      if (disposed) return;
      disposed = true;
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
    for (const m of [o.material].flat()) if (m) materials.add(m);
    if (o.isInstancedMesh) o.dispose();
  });
  for (const m of materials) {
    for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
    for (const u of Object.values(m.uniforms ?? {})) if (u.value?.isTexture) textures.add(u.value);
  }
  for (const set of [geometries, materials, textures]) for (const r of set) r.dispose();
  root.clear();
}
