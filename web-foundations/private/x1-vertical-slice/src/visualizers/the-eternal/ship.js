// Modo nave (A2, decisiones 18-21, 37 y 44-47): la nave es un grupo en la escena con la cabina 3D
// "Spacefighter Cockpit (Wasp Interdictor)"; la CÁMARA ES LA CABEZA del piloto dentro de ella. El vuelo
// (flight.js) coloca la nave apuntando a la criatura y el ratón solo gira la cabeza. Sin audio, sin DOM,
// sin rAF propio.
//
// createShip({ THREE, scene, camera, options }) →
//   { rig, cockpit, eye, active, setActive(on), update({ pose, head, stick }), setReticle({ visible, color }), dispose() }
// options:
//   modelUrl   URL del GLB de la cabina (main.js la importa con ?url).
//   loadModel  () => Promise<gltf>. Inyectable para los tests; por defecto GLTFLoader con modelUrl.
//   onStatus   (state, message) con state 'loading' | 'ready' | 'error'.
import { disposeTree, loadGltf } from './the-eternal.js';

/**
 * Ojo del piloto en coordenadas de la cabina (metros). Medido en el GLB por la línea central y comprobado con
 * capturas: el asiento (con la anilla de eyección) está en z≈−1,3…−1,6 y mira hacia +Z; delante quedan el
 * cojín (y≈2,07 en z≈−1,0), la palanca (z≈−0,79), las pantallas (−0,61), los pedales (−0,35) y el morro (+0,35).
 * La cabina MIRA HACIA +Z y la nave (como la cámara) hacia −Z, así que la cabina se gira 180° (Designed).
 */
const PILOT_EYE = [0, 2.62, -1.2];
/** Mira en el cristal (decisión 44): a 0,9 m delante del ojo, aro de 3 cm (≈2°) y marcas hasta 5 cm (≈3°). */
const RETICLE_DISTANCE = 0.9;
const RETICLE_RADIUS = 0.03;
const RETICLE_TICK = [0.036, 0.05];
/** Palanca (decisión 46): inclinación máxima de 0,35 rad (≈20°) con la velocidad de la nave. */
const STICK_TILT = 0.35;
/** Luz interior (decisión 47): sobre la cabeza del piloto, 2,5 m de alcance (la criatura está a ≥ 5). */
/** Bocas de los dos cañones en coordenadas de la nave (ojo en el origen, mira a −Z): a los lados del cristal,
 * apenas por debajo del ojo y por delante del morro. Más abajo (y = −0,45) el salpicadero tapaba casi todo el
 * rayo, porque la criatura queda justo por encima de él (Designed, comprobado con capturas). */
const MUZZLES = [[-0.6, -0.12, -1.4], [0.6, -0.12, -1.4]];
const COCKPIT_LIGHT = { color: '#cfefff', intensity: 4, distance: 2.5, position: [0, 0.35, 0.25] };

const unit = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);

