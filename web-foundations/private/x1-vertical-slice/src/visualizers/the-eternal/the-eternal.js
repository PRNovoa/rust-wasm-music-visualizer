// Visualizador de The Eternal: una criatura flotando en un cosmos oscuro con estrellas.
// Contrato del host: createVisualizer({ scene, THREE, features, options }) → { update, resize, dispose }.
// Sin audio, sin DOM, sin rAF propio: solo lee los valores que le pasa main.js.
import { extractPlanets } from './planets.js';
//
// options:
//   modelUrl   URL del GLB (main.js la importa con ?url).
//   loadModel  () => Promise<gltf>. Inyectable para los tests; por defecto GLTFLoader con modelUrl.
//   onStatus   (state, message) con state 'loading' | 'ready' | 'error'.
//   starCount  número de estrellas (respaldo de rendimiento: menos estrellas).
//   tentacleWave  (phase, distance, amplitude) → rad. La de MI kernel Rust (kernel.tentacle_wave).
//
// values.channels (de presets.js): wave, pulse, clap, stretch (0..1) y phase (rad) → huesos del GLB (ver applyChannels).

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
/** Canales de los presets → huesos (decisiones 30-33), todo Designed:
 *  wave: aleteo de vuelo con tentacle_wave (±0,6 rad por hueso, el tope de Rust) en las 10 cadenas; la fase
 *        la da presets.js (1 aleteo cada 2 golpes) y cada cadena va 0,7 rad desfasada;
 *  pulse: Sun hasta ×2, escala +6 % y brillo de ojos ×2,5;
 *  clap: palmada de los brazos de arriba, 1 rad hacia dentro (izquierdo +Z, derecho −Z, medido en el GLB);
 *  stretch: los de arriba se abren 0,6 rad (lo contrario de la palmada) y los de abajo se levantan 0,6 rad (+X). */
const WAVE_CHAIN_PHASE = 0.7;
const PULSE_SUN = 1;
const PULSE_SCALE = 0.06;
const PULSE_GLOW = 1.5;
const CLAP_ANGLE = 1;
/** Impactos y furia (A2, paso 5), todo Designed. Retroceso con recoil = 1: cabeza 0,5 rad hacia atrás,
 * cuerpo 0,3 rad, brazos 0,6 rad hacia fuera, tentáculo 0,5 rad en la punta. Con movimiento reducido, 15 %.
 * Furia (0..1): ojos y Sun hacia rojo, brillo ×2,5, movimientos ×1,6 y pulso del universo ×2 (no en reducido). */
const RECOIL_ANGLE = { head: 0.5, body: 0.3, arm: 0.6, tentacle: 0.5 };
const REDUCED_RECOIL = 0.15;
const FURY_COLOR = '#ff2a3a';
const FURY_GLOW = 1.5;
const FURY_EXAGGERATION = 0.6;
/** Materiales UNLIT (los del GLB real: KHR_materials_unlit → MeshBasicMaterial, sin emisivo ni luces): el brillo
 * se hace con su color, que multiplica la textura. En reposo, color original (×1); con brillo, hasta ×2,2.
 * La furia mezcla el 75 % hacia rojo. */
const UNLIT_GLOW_GAIN = 0.3;
const UNLIT_GLOW_MAX = 2.2;
const UNLIT_FURY_TINT = 0.75;
/** Más roja con cada disparo (decisión 57): rojo = 0,9 × (vida perdida) + 0,6 × golpe de rojo (hitFlash);
 * en furia, rojo completo. Con la vida llena y sin golpe, el color original exacto. (Con 0,6 y 0,4, a media
 * vida apenas se notaba en las capturas.) */
