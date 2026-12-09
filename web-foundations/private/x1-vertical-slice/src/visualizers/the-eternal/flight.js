// Vuelo de la nave (A2, decisiones 20 y 40). Sin DOM ni Three.js: entran teclas y segundos, sale la pose
// de la cámara. La nave orbita a la criatura y siempre la apunta:
//   A/D rodean (azimut), W/S acercan y alejan (distancia), Space/Shift suben y bajan (altura).
// La inercia la da MI muelle de Rust (spring_pos / spring_vel): cada velocidad persigue a la que piden las
// teclas con un muelle crítico (amortiguación 1: arranca suave y frena sin dar marcha atrás).

/** Límites del vuelo (Designed): nunca se atraviesa la criatura ni se la pierde de vista. */
export const FLIGHT_LIMITS = Object.freeze({ minDistance: 5, maxDistance: 14, minHeight: -4, maxHeight: 6, centerY: 0.1 });

/** Velocidades máximas (Designed): rad/s alrededor, unidades/s hacia dentro/fuera y arriba/abajo. */
const SPEED = { azimuth: 0.9, distance: 4, height: 3 };
/** Muelle de la inercia: 1,2 Hz y crítico (no rebota, así que nunca va marcha atrás al soltar). */
const INERTIA_HZ = 1.2;
const INERTIA_DAMPING = 1;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function createFlight(kernel) {
  // Por eje: valor, velocidad y "aceleración" (la velocidad del muelle que mueve a la velocidad).
  const axes = {
    azimuth: { value: 0, vel: 0, acc: 0 },
    distance: { value: 8, vel: 0, acc: 0 },
    height: { value: 2, vel: 0, acc: 0 },
  };
  const limits = {
    azimuth: [-Infinity, Infinity],
    distance: [FLIGHT_LIMITS.minDistance, FLIGHT_LIMITS.maxDistance],
    height: [FLIGHT_LIMITS.minHeight, FLIGHT_LIMITS.maxHeight],
  };

  function set(name, value) {
    const axis = axes[name];
    axis.value = clamp(Number.isFinite(value) ? value : axis.value, ...limits[name]);
    axis.vel = 0;
    axis.acc = 0;
  }

  function pose() {
    const { azimuth, distance, height } = axes;
    return {
      position: [Math.sin(azimuth.value) * distance.value, FLIGHT_LIMITS.centerY + height.value, Math.cos(azimuth.value) * distance.value],
      target: [0, FLIGHT_LIMITS.centerY, 0],
    };
  }

  return {
    get state() { return { azimuth: axes.azimuth.value, distance: axes.distance.value, height: axes.height.value }; },
    /** Coloca la nave sin inercia. */
    setPose({ azimuth, distance, height }) { set('azimuth', azimuth); set('distance', distance); set('height', height); },
    /** Al entrar en la nave: parte de donde está la cámara, recortado a los límites. */
    fromPosition([x, y, z]) {
      this.setPose({ azimuth: Math.atan2(x, z), distance: Math.hypot(x, z), height: y - FLIGHT_LIMITS.centerY });
    },
    /** keys: { forward, back, left, right, up, down } booleanos; delta en segundos (recortado a 0,1). */
    update({ keys, delta }) {
      const dt = Number.isFinite(delta) ? clamp(delta, 0, 0.1) : 0;
      if (dt === 0) return pose();
      const wanted = {
        azimuth: SPEED.azimuth * (Number(Boolean(keys.right)) - Number(Boolean(keys.left))),
        distance: SPEED.distance * (Number(Boolean(keys.back)) - Number(Boolean(keys.forward))),
        height: SPEED.height * (Number(Boolean(keys.up)) - Number(Boolean(keys.down))),
      };
      for (const [name, axis] of Object.entries(axes)) {
        const vel = kernel.spring_pos(axis.vel, axis.acc, wanted[name], dt, INERTIA_HZ, INERTIA_DAMPING);
        axis.acc = kernel.spring_vel(axis.vel, axis.acc, wanted[name], dt, INERTIA_HZ, INERTIA_DAMPING);
        // Regla del trapecio (media de la velocidad antes y después): casi igual a 30 y a 144 Hz.
        const next = axis.value + ((axis.vel + vel) / 2) * dt;
        axis.vel = vel;
        const [min, max] = limits[name];
        if (next <= min || next >= max) { axis.value = clamp(next, min, max); axis.vel = 0; axis.acc = 0; }
        else axis.value = next;
      }
      return pose();
    },
  };
}