export function createShip({ THREE, scene, camera, options = {} }) {
  const onStatus = options.onStatus ?? (() => {});
  const loadModel = options.loadModel ?? (() => loadGltf(options.modelUrl));
  const eye = new THREE.Vector3(...PILOT_EYE);

  // La nave: su origen es el ojo del piloto y mira hacia −Z.
  const rig = new THREE.Group();
  rig.name = 'ship';
  rig.visible = false;
  scene.add(rig);

  // La cabina, girada 180° y desplazada para que el ojo del piloto caiga en el origen de la nave.
  const cockpit = new THREE.Group();
  cockpit.name = 'cockpit';
  cockpit.rotation.y = Math.PI;
  cockpit.position.copy(eye).applyEuler(cockpit.rotation).negate();
  rig.add(cockpit);

  const reticle = buildReticle(THREE);
  reticle.position.set(0, 0, -RETICLE_DISTANCE);
  rig.add(reticle);

  const light = new THREE.PointLight(COCKPIT_LIGHT.color, COCKPIT_LIGHT.intensity, COCKPIT_LIGHT.distance, 2);
  light.name = 'cockpit-light';
  light.position.set(...COCKPIT_LIGHT.position);
  rig.add(light);

  let active = false;
  let loading = false;
  let disposed = false;
  let stickPivot = null;
  const look = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const target = new THREE.Vector3();
  const headTurn = new THREE.Quaternion();
  const headEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  function load() {
    if (loading) return;
    loading = true;
    onStatus('loading', 'Boarding the ship…');
    loadModel().then((gltf) => {
      if (disposed) { disposeTree(gltf.scene); return; }
      gltf.scene.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      cockpit.add(gltf.scene);
      stickPivot = buildStickPivot(THREE, gltf.scene);
      onStatus('ready', 'Ship ready.');
    }, (error) => {
      if (!disposed) onStatus('error', `The cockpit could not load (${error?.message ?? error}). Ship mode still works.`);
    });
  }

  return {
    rig,
    cockpit,
    eye,
    get active() { return active; },
    /** Entra o sale del modo nave. La cabina se descarga solo la primera vez que se entra. */
    setActive(on) {
      if (disposed) return;
      active = Boolean(on);
      rig.visible = active;
      if (active) load();
    },
    /**
     * pose: { position, target } de flight.js; head: { yaw, pitch } de createHeadLook; stick: { x, y } en −1..1
     * (x = velocidad lateral, y = velocidad hacia fuera; W la hace negativa y empuja la palanca adelante).
     */
    update({ pose, head = {}, stick = {} }) {
      if (disposed) return;
      rig.position.set(...pose.position);
      rig.quaternion.setFromRotationMatrix(look.lookAt(rig.position, target.set(...pose.target), up));
      headEuler.set(Number.isFinite(head.pitch) ? head.pitch : 0, Number.isFinite(head.yaw) ? head.yaw : 0, 0);
      camera.position.copy(rig.position);
      camera.quaternion.copy(rig.quaternion).multiply(headTurn.setFromEuler(headEuler));
      // Palanca en coordenadas de la cabina (mira a +Z): +X de giro empuja la punta hacia delante,
      // +Z de giro la lleva a −X, que es la derecha del piloto.
      if (stickPivot) stickPivot.rotation.set(-STICK_TILT * unit(stick.y), 0, STICK_TILT * unit(stick.x));
    },
    /** Posición en el mundo de los dos cañones (escribe en `out`, dos Vector3). */
    muzzles(out) {
      rig.updateWorldMatrix(true, false);
      MUZZLES.forEach((point, i) => rig.localToWorld(out[i].set(...point)));
      return out;
    },
    /** La mira sigue al estilo de HUD: oculta con "None" y del color de su tema. */
    setReticle({ visible, color }) {
      if (visible !== undefined) reticle.visible = Boolean(visible);
      if (color) reticle.traverse((o) => o.material?.color.set(color));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(rig);
      disposeTree(rig);
    },
  };
}

/** Aro, marcas y punto central, como un HUD proyectado en el cristal. Se dibuja encima del vidrio. */
function buildReticle(THREE) {
  const group = new THREE.Group();
  group.name = 'reticle';
  const material = () => new THREE.LineBasicMaterial({ color: '#8dff8a', transparent: true, opacity: 0.85, depthTest: false, fog: false, toneMapped: false });
  const circle = (radius, segments) => {
    const points = Array.from({ length: segments }, (_, i) => {
      const a = (i / segments) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    });
    return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), material());
  };
  const [inner, outer] = RETICLE_TICK;
  const ticks = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([
    [inner, 0], [outer, 0], [-inner, 0], [-outer, 0], [0, inner], [0, outer], [0, -inner], [0, -outer],
  ].map(([x, y]) => new THREE.Vector3(x, y, 0))), material());
  group.add(circle(RETICLE_RADIUS, 48), circle(0.003, 12), ticks);
  group.traverse((o) => { o.renderOrder = 10; });
  return group;
}

/** Mete la malla de la palanca en un pivote situado en su base, para inclinarla como una palanca real. */
function buildStickPivot(THREE, model) {
  const stick = model.getObjectByName('steering_center_0');
  if (!stick?.parent) return null;
  model.updateMatrixWorld(true);
  stick.geometry.computeBoundingBox();
  const box = stick.geometry.boundingBox.clone().applyMatrix4(stick.matrix); // en coordenadas de su padre
  const pivot = new THREE.Group();
  pivot.name = 'stick-pivot';
  pivot.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  stick.parent.add(pivot);
  pivot.updateMatrixWorld(true);
  pivot.attach(stick); // conserva su posición en el mundo
  return pivot;
}
