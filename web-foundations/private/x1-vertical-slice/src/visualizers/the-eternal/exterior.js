// Vista exterior del modo nave (A2, decisión 52). PRUEBA: si no convence, se quita borrando este archivo,
// test/exterior.test.mjs y las líneas marcadas "VISTA EXTERIOR" en main.js e index.html.
// Tecla V / botón View alternan cabina ↔ fuera. Fuera, la cámara va detrás, en tres cuartos y por encima de la
// nave, mirando hacia donde apunta; arrastrar la rodea (usa la misma "cabeza" que la cabina) y al soltar vuelve detrás.
// El exterior es solo la cápsula: cabina + cañones + un brillo de motor que añade este módulo.
//
// createExteriorView({ THREE, kernel, ship }) → { outside, setOutside(on), update({ camera, head, delta, reducedMotion }), dispose() }

/** Cámara de persecución en coordenadas de la nave (Designed, ajustado con capturas): 5,5 m detrás y 1,6 m
 * arriba, mirando 2,5 m por delante. Más cerca, la cápsula tapaba a la criatura; mirando más lejos, al rodear
 * la nave se salía de la pantalla. */
const CHASE = { back: 5.5, up: 1.6, lookAhead: 2.5 };
/** Vista por defecto en tres cuartos, 0,6 rad (≈35°) a un lado: el modelo es una cabina de interior y justo
 * desde detrás solo se ve la silueta oscura del respaldo; de lado se ve el casco, los cañones y los rayos. */
const THREE_QUARTER = 0.6;
/** Luces exteriores solo en esta vista (decisión 53): la parte trasera de la cápsula no recibía luz y se veía
 * negra; con intensidad 6, la caída física (decay 2) dejaba muy poca a 3–4 m. Una alta detrás y otra baja
 * por detrás y a un lado. Alcance 7 m: la criatura queda siempre a ≥ 9 m de ellas y no se ilumina. */
const EXTERIOR_LIGHTS = [
  { color: '#d6efff', intensity: 160, distance: 7, position: [0, 1.2, 3] },
  { color: '#ffd6f4', intensity: 90, distance: 7, position: [2.2, -0.6, 2.5] },
];
/** Arrastrar rodea más que en la cabina: el giro de la cabeza (±70°) se multiplica por 1,6 (≈ ±112°). */
const ORBIT_GAIN = 1.6;
/** Transición cabina ↔ fuera: muelle crítico de 1,6 Hz (≈0,5 s) de MI kernel. */
const BLEND_HZ = 1.6;

export function createExteriorView({ THREE, kernel, ship }) {
  const glow = new THREE.Mesh(
    // Pequeño: a 0,16 × 0,5 se veía como una cuña cian enorme en la vista de tres cuartos (captura).
    new THREE.CylinderGeometry(0.08, 0.02, 0.25, 16, 1, true).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#7ff6ff', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }),
  );
  glow.name = 'engine-glow';
  glow.position.set(0, -0.15, 1.75); // detrás de la cabina (su parte trasera queda en z ≈ +1,5 de la nave)
  glow.visible = false;
  ship.rig.add(glow);
  const lights = EXTERIOR_LIGHTS.map(({ color, intensity, distance, position }, i) => {
    const light = new THREE.PointLight(color, intensity, distance, 2);
    light.name = `exterior-light-${i}`;
    light.position.set(...position);
    light.visible = false;
    ship.rig.add(light);
    return light;
  });

  const blend = { value: 0, vel: 0, target: 0 };
  const distance = Math.hypot(CHASE.back, CHASE.up);
  const elevation = Math.atan2(CHASE.up, CHASE.back);
  const chasePosition = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const chaseQuaternion = new THREE.Quaternion();
  const look = new THREE.Matrix4();
  const up = new THREE.Vector3();
  let disposed = false;

  return {
    get outside() { return blend.target === 1; },
    setOutside(on) { blend.target = on ? 1 : 0; },
    /** Después de ship.update(): la cámara ya está en la cabina; se mezcla con la de persecución. */
    update({ camera, head = {}, delta, reducedMotion }) {
      if (disposed) return;
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      if (reducedMotion) { blend.value = blend.target; blend.vel = 0; }
      else if (dt > 0) {
        const value = kernel.spring_pos(blend.value, blend.vel, blend.target, dt, BLEND_HZ, 1);
        blend.vel = kernel.spring_vel(blend.value, blend.vel, blend.target, dt, BLEND_HZ, 1);
        blend.value = Math.min(1, Math.max(0, value));
      }
      glow.visible = blend.value > 0.01;
      for (const light of lights) light.visible = glow.visible;
      if (blend.value < 1e-4) return; // dentro: la cámara de la cabina tal cual
      const yaw = THREE_QUARTER + (Number.isFinite(head.yaw) ? head.yaw : 0) * ORBIT_GAIN;
      const pitch = elevation + (Number.isFinite(head.pitch) ? head.pitch : 0) * 0.5;
      ship.rig.updateWorldMatrix(true, false);
      chasePosition.set(Math.sin(yaw) * Math.cos(pitch) * distance, Math.sin(pitch) * distance, Math.cos(yaw) * Math.cos(pitch) * distance);
      ship.rig.localToWorld(chasePosition);
      ship.rig.localToWorld(lookAt.set(0, 0, -CHASE.lookAhead));
      up.set(0, 1, 0).applyQuaternion(ship.rig.quaternion);
      chaseQuaternion.setFromRotationMatrix(look.lookAt(chasePosition, lookAt, up));
      camera.position.lerp(chasePosition, blend.value);
      camera.quaternion.slerp(chaseQuaternion, blend.value);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ship.rig.remove(glow, ...lights);
      for (const light of lights) light.dispose();
      glow.geometry.dispose();
      glow.material.dispose();
    },
  };
}
