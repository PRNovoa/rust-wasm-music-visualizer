// Visualizador de The Eternal: una criatura flotando en un cosmos oscuro con estrellas.
// Contrato del host: createVisualizer({ scene, THREE, features, options }) → { update, resize, dispose }.
// Sin audio, sin DOM, sin rAF propio: solo lee los valores que le pasa main.js.
//
// options:
//   modelUrl   URL del GLB (main.js la importa con ?url).
//   loadModel  () => Promise<gltf>. Inyectable para los tests; por defecto GLTFLoader con modelUrl.
//   onStatus   (state, message) con state 'loading' | 'ready' | 'error'.
//   starCount  número de estrellas (respaldo de rendimiento: menos estrellas).

/** Altura de la criatura en unidades de escena tras ajustar el GLB (Designed). */
const TARGET_HEIGHT = 3.6;
/** Centro de la criatura: el punto al que mira la cámara del host. */
const CREATURE_CENTER_Y = 0.1;
/** Velocidad del clip del autor: lento, para que respire en reposo (Designed). */
const CLIP_SPEED = 0.35;
/** Con movimiento reducido el clip casi se detiene (Designed). */
const REDUCED_CLIP_SPEED = 0.05;
/** Brillo en silencio; coincide con el suelo de glow() en Rust. */
const GLOW_REST = 0.2;
/** Giro lento del campo de estrellas, en rad/s de motionTime (Designed). Independiente de la criatura. */
const STAR_DRIFT = 0.01;
/** Universo (decisión 26), todo Designed:
 *  onset de graves → el campo se encoge hasta un 6 % (las estrellas "se acercan" y vuelven);
 *  energía → brillo de 0,55 a 1,4; agudos → titileo de ±45 % por estrella. */
const STAR_PULSE_DEPTH = 0.06;
const STAR_BRIGHT_REST = 0.55;
const STAR_BRIGHT_GAIN = 0.85;
const STAR_TWINKLE_DEPTH = 0.45;
const STAR_TWINKLE_SPEED = 7; // rad/s de motionTime

export function createVisualizer({ scene, THREE, options = {} }) {
  const root = new THREE.Group();
  root.name = 'The Eternal';
  scene.add(root);
  const onStatus = options.onStatus ?? (() => {});
  const loadModel = options.loadModel ?? (() => loadGltf(options.modelUrl));

  const stars = buildStars(THREE, options.starCount ?? 1400);
  root.add(stars);
  // Colores base y fase propia de cada estrella: el titileo se calcula sobre ellos, nunca se acumula.
  const starBase = Float32Array.from(stars.instanceColor.array);
  const starPhase = Float32Array.from({ length: stars.count }, (_, i) => (i * 2.399963) % (Math.PI * 2));
  let starsTwinkling = false;
  for (const light of buildLights(THREE)) root.add(light);

  let disposed = false;
  let mixer = null;
  let clipTime = 0;
  let glowMaterials = [];

  onStatus('loading', 'Waking The Eternal…');
  loadModel().then((gltf) => {
    if (disposed) { disposeTree(gltf.scene); return; }
    const creature = fitCreature(THREE, gltf.scene);
    root.add(creature);
    glowMaterials = collectGlowMaterials(gltf.scene);
    const clip = gltf.animations?.[0];
    if (clip) {
      // El clip del autor es la base: lo reproduce el mixer, pero su tiempo lo marco yo (setTime), no el reloj del mixer.
      mixer = new THREE.AnimationMixer(gltf.scene);
      mixer.clipAction(clip).play();
      mixer.setTime(clipTime);
    }
    onStatus('ready', 'The Eternal is listening.');
  }, (error) => {
    if (!disposed) onStatus('error', `The creature could not load (${error?.message ?? error}). The music still works.`);
  });

  /** Pulso, brillo y titileo del campo de estrellas. Solo lee valores ya acotados por Rust (0..1). */
  function updateUniverse(values, motionTime, reducedMotion) {
    const unit = (v) => (Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 0);
    stars.scale.setScalar(reducedMotion ? 1 : 1 - STAR_PULSE_DEPTH * unit(values.onsetPulse));
    stars.material.color.setScalar(STAR_BRIGHT_REST + STAR_BRIGHT_GAIN * unit(values.starGlow));
    const twinkle = reducedMotion || !Number.isFinite(motionTime) ? 0 : unit(values.twinkle);
    if (twinkle === 0 && !starsTwinkling) return; // nada que escribir: ahorra 1400 colores por frame
    const colors = stars.instanceColor.array;
    for (let i = 0; i < stars.count; i++) {
      const k = 1 + STAR_TWINKLE_DEPTH * twinkle * Math.sin(motionTime * STAR_TWINKLE_SPEED + starPhase[i]);
      for (let c = 0; c < 3; c++) colors[i * 3 + c] = starBase[i * 3 + c] * k;
    }
    stars.instanceColor.needsUpdate = true;
    starsTwinkling = twinkle > 0;
  }

  return {
    update({ values = {}, motionTime = 0, delta = 0, reducedMotion = false }) {
      if (disposed) return;
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      // Tiempo de movimiento autoral: sigue en pausa (la criatura respira), pero no depende de la pista.
      clipTime += dt * (reducedMotion ? REDUCED_CLIP_SPEED : CLIP_SPEED);
      mixer?.setTime(clipTime);
      if (!reducedMotion && Number.isFinite(motionTime)) stars.rotation.y = motionTime * STAR_DRIFT;
      updateUniverse(values, motionTime, reducedMotion);
      const glow = Number.isFinite(values.glow) ? values.glow : GLOW_REST;
      for (const material of glowMaterials) material.emissiveIntensity = glow;
    },
    resize() {},
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer?.stopAllAction();
      mixer = null;
      scene.remove(root);
      disposeTree(root);
    },
  };
}

