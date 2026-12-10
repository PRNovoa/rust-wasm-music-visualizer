// Lo que se ve al disparar (A2, decisiones 41 y 42). Recibe disparos de firing.js y los dibuja; no decide
// cuándo se dispara. Todo se crea una sola vez: 2 rayos (uno por cañón) y un pool de trazadoras instanciadas.
//
// createWeapons({ THREE, scene }) →
//   { fireLaser(guns, target, flash), spawnTracers(count, guns, target), impact(point, flash),
//     update(delta, reducedMotion) → trazadoras que llegaron este frame, beams, spark, activeTracers, tracerPosition(i), dispose() }

/** Cupo de trazadoras vivas a la vez (Designed): a 10/s y ~0,2 s de vuelo sobran. */
export const TRACER_POOL = 64;
/** Vida del rayo láser en segundos (Designed). */
const BEAM_LIFE = 0.2;
/** Grosor y opacidad (Designed): con destello / sin destello / movimiento reducido (fino, sin destello). */
const BEAM_STYLE = {
  flash: { radius: 0.045, opacity: 1 },
  plain: { radius: 0.025, opacity: 0.55 },
  reduced: { radius: 0.02, opacity: 0.45 },
};
/** Velocidad de las trazadoras en unidades/s (Designed): lentas con movimiento reducido. */
const TRACER_SPEED = { normal: 30, reduced: 10 };
/** Destello de impacto en la parte golpeada (decisión 22): 0,2 s; radio con destello / sin él / reducido. */
const SPARK_LIFE = 0.2;
const SPARK_RADIUS = { flash: 0.35, plain: 0.18, reduced: 0.12 };

export function createWeapons({ THREE, scene }) {
  const root = new THREE.Group();
  root.name = 'weapons';
  scene.add(root);
  const glow = (color) => new THREE.MeshBasicMaterial({
    color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });

  // Rayos: un cono de alto 1 a lo largo de +Y (+Y = blanco, −Y = cañón): radio 1 en el impacto y 0,12 en el
  // cañón. Con un cilindro, el tramo cercano a la cámara se veía como una franja ancha por la perspectiva.
  const beamGeometry = new THREE.CylinderGeometry(1, 0.12, 1, 6, 1, true);
  const beams = [0, 1].map(() => {
    const beam = new THREE.Mesh(beamGeometry, glow('#9ffcff'));
    beam.visible = false;
    beam.frustumCulled = false;
    root.add(beam);
    return beam;
  });
  const beamState = beams.map(() => ({ life: 0, flash: false }));

  // Destello de impacto: una esfera aditiva que se reutiliza en cada golpe.
  const spark = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), glow('#fff3c4'));
  spark.name = 'impact-spark';
  spark.visible = false;
  spark.frustumCulled = false;
  root.add(spark);
  let sparkLife = 0;
  let sparkFlash = false;

  // Trazadoras: cajas finas a lo largo de +Z; las inactivas quedan con escala 0.
  const tracers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.025, 0.025, 0.5), glow('#ff6ad5'), TRACER_POOL);
  tracers.frustumCulled = false;
  root.add(tracers);
  const flights = Array.from({ length: TRACER_POOL }, () => ({ alive: false, from: new THREE.Vector3(), to: new THREE.Vector3(), travelled: 0 }));
  const position = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const quaternion = new THREE.Quaternion();
  const unitY = new THREE.Vector3(0, 1, 0);
  const unitZ = new THREE.Vector3(0, 0, 1);
  const direction = new THREE.Vector3();
  const tracerScale = new THREE.Vector3(1, 1, 1);
  let nextGun = 0;
  let disposed = false;
  for (let i = 0; i < TRACER_POOL; i++) tracers.setMatrixAt(i, hidden);

  function placeBeam(beam, from, to) {
    direction.subVectors(to, from);
    beam.position.copy(from).add(to).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(unitY, direction.clone().normalize());
    beam.scale.y = direction.length();
  }

  return {
    beams,
    spark,
    get activeTracers() { return flights.filter((f) => f.alive).length; },
    tracerPosition(i) { tracers.getMatrixAt(i, matrix); return position.setFromMatrixPosition(matrix); },
    /** Un rayo desde cada cañón hasta el blanco. */
    fireLaser(guns, target, flash) {
      if (disposed) return;
      beams.forEach((beam, i) => {
        placeBeam(beam, guns[i % guns.length], target);
        beamState[i] = { life: BEAM_LIFE, flash: Boolean(flash) };
      });
    },
    /** Trazadoras alternando cañón; si el cupo está lleno, las que sobran no salen. */
    spawnTracers(count, guns, target) {
      if (disposed) return;
      for (let n = 0; n < count; n++) {
        const free = flights.find((f) => !f.alive);
        if (!free) return;
        free.alive = true;
        free.from.copy(guns[nextGun++ % guns.length]);
        free.to.copy(target);
        free.travelled = 0;
      }
    },
    /** Destello en el punto golpeado. flash: el disparo lleva destello (firing.js limita a 3/s). */
    impact(point, flash) {
      if (disposed) return;
      spark.position.copy(point);
      sparkLife = SPARK_LIFE;
      sparkFlash = Boolean(flash);
    },
    /** Devuelve cuántas trazadoras han llegado al blanco en este frame (A3: cada una roza a la criatura). */
    update(delta, reducedMotion) {
      if (disposed) return 0;
      let arrived = 0;
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      spark.visible = sparkLife > 0;
      if (spark.visible) {
        const k = sparkLife / SPARK_LIFE;
        const radius = reducedMotion ? SPARK_RADIUS.reduced : sparkFlash ? SPARK_RADIUS.flash : SPARK_RADIUS.plain;
        spark.scale.setScalar(radius * (0.6 + 0.4 * k));
        spark.material.opacity = (reducedMotion ? 0.5 : 0.95) * k;
        sparkLife = Math.max(0, sparkLife - dt);
      }
      beams.forEach((beam, i) => {
        const state = beamState[i];
        beam.visible = state.life > 0;
        if (!beam.visible) return;
        const style = reducedMotion ? BEAM_STYLE.reduced : state.flash ? BEAM_STYLE.flash : BEAM_STYLE.plain;
        beam.scale.x = beam.scale.z = style.radius;
        // Sin parpadeo: se apaga de forma lineal (y con movimiento reducido igual de suave).
        beam.material.opacity = style.opacity * (state.life / BEAM_LIFE);
        state.life = Math.max(0, state.life - dt);
      });
      const speed = reducedMotion ? TRACER_SPEED.reduced : TRACER_SPEED.normal;
      flights.forEach((flight, i) => {
        if (!flight.alive) return;
        const length = flight.from.distanceTo(flight.to);
        flight.travelled += speed * dt;
        if (flight.travelled >= length) { flight.alive = false; tracers.setMatrixAt(i, hidden); arrived++; return; }
        direction.subVectors(flight.to, flight.from).normalize();
        position.copy(flight.from).addScaledVector(direction, flight.travelled);
        quaternion.setFromUnitVectors(unitZ, direction);
        tracers.setMatrixAt(i, matrix.compose(position, quaternion, tracerScale));
      });
      tracers.instanceMatrix.needsUpdate = true;
      return arrived;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      beamGeometry.dispose();
      for (const beam of beams) beam.material.dispose();
      spark.geometry.dispose();
      spark.material.dispose();
      tracers.geometry.dispose();
      tracers.material.dispose();
      tracers.dispose();
    },
  };
}
