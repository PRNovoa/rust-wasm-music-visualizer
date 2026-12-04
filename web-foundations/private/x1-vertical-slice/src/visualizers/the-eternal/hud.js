// Capa HUD: los 4 planetas-botón (decisiones 14 y 17).
// Los botones son HTML reales colocados con CSS; aquí solo se dibuja un planeta 3D detrás de cada uno.
// Va en una escena y una cámara propias que se dibujan en una segunda pasada (sin profundidad de la
// escena principal): la criatura nunca los tapa y no se mueven al girar la vista.
// La cámara es ORTOGRÁFICA y mide en píxeles: con perspectiva, los planetas de los bordes se veían
// como elipses (≈15 % más anchos), porque una esfera fuera del eje se proyecta estirada.

/** Orden y nombres de los planetas; coinciden con data-planet de index.html. */
export const PLANET_KEYS = ['play', 'track', 'settings', 'info'];

/** Profundidad fija de los planetas delante de su cámara, en píxeles (cabe el planeta más grande). */
const HUD_DEPTH = 200;
/** Fracción del botón que ocupa el planeta: un poco menor, para que el anillo de foco se vea alrededor. */
const PLANET_FILL = 0.92;
/** Giro lento, rad/s de motionTime (Designed). */
const SPIN = 0.2;
/** Brillo base y cuánto añade glow (0,2..2,5): suave, la protagonista es la criatura (Designed). */
const EMISSIVE_BASE = 0.35;
const EMISSIVE_PER_GLOW = 0.5;
const GLOW_REST = 0.2;

const PALETTE = {
  play: { color: '#5ef2e0', emissive: '#1fb5a5' },
  track: { color: '#ff6ad5', emissive: '#a0237f' },
  settings: { color: '#a98bff', emissive: '#4d2fb0' },
  info: { color: '#ffc46b', emissive: '#9a5d10' },
};

export function createHud({ THREE }) {
  const scene = new THREE.Scene();
  scene.name = 'HUD planets';
  const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 1, 2 * HUD_DEPTH);
  scene.add(new THREE.AmbientLight('#b8b0ff', 0.6));
  const key = new THREE.DirectionalLight('#ffffff', 2.2);
  key.position.set(-3, 4, 5); // solo cuenta la dirección: luz desde arriba a la izquierda
  scene.add(key);

  // Una sola geometría de esfera para los cuatro; un material por color.
  const sphere = new THREE.SphereGeometry(1, 32, 16);
  const ringGeometry = new THREE.TorusGeometry(1.45, 0.05, 8, 64);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: '#5ef2e0', transparent: true, opacity: 0.7 });
  const planets = new Map();
  for (const name of PLANET_KEYS) {
    const material = new THREE.MeshStandardMaterial({ ...PALETTE[name], roughness: 0.55, metalness: 0.1 });
    const planet = new THREE.Mesh(sphere, material);
    planet.name = `planet-${name}`;
    planet.visible = false;
    if (name === 'play') {
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.rotation.x = Math.PI * 0.42;
      planet.add(ring);
    }
    scene.add(planet);
    planets.set(name, planet);
  }

  let width = 1;
  let height = 1;
  let disposed = false;

  return {
    scene,
    camera,
    planets,
    resize(nextWidth, nextHeight) {
      if (!(nextWidth > 0 && nextHeight > 0)) return;
      width = nextWidth;
      height = nextHeight;
      // Una unidad del mundo = un píxel CSS; el origen está en el centro de la pantalla.
      camera.left = -width / 2;
      camera.right = width / 2;
      camera.top = height / 2;
      camera.bottom = -height / 2;
      camera.updateProjectionMatrix();
    },
    /** anchors: [{ key, x, y, size }] en píxeles CSS del lienzo (centro y diámetro de cada botón). */
    layout(anchors) {
      const byKey = new Map(anchors.map((a) => [a.key, a]));
      for (const [name, planet] of planets) {
        const anchor = byKey.get(name);
        planet.visible = Boolean(anchor && anchor.size > 0);
        if (!planet.visible) continue;
        // Píxel CSS (origen arriba a la izquierda, y hacia abajo) → mundo (origen en el centro, y hacia arriba).
        planet.position.set(anchor.x - width / 2, height / 2 - anchor.y, -HUD_DEPTH);
        planet.scale.setScalar((anchor.size / 2) * PLANET_FILL);
      }
    },
    update({ glow, motionTime, reducedMotion }) {
      if (disposed) return;
      const level = Number.isFinite(glow) ? glow : GLOW_REST;
      for (const planet of planets.values()) {
        planet.material.emissiveIntensity = EMISSIVE_BASE + EMISSIVE_PER_GLOW * level;
        // Con movimiento reducido se congelan donde estén, sin saltar.
        if (!reducedMotion && Number.isFinite(motionTime)) planet.rotation.y = motionTime * SPIN;
      }
    },
    /** Segunda pasada: limpia solo la profundidad y dibuja los planetas encima de la escena principal. */
    render(renderer) {
      if (disposed) return;
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
      renderer.autoClear = autoClear;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      sphere.dispose();
      ringGeometry.dispose();
      ringMaterial.dispose();
      for (const planet of planets.values()) planet.material.dispose();
      key.dispose();
      scene.clear();
    },
  };
}
