// Contraataque de la furia (A3, decisiones 59, 61 y 63). Solo lógica, sin Three.js ni DOM (como combat.js):
// entran la furia, el onset, la posición de la nave y la de "casa" de cada planeta; salen los corazones y
// dónde dibujar cada planeta. main.js mueve las mallas (planets.js).
//   - En cada ONSET durante la furia se lanza el siguiente planeta que esté en casa, hacia donde está la nave
//     EN ESE MOMENTO (no persigue). Llega en COUNTER.flightSeconds; si falla, sigue de largo y luego vuelve.
//   - En vuelo crece ×3 (para verlo venir); el choque usa ese tamaño.
//   - Choque: se mira el tramo recorrido en el frame (no solo el punto), así a 30 Hz no atraviesa la nave.
//   - Cada impacto quita medio corazón y aturde 1,5 s, sin más daño mientras dura. Un planeta golpea una vez:
//     al chocar se deshace (visible: false) y reaparece en su órbita al volver a casa.
//   - 0 corazones → derrota: deja de lanzar.
//
// createCounterAttack({ radii }) → { update({ delta, fury, onset, ship, homes, reducedMotion }) →
//   { hearts, hit, stunned, defeated, survived, planets: [{ index, state, position, scale, visible }] }, reset() }

/** Valores Designed del contraataque. */
export const COUNTER = Object.freeze({
  hearts: 3,
  damage: 0.5, // medio corazón por impacto
  flightSeconds: 1.4, // el usuario lo pidió más despacio (antes 0,8, decisión 67)
  reducedFlightSeconds: 2.5, // con movimiento reducido
  overshoot: 1.6, // sigue volando hasta 1,6 veces el viaje antes de volver
  returnSeconds: 1, // vuelta suave a casa
  growSeconds: 0.25, // crece de ×1 a ×3 al salir
  flightScale: 3,
  shipRadius: 1.2, // tamaño de la cabina para los choques
  stunSeconds: 1.5,
});

/** Tambaleo de la vista al estar aturdido (Designed): giro (roll) de ±0,12 rad (~7°) a 1,2 Hz, suave y sin destello. */
const WOBBLE = { amplitude: 0.12, hz: 1.2 };

/**
 * Giro de la cámara (rad) por el aturdimiento. stunned: 1 → 0 mientras dura (de update); motionTime en
 * segundos. Se apaga con el aturdimiento. Con movimiento reducido, 0: solo queda el borde rojo.
 */
export function stunWobble(stunned, motionTime, reducedMotion) {
  if (reducedMotion || !Number.isFinite(stunned) || !Number.isFinite(motionTime)) return 0;
  const level = Math.min(1, Math.max(0, stunned));
  if (level === 0) return 0;
  return WOBBLE.amplitude * level * Math.sin(2 * Math.PI * WOBBLE.hz * motionTime);
}

const smoothstep = (u) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
const finite3 = (v) => Array.isArray(v) && v.length >= 3 && v.every(Number.isFinite);
const lerp3 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];

/** Distancia del punto p al segmento a→b. */
function segmentDistance(a, b, p) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const u = len2 > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / len2)) : 0;
  const q = lerp3(a, b, u);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

export function createCounterAttack({ radii = [] } = {}) {
  const planets = radii.map((radius, index) => ({ index, radius: Number.isFinite(radius) ? radius : 0, state: 'home', t: 0 }));
  let hearts = COUNTER.hearts;
  let stunTimer = 0;
  let survived = 0; // segundos aguantados en la nave (para "Defeated"); se para en la derrota
  let next = 0; // siguiente planeta a lanzar (por turnos)

  function launch(ship, homes, reducedMotion) {
    for (let k = 0; k < planets.length; k++) {
      const planet = planets[(next + k) % planets.length];
      if (planet.state !== 'home' || !finite3(homes[planet.index])) continue;
      const duration = reducedMotion ? COUNTER.reducedFlightSeconds : COUNTER.flightSeconds;
      const from = [...homes[planet.index]];
      Object.assign(planet, {
        state: 'flying', t: 0, spent: false, from, position: from,
        velocity: [(ship[0] - from[0]) / duration, (ship[1] - from[1]) / duration, (ship[2] - from[2]) / duration],
        flightEnd: duration * COUNTER.overshoot,
      });
      next = (planet.index + 1) % planets.length;
      return;
    }
  }

  function fly(planet, dt, ship, homes) {
    let hit = false;
    planet.t += dt;
    if (planet.state === 'flying') {
      const previous = planet.position;
      const t = Math.min(planet.t, planet.flightEnd);
      planet.position = [0, 1, 2].map((k) => planet.from[k] + planet.velocity[k] * t);
      const reach = COUNTER.shipRadius + planet.radius * scaleOf(planet);
      if (!planet.spent && finite3(ship) && segmentDistance(previous, planet.position, ship) < reach) {
        planet.spent = true;
        if (stunTimer <= 0 && hearts > 0) { hearts = Math.max(0, hearts - COUNTER.damage); stunTimer = COUNTER.stunSeconds; hit = true; }
        // Se deshace al chocar: vuelve a casa invisible (si siguiera, atravesaría la cámara y taparía la vista).
        Object.assign(planet, { state: 'returning', t: 0, from: planet.position, hidden: true });
      } else if (planet.t >= planet.flightEnd) Object.assign(planet, { state: 'returning', t: 0, from: planet.position });
    } else if (planet.state === 'returning') {
      const home = finite3(homes[planet.index]) ? homes[planet.index] : planet.from;
      const u = planet.t / COUNTER.returnSeconds;
      if (u >= 1) Object.assign(planet, { state: 'home', t: 0, hidden: false });
      else planet.position = lerp3(planet.from, home, smoothstep(u));
    }
    return hit;
  }

  function scaleOf(planet) {
    if (planet.state === 'flying') return 1 + (COUNTER.flightScale - 1) * smoothstep(planet.t / COUNTER.growSeconds);
    if (planet.state === 'returning') return COUNTER.flightScale - (COUNTER.flightScale - 1) * smoothstep(planet.t / COUNTER.returnSeconds);
    return 1;
  }

  return {
    /** fury > 0 = en furia; onset: frame del onset de graves; ship y homes en coordenadas del mundo. */
    update({ delta, fury, onset, ship, homes = [], reducedMotion = false }) {
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      stunTimer = Math.max(0, stunTimer - dt);
      if (hearts > 0) survived += dt;
      if (onset && fury > 0 && hearts > 0 && finite3(ship)) launch(ship, homes, reducedMotion);
      let hit = false;
      for (const planet of planets) if (planet.state !== 'home') hit = fly(planet, dt, ship, homes) || hit;
      return {
        hearts,
        hit,
        stunned: stunTimer / COUNTER.stunSeconds,
        defeated: hearts <= 0,
        survived,
        planets: planets.map((p) => ({
          index: p.index,
          state: p.state,
          position: p.state === 'home' ? (finite3(homes[p.index]) ? [...homes[p.index]] : null) : [...p.position],
          scale: scaleOf(p),
          visible: !p.hidden,
        })),
      };
    },
    /** Solo para el diagnóstico ?test=1 (e2e de la derrota): pierde los corazones al instante. */
    defeat() { hearts = 0; },
    /** Seek, R, salir de la nave o "Try again": 3 corazones y todos los planetas en casa. */
    reset() {
      hearts = COUNTER.hearts;
      stunTimer = 0;
      survived = 0;
      next = 0;
      for (const planet of planets) Object.assign(planet, { state: 'home', t: 0, hidden: false });
    },
  };
}
