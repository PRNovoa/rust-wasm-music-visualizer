// Modo nave (A2, decisiones 18-21 y 37): la cabina 3D "Spacefighter Cockpit (Wasp Interdictor)" va pegada
// a la cámara, como si miraras desde el asiento del piloto. Sin audio, sin DOM, sin rAF propio.
// El vuelo (WASD), los disparos y los impactos llegan en los pasos siguientes.
//
// createShip({ THREE, camera, options }) → { root, eye, active, setActive(on), dispose() }
// options:
//   modelUrl   URL del GLB de la cabina (main.js la importa con ?url).
//   loadModel  () => Promise<gltf>. Inyectable para los tests; por defecto GLTFLoader con modelUrl.
//   onStatus   (state, message) con state 'loading' | 'ready' | 'error'.
import { disposeTree, loadGltf } from './the-eternal.js';

/**
 * Ojo del piloto en coordenadas de la cabina (metros). Medido en el GLB por la línea central y comprobado con
 * capturas: el asiento (con la anilla de eyección) está en z≈−1,3…−1,6 y mira hacia +Z; delante quedan el
 * cojín (y≈2,07 en z≈−1,0), el volante (z≈−0,79), las pantallas (−0,61), los pedales (−0,35) y el morro (+0,35).
 * La cabina MIRA HACIA +Z y la cámara hacia −Z, así que la cabina se gira 180° (Designed, ajustado a ojo).
 */
const PILOT_EYE = [0, 2.62, -1.2];

export function createShip({ THREE, camera, options = {} }) {
  const onStatus = options.onStatus ?? (() => {});
  const loadModel = options.loadModel ?? (() => loadGltf(options.modelUrl));
  const eye = new THREE.Vector3(...PILOT_EYE);

  // Grupo hijo de la cámara, girado 180° (la cabina mira a +Z) y desplazado para que el ojo del piloto
  // caiga justo en la cámara: posición = −(giro · ojo).
  const root = new THREE.Group();
  root.name = 'ship';
  root.rotation.y = Math.PI;
  root.position.copy(eye).applyEuler(root.rotation).negate();
  root.visible = false;
  camera.add(root);

  let active = false;
  let loading = false;
  let disposed = false;

  function load() {
    if (loading) return;
    loading = true;
    onStatus('loading', 'Boarding the ship…');
    loadModel().then((gltf) => {
      if (disposed) { disposeTree(gltf.scene); return; }
      // La cabina siempre delante de la criatura: está a menos de 3 m de la cámara y la criatura a ≥ 5.
      gltf.scene.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      root.add(gltf.scene);
      onStatus('ready', 'Ship ready.');
    }, (error) => {
      if (!disposed) onStatus('error', `The cockpit could not load (${error?.message ?? error}). Ship mode still works.`);
    });
  }

  return {
    root,
    eye,
    get active() { return active; },
    /** Entra o sale del modo nave. La cabina se descarga solo la primera vez que se entra. */
    setActive(on) {
      if (disposed) return;
      active = Boolean(on);
      root.visible = active;
      if (active) load();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      camera.remove(root);
      disposeTree(root);
    },
  };
}
