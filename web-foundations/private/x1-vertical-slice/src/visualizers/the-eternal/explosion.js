// Mega explosión cuando la criatura pierde toda la vida (A2, decisión 57). Justo después empieza la furia.
//   - Cientos de chispas que salen disparadas desde el torso y frenan (fórmula exacta: igual a 30 y 144 Hz).
//   - Onda expansiva (un anillo que crece) y un núcleo de luz que crece y se apaga.
//   - Sacudida de cámara corta.
// SEGURIDAD (decisión 42): nunca un destello a pantalla completa. El núcleo y la onda tienen radio máximo
// menor que la distancia mínima de la nave (5), así que la cámara nunca queda dentro. Con movimiento
// reducido: el 25 % de las chispas, más lentas, sin sacudida y núcleo a media opacidad.
//
// createExplosion({ THREE, scene }) → { trigger(point, reducedMotion), update(delta, reducedMotion),
//   shake(out), activeParticles, meanDistance(point), particlePosition(i), ring, core, dispose() }

/** Valores Designed de la explosión. */
export const EXPLOSION = Object.freeze({
  particles: 420,
  seconds: 2.2, // todo se ha apagado al acabar
  coreMaxRadius: 2.2,
  ringMaxRadius: 4.5, // < 5, la distancia mínima de la nave: la cámara nunca queda dentro
  shakeMax: 0.18,
  shakeSeconds: 0.7,
});
/** Frenado de las chispas (1/s): posición = v·(1 − e^(−k·t))/k, exacta para cualquier paso de tiempo. */
const DRAG = 2.2;
const REDUCED_SHARE = 0.25;
const COLORS = ['#ffffff', '#ffd27a', '#ff7b3a', '#ff2a3a', '#ff6ad5', '#9ffcff'];

export function createExplosion({ THREE, scene }) {
  const root = new THREE.Group();
  root.name = 'explosion';
  scene.add(root);
  const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
  });

  // Chispas: direcciones, velocidades y vidas fijas (semilla): la misma explosión siempre igual.
  const random = seeded(0xb00);
  const sparks = Array.from({ length: EXPLOSION.particles }, () => {
    const z = random() * 2 - 1;
    const a = random() * Math.PI * 2;
    const ring = Math.sqrt(1 - z * z);
    return { dir: new THREE.Vector3(Math.cos(a) * ring, z, Math.sin(a) * ring), speed: 4 + random() * 10, life: 1.2 + random() * 0.9, size: 0.6 + random() * 1.2 };
  });
  const particles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 0), additive('#ffffff'), EXPLOSION.particles);
  particles.frustumCulled = false;
  sparks.forEach((_, i) => particles.setColorAt(i, new THREE.Color(COLORS[i % COLORS.length])));
  root.add(particles);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 8, 96), additive('#ffb36b', 0.8));
  ring.name = 'shockwave';
  ring.rotation.x = Math.PI / 2;
  const core = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), additive('#fff1d6', 0.9));
  core.name = 'explosion-core';
  ring.visible = core.visible = false;
  root.add(ring, core);

  const center = new THREE.Vector3();
  const position = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const identity = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  let time = Infinity; // segundos desde el disparo; Infinity = apagada
  let reduced = false;
  let active = 0;
  let disposed = false;
  for (let i = 0; i < EXPLOSION.particles; i++) particles.setMatrixAt(i, hidden);

  let qualityShare = 1; // A3 (decisión 64): fracción de chispas según el nivel de calidad
  const count = () => Math.floor(EXPLOSION.particles * (reduced ? REDUCED_SHARE : 1) * qualityShare);
  const sparkPosition = (spark, t, out) => {
    const travel = (spark.speed * (reduced ? 0.5 : 1) * (1 - Math.exp(-DRAG * t))) / DRAG;
    return out.copy(center).addScaledVector(spark.dir, travel);
  };

  return {
    ring,
    core,
    get activeParticles() { return active; },
    /** Calidad (A3): fracción 0..1 de chispas que se lanzan (1 = todas; NaN = todas). */
    setQuality(share) { qualityShare = Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 1; },
    trigger(point, reducedMotion) {
      if (disposed) return;
      center.copy(point);
      reduced = Boolean(reducedMotion);
      time = 0;
      ring.position.copy(point);
      core.position.copy(point);
    },
    update(delta, reducedMotion) {
      if (disposed) return;
      if (time === Infinity) { ring.visible = core.visible = false; return; }
      const t = time;
      time += Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      active = 0;
      const n = count();
      sparks.forEach((spark, i) => {
        const left = 1 - t / spark.life;
        if (i >= n || left <= 0) { particles.setMatrixAt(i, hidden); return; }
        active++;
        scale.setScalar(spark.size * (0.3 + 0.7 * left));
        particles.setMatrixAt(i, matrix.compose(sparkPosition(spark, t, position), identity, scale));
      });
      particles.instanceMatrix.needsUpdate = true;

      // Onda: crece rápido y frena (ease-out) hasta su radio máximo en 0,9 s, apagándose.
      const wave = Math.min(1, t / 0.9);
      ring.visible = wave < 1;
      ring.scale.setScalar(0.3 + (EXPLOSION.ringMaxRadius - 0.3) * (1 - (1 - wave) ** 3));
      ring.material.opacity = 0.8 * (1 - wave);
      // Núcleo: crece en 0,25 s hasta su radio máximo y se apaga a los 1,1 s.
      const grow = Math.min(1, t / 0.25);
      const fade = Math.max(0, 1 - Math.max(0, t - 0.25) / 0.85);
      core.visible = fade > 0;
      core.scale.setScalar(Math.max(1e-3, EXPLOSION.coreMaxRadius * grow));
      core.material.opacity = (reduced || reducedMotion ? 0.45 : 0.9) * fade;
      if (t >= EXPLOSION.seconds && active === 0) time = Infinity;
    },
    /** Desplazamiento de cámara de este instante (escribe en `out`). 0 con movimiento reducido o al acabar. */
    shake(out) {
      const t = time;
      if (reduced || !(t < EXPLOSION.shakeSeconds)) return out.set(0, 0, 0);
      const k = EXPLOSION.shakeMax * (1 - t / EXPLOSION.shakeSeconds) ** 2;
      // Ruido determinista (suma de senos): repetible y sin asignar memoria.
      out.set(Math.sin(t * 91.7) * 0.6 + Math.sin(t * 53.3) * 0.4, Math.sin(t * 77.1 + 1.3) * 0.6 + Math.sin(t * 41.9) * 0.4, Math.sin(t * 63.5 + 2.1));
      return out.multiplyScalar(k / Math.max(1, out.length()));
    },
    meanDistance(point) {
      let sum = 0, n = 0;
      for (let i = 0; i < EXPLOSION.particles; i++) { particles.getMatrixAt(i, matrix); position.setFromMatrixPosition(matrix); if (matrix.elements[0] !== 0) { sum += position.distanceTo(point); n++; } }
      return n ? sum / n : 0;
    },
    particlePosition(i) { particles.getMatrixAt(i, matrix); return position.setFromMatrixPosition(matrix).clone(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      for (const mesh of [particles, ring, core]) { mesh.geometry.dispose(); mesh.material.dispose(); }
      particles.dispose();
    },
  };
}

/** Generador pseudoaleatorio con semilla (mulberry32). */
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