async function loadGltf(url) {
  if (!url) throw new Error('no model URL');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  return new GLTFLoader().loadAsync(url);
}

/** Envuelve el modelo en un grupo, lo escala a TARGET_HEIGHT y lo centra. No toca los nodos del autor. */
function fitCreature(THREE, model) {
  const creature = new THREE.Group();
  creature.name = 'creature';
  creature.add(model);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = size.y > 0 ? TARGET_HEIGHT / size.y : 1;
  creature.scale.setScalar(scale);
  creature.position.set(-center.x * scale, CREATURE_CENTER_Y - center.y * scale, -center.z * scale);
  model.traverse((o) => { if (o.isMesh) o.frustumCulled = false; }); // las mallas con skin se salen de su caja al animar
  return creature;
}

/** Materiales que pueden brillar: los que tienen color o mapa emisivo (ojos y Sun en el GLB). */
function collectGlowMaterials(model) {
  const found = new Set();
  model.traverse((o) => {
    for (const material of [].concat(o.material ?? [])) {
      if (material.emissive && (material.emissiveMap || material.emissive.getHex() !== 0)) found.add(material);
    }
  });
  return [...found];
}

/** Campo de estrellas instanciado: una geometría y un material para todas; la niebla da profundidad. */
function buildStars(THREE, count) {
  const geometry = new THREE.IcosahedronGeometry(0.035, 0);
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: true });
  const stars = new THREE.InstancedMesh(geometry, material, Math.max(0, Math.floor(count)));
  stars.name = 'stars';
  const random = seeded(0x5eed);
  const tints = ['#ffffff', '#9ff8ee', '#d6b8ff', '#ff9fe2'].map((c) => new THREE.Color(c));
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  for (let i = 0; i < stars.count; i++) {
    // Dirección uniforme en la esfera y radio entre 9 y 26: siempre detrás o alrededor de la criatura.
    const z = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const ring = Math.sqrt(1 - z * z);
    const radius = 9 + random() * 17;
    position.set(Math.cos(angle) * ring * radius, z * radius, Math.sin(angle) * ring * radius);
    scale.setScalar(0.6 + random() * 1.8);
    stars.setMatrixAt(i, matrix.compose(position, quaternion, scale));
    stars.setColorAt(i, tints[Math.floor(random() * tints.length)]);
  }
  return stars;
}

/** Luz fría desde arriba, contraluz cian y relleno magenta: la criatura se recorta sobre el fondo. */
function buildLights(THREE) {
  const sky = new THREE.HemisphereLight('#8a7cff', '#0a0418', 1.1);
  const rim = new THREE.DirectionalLight('#5ef2e0', 1.6);
  rim.position.set(-4, 5, -6);
  const fill = new THREE.PointLight('#ff6ad5', 18, 20, 2);
  fill.position.set(3.5, 1, 4);
  return [sky, rim, fill];
}

/** Libera geometrías, materiales y texturas de un subárbol, cada uno una sola vez. */
function disposeTree(object) {
  const geometries = new Set();
  const materials = new Set();
  object.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    for (const material of [].concat(o.material ?? [])) materials.add(material);
    o.dispose?.(); // luces e InstancedMesh
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
    material.dispose();
  }
}

/** Generador pseudoaleatorio con semilla (mulberry32): las mismas estrellas en cada carga. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