const DAMAGE_TINT = 0.9;
const HIT_TINT = 0.6;
const STRETCH_ANGLE = 0.6;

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
  const starTotal = stars.count; // A3: la calidad dibuja solo una parte (InstancedMesh.count), sin geometría nueva
  const starPhase = Float32Array.from({ length: stars.count }, (_, i) => (i * 2.399963) % (Math.PI * 2));
  let starsTwinkling = false;
  for (const light of buildLights(THREE)) root.add(light);

  let disposed = false;
  let mixer = null;
  let clipTime = 0;
  let glowMaterials = [];
  let glowBase = new Map();
  const furyRed = new THREE.Color(FURY_COLOR);
  const furyTint = new THREE.Color();
  let rig = null;
  let planets = [];
  let creature = null;
  const tentacleWave = options.tentacleWave ?? (() => 0);
  const aimHead = new THREE.Vector3();

  onStatus('loading', 'Waking The Eternal…');
  loadModel().then((gltf) => {
    if (disposed) { disposeTree(gltf.scene); return; }
    creature = fitCreature(THREE, gltf.scene);
    root.add(creature);
    glowMaterials = collectGlowMaterials(gltf.scene);
    glowBase = new Map(glowMaterials.map((m) => [m, (m.isMeshBasicMaterial ? m.color : m.emissive).clone()]));
    rig = buildRig(THREE, gltf.scene);
    // A3: los 7 planetas de la cabeza pasan a ser mallas propias (mismo sitio) para poder lanzarlos.
    planets = extractPlanets(THREE, gltf.scene);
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
  // values.universeStill (botón "Universe", decisión 29): estrellas fijas, sin pulso, brillo ni titileo.
  function updateUniverse(values, motionTime, reducedMotion, fury = 0) {
    const unit = (v) => (Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 0);
    const still = Boolean(values.universeStill);
    // En furia el universo late el doble de fuerte (decisión 36).
    stars.scale.setScalar(reducedMotion || still ? 1 : 1 - STAR_PULSE_DEPTH * (1 + fury) * unit(values.onsetPulse));
    stars.material.color.setScalar(STAR_BRIGHT_REST + (still ? 0 : STAR_BRIGHT_GAIN * unit(values.starGlow)));
    const twinkle = reducedMotion || still || !Number.isFinite(motionTime) ? 0 : unit(values.twinkle);
    if (twinkle === 0 && !starsTwinkling) return; // nada que escribir: ahorra 1400 colores por frame
    const colors = stars.instanceColor.array;
    for (let i = 0; i < stars.count; i++) {
      const k = 1 + STAR_TWINKLE_DEPTH * twinkle * Math.sin(motionTime * STAR_TWINKLE_SPEED + starPhase[i]);
      for (let c = 0; c < 3; c++) colors[i * 3 + c] = starBase[i * 3 + c] * k;
    }
    stars.instanceColor.needsUpdate = true;
    starsTwinkling = twinkle > 0;
  }

  /** Canales de los presets → huesos. Se aplica DESPUÉS del clip, sobre la pose que acaba de poner el mixer. */
  function applyChannels(channels, exaggerate = 1, growth = 0) {
    const unit = (v) => (Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 0);
    // `exaggerate` > 1 en furia: los mismos movimientos, más grandes.
    const c = Object.fromEntries(['wave', 'pulse', 'clap', 'stretch'].map((k) => [k, unit(channels[k]) * exaggerate]));
    const flapPhase = Number.isFinite(channels.phase) ? channels.phase : 0;
    // Pulso y crecimiento por la vida perdida (×1 → ×2, decisión 58), escalando alrededor de su centro.
    placeCreature(creature, creature.userData.baseScale * (1 + PULSE_SCALE * c.pulse) * (1 + growth));
    if (rig.sun) rig.sun.scale.multiplyScalar(1 + PULSE_SUN * c.pulse);
    // Brazos: palmada (hacia dentro) y estiramiento (hacia fuera) se suman sobre el mismo eje Z de arriba.
    const { upperL, upperR, lowerL, lowerR } = rig.arms;
    const upper = CLAP_ANGLE * c.clap - STRETCH_ANGLE * c.stretch;
    if (upperL) rig.rotateArm(upperL, 'z', upper);
    if (upperR) rig.rotateArm(upperR, 'z', -upper);
    for (const lower of [lowerL, lowerR]) if (lower) rig.rotateArm(lower, 'x', STRETCH_ANGLE * c.stretch);
    if (c.wave > 0) {
      rig.chains.forEach((chain, k) => {
        const phase = flapPhase + k * WAVE_CHAIN_PHASE;
        // Distancia al cuerpo: (i + 1) / n, así el primer hueso ya se mueve un poco y la punta llega a 1.
        chain.forEach((bone, i) => rig.rotate(bone, 'z', tentacleWave(phase, (i + 1) / chain.length, c.wave)));
      });
    }
    return c.pulse;
  }

  /** Retroceso de cada parte golpeada (recoil −1..1 de combat.js, ya con rebote). Encima del clip y los canales. */
  function applyRecoil(recoil, scale) {
    const r = (part) => (Number.isFinite(recoil[part]) ? Math.min(1, Math.max(-1, recoil[part])) * scale : 0);
    if (rig.head) rig.rotate(rig.head, 'x', -RECOIL_ANGLE.head * r('head'));
    if (rig.body) rig.rotate(rig.body, 'x', -RECOIL_ANGLE.body * r('body'));
    // Brazos hacia fuera: lo contrario de la palmada (izquierdo −Z, derecho +Z) y los de abajo hacia abajo (−X).
    const { upperL, upperR, lowerL, lowerR } = rig.arms;
    if (upperL) rig.rotateArm(upperL, 'z', -RECOIL_ANGLE.arm * r('upperL'));
    if (upperR) rig.rotateArm(upperR, 'z', RECOIL_ANGLE.arm * r('upperR'));
    if (lowerL) rig.rotateArm(lowerL, 'x', -RECOIL_ANGLE.arm * r('lowerL'));
    if (lowerR) rig.rotateArm(lowerR, 'x', -RECOIL_ANGLE.arm * r('lowerR'));
    const chain = rig.chains[0] ?? [];
    chain.forEach((bone, i) => rig.rotate(bone, 'z', RECOIL_ANGLE.tentacle * r('tentacle') * ((i + 1) / chain.length)));
  }

  return {
    update({ values = {}, motionTime = 0, delta = 0, reducedMotion = false }) {
      if (disposed) return;
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      // Tiempo de movimiento autoral: sigue en pausa (la criatura respira), pero no depende de la pista.
      clipTime += dt * (reducedMotion ? REDUCED_CLIP_SPEED : CLIP_SPEED);
      // Orden fijo cada frame: reposo → clip del autor → canales. Así nada se acumula y la pose es repetible.
      rig?.restore();
      mixer?.setTime(clipTime);
      const combat = values.combat ?? {};
      const unitOr = (v, fallback) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);
      const fury = unitOr(combat.fury, 0);
      const redness = Math.max(fury, Math.min(1, DAMAGE_TINT * (1 - unitOr(combat.health, 1)) + HIT_TINT * unitOr(combat.hitFlash, 0)));
      const growth = unitOr(combat.growth, 0);
      const pulse = rig ? applyChannels(values.channels ?? {}, reducedMotion ? 1 : 1 + FURY_EXAGGERATION * fury, growth) : 0;
      if (rig) applyRecoil(combat.recoil ?? {}, reducedMotion ? REDUCED_RECOIL : 1);
      // El giro se congela donde esté (sin saltos) con movimiento reducido o con el universo quieto.
      if (!reducedMotion && !values.universeStill && Number.isFinite(motionTime)) stars.rotation.y = motionTime * STAR_DRIFT;
      updateUniverse(values, motionTime, reducedMotion, fury);
      const glow = Number.isFinite(values.glow) ? values.glow : GLOW_REST;
      const total = glow * (1 + PULSE_GLOW * pulse) * (1 + FURY_GLOW * fury);
      for (const material of glowMaterials) {
        if (material.isMeshBasicMaterial) {
          // Unlit (el modelo real): el color multiplica la textura. En reposo exactamente el original.
          const k = Math.min(UNLIT_GLOW_MAX, Math.max(1, 1 + UNLIT_GLOW_GAIN * (total - GLOW_REST)));
          material.color.copy(glowBase.get(material)).multiplyScalar(k);
          if (redness > 0) material.color.lerp(furyTint.copy(furyRed).multiplyScalar(k), UNLIT_FURY_TINT * redness);
        } else {
          material.emissiveIntensity = total;
          // Daño y furia: del color original hacia rojo; sin daño ni furia vuelve exactamente al original.
          material.emissive.copy(glowBase.get(material));
          if (redness > 0) material.emissive.lerp(furyRed, redness);
        }
      }
    },
    /**
     * Punto de mira de la nave (A2): el torso real, a medio camino entre el hueso del cuerpo y el de la cabeza,
     * en coordenadas del mundo y con la pose de este frame. La criatura está curvada: el centro de su caja cae
     * fuera del cuerpo visto desde la espalda. null si el modelo no ha cargado.
     */
    aimPoint(out) {
      if (!rig?.body || !rig.head) return null;
      rig.body.updateWorldMatrix(true, false);
      rig.head.updateWorldMatrix(true, false);
      out.setFromMatrixPosition(rig.body.matrixWorld);
      aimHead.setFromMatrixPosition(rig.head.matrixWorld);
      return out.add(aimHead).multiplyScalar(0.5);
    },
    /**
     * Posición en el mundo de una parte que se puede golpear (A2, decisión 38): head, body, upperL/upperR
     * (manos de los brazos de arriba), lowerL/lowerR (manos de los de abajo) o tentacle (punta de una cadena).
     * Si el hueso no existe, el punto de mira (torso). null si el modelo no ha cargado.
     */
    partPosition(part, out) {
      const bone = rig?.parts?.[part];
      if (!bone) return this.aimPoint(out);
      bone.updateWorldMatrix(true, false);
      return out.setFromMatrixPosition(bone.matrixWorld);
    },
    /** Planetas de la cabeza (A3): [{ mesh, bone, home, radius }]; vacío hasta que carga el modelo. */
    get planets() { return planets; },
    /** Calidad (A3, decisión 64): fracción 0..1 de estrellas que se dibujan (NaN = todas). */
    setQuality({ stars: share }) {
      stars.count = Math.floor(starTotal * (Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 1));
    },
    /** Diagnóstico (?test=1): mayor desvío entre cada planeta separado y donde lo pondría el skin. */
    planetDrift() { return planets.reduce((worst, p) => Math.max(worst, p.drift()), 0); },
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

/**
 * Busca los huesos del GLB que mueven los presets y guarda su pose de reposo.
 * GLTFLoader quita los puntos de los nombres ("Tentacle.049_0522" → "Tentacle049_0522"); se aceptan ambos.
 * Cuerpo = Tentacle.049 (no lo anima el clip); de él cuelgan la cabeza y las 10 cadenas de tentáculos.
 */
function buildRig(THREE, model) {
  const bones = [];
  model.traverse((o) => { if (o.isBone) bones.push(o); });
  const find = (re) => bones.find((b) => re.test(b.name)) ?? null;
  const isLink = (b) => b.isBone && /^(Tentacle|Bone)/.test(b.name) && !/_end/.test(b.name);
  const body = find(/^Tentacle\.?049_/);
  const head = find(/^Head_1_/);
  const sun = find(/^Sun_/);
  const chains = [];
  for (const start of (body?.children ?? []).filter(isLink)) {
    const chain = [];
    for (let link = start; link; link = link.children.find(isLink)) chain.push(link);
    chains.push(chain);
  }
  // Brazos del rig Rigify: los DEF deforman la malla. Arriba = DEF-upper_arm.L/.R; abajo = .L.002/.R.002.
  // Los PULGARES cuelgan de la cadena ORG (ORG-upper_arm > ORG-forearm > ORG-hand), no de la DEF: cada
  // brazo DEF lleva su ORG gemelo (mismo padre y misma articulación, otros ejes) para girarlos juntos.
  const arm = (def, org) => (find(def) ? { def: find(def), org: find(org) } : null);
  const arms = {
    upperL: arm(/^DEF-upper_arm\.?L_\d/, /^ORG-upper_arm\.?L_\d/),
    upperR: arm(/^DEF-upper_arm\.?R_\d/, /^ORG-upper_arm\.?R_\d/),
    lowerL: arm(/^DEF-upper_arm\.?L\.?002_/, /^ORG-upper_arm\.?L\.?001_/),
    lowerR: arm(/^DEF-upper_arm\.?R\.?002_/, /^ORG-upper_arm\.?R\.?001_/),
  };
  const armBones = Object.values(arms).filter(Boolean).flatMap((a) => [a.def, a.org]);
  // Cuerpo y cabeza también: el retroceso los gira y el cuerpo no lo anima el clip (se acumularía).
  const touched = [body, head, sun, ...chains.flat(), ...armBones].filter(Boolean);
  // Partes que pueden recibir un disparo (firing.js elige cuál). "body" usa el punto de mira (torso).
  const parts = {
    head,
    upperL: find(/^DEF-hand\.?L_\d/), upperR: find(/^DEF-hand\.?R_\d/),
    lowerL: find(/^DEF-hand\.?L\.?001_/), lowerR: find(/^DEF-hand\.?R\.?001_/),
    tentacle: chains[0]?.at(-1) ?? null,
  };
  const rest = new Map(touched.map((b) => [b, { quaternion: b.quaternion.clone(), scale: b.scale.clone() }]));
  const axes = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  const turn = new THREE.Quaternion();
  const inParent = new THREE.Quaternion();
  const inverse = new THREE.Quaternion(); // reutilizado: sin asignaciones de memoria por frame
  return {
    body, head, sun, chains, arms, parts,
    /** Vuelve a la pose de reposo; el clip pisará luego los huesos que anima. */
    restore() {
      for (const [bone, pose] of rest) { bone.quaternion.copy(pose.quaternion); bone.scale.copy(pose.scale); }
    },
    /** Gira un hueso sobre su eje local, encima de su pose actual. */
    rotate(bone, axis, angle) {
      if (angle !== 0 && Number.isFinite(angle)) bone.quaternion.multiply(turn.setFromAxisAngle(axes[axis], angle));
    },
    /**
     * Gira un brazo DEF sobre su eje local y aplica EL MISMO giro, visto desde el padre común, a su ORG
     * gemelo: P = q_def · giro · q_def⁻¹ ; q_org ← P · q_org. Como comparten articulación, ambas cadenas
     * rotan como una sola pieza y el pulgar no se queda atrás.
     */
    rotateArm({ def, org }, axis, angle) {
      if (angle === 0 || !Number.isFinite(angle)) return;
      turn.setFromAxisAngle(axes[axis], angle);
      inParent.copy(def.quaternion).multiply(turn).multiply(inverse.copy(def.quaternion).invert());
      def.quaternion.multiply(turn);
      if (org) org.quaternion.premultiply(inParent);
    },
  };
}

/** Carga un GLB con GLTFLoader (import dinámico: los tests en Node no lo necesitan). También lo usa ship.js. */
export async function loadGltf(url) {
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
  creature.userData.baseScale = scale;
  creature.userData.center = center.clone();
  placeCreature(creature, scale);
  model.traverse((o) => { if (o.isMesh) o.frustumCulled = false; }); // las mallas con skin se salen de su caja al animar
  return creature;
}

/**
 * Escala la criatura alrededor del centro de su modelo (no del origen del grupo): así crecer o latir no la
 * desplaza. El centro del modelo queda siempre en (0, CREATURE_CENTER_Y, 0).
 */
function placeCreature(creature, scale) {
  const { center } = creature.userData;
  creature.scale.setScalar(scale);
  creature.position.set(-center.x * scale, CREATURE_CENTER_Y - center.y * scale, -center.z * scale);
}

/**
 * Materiales que pueden brillar. Con emisivo (color o mapa), por su emisivo. Unlit (MeshBasicMaterial, que es
 * lo que sale de KHR_materials_unlit, como en el GLB real), por su color: antes solo se buscaban emisivos y con
 * el modelo real la lista quedaba VACÍA (el brillo no se veía; los tests usaban un material falso con emisivo).
 */
function collectGlowMaterials(model) {
  const found = new Set();
  model.traverse((o) => {
    for (const material of [].concat(o.material ?? [])) {
      if (material.isMeshBasicMaterial || (material.emissive && (material.emissiveMap || material.emissive.getHex() !== 0))) found.add(material);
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

/** Libera geometrías, materiales y texturas de un subárbol, cada uno una sola vez. También lo usa ship.js. */
export function disposeTree(object) {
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
