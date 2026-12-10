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
/** Aturdido (A3, decisión 59): con slow = 1 los mandos piden solo el 40 % de la velocidad (Designed). */
const STUNNED_SPEED = 0.4;
/** Seguimiento del punto de mira (el torso, que se mueve con la animación): muelle crítico de 2 Hz (Designed). */
const AIM_HZ = 2;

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

  // Punto al que apunta la nave: el torso real si lo hay (suavizado), si no el centro de la órbita.
  const aim = { value: [0, FLIGHT_LIMITS.centerY, 0], vel: [0, 0, 0], tracking: false };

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
      target: aim.tracking ? [...aim.value] : [0, FLIGHT_LIMITS.centerY, 0],
    };
  }

  /** El primer punto se toma tal cual; los siguientes se siguen con el muelle (sin temblar). */
  function follow(point, dt) {
    if (!point) { aim.tracking = false; return; }
    if (!point.every(Number.isFinite)) return;
    if (!aim.tracking) { aim.value = [...point]; aim.vel = [0, 0, 0]; aim.tracking = true; return; }
    for (let k = 0; k < 3; k++) {
      const value = kernel.spring_pos(aim.value[k], aim.vel[k], point[k], dt, AIM_HZ, 1);
      aim.vel[k] = kernel.spring_vel(aim.value[k], aim.vel[k], point[k], dt, AIM_HZ, 1);
      aim.value[k] = value;
    }
  }

  return {
    get state() { return { azimuth: axes.azimuth.value, distance: axes.distance.value, height: axes.height.value }; },
    /** Velocidad de cada eje respecto a su máximo (−1..1): la usa la palanca de la cabina (decisión 46). */
    get motion() {
      return Object.fromEntries(Object.entries(axes).map(([name, axis]) => [name, clamp(axis.vel / SPEED[name], -1, 1)]));
    },
    /** Coloca la nave sin inercia. */
    setPose({ azimuth, distance, height }) { set('azimuth', azimuth); set('distance', distance); set('height', height); aim.tracking = false; },
    /** Al entrar en la nave: parte de donde está la cámara, recortado a los límites. */
    fromPosition([x, y, z]) {
      this.setPose({ azimuth: Math.atan2(x, z), distance: Math.hypot(x, z), height: y - FLIGHT_LIMITS.centerY });
    },
    /**
     * keys: { forward, back, left, right, up, down } booleanos; delta en segundos (recortado a 0,1);
     * aim: [x, y, z] punto de mira (el torso, de the-eternal.js) o nada para apuntar al centro.
     * slow: 0..1, aturdimiento del contraataque (A3): 1 = mandos al 40 %.
     */
    update({ keys, delta, aim: point, slow = 0 }) {
      const dt = Number.isFinite(delta) ? clamp(delta, 0, 0.1) : 0;
      follow(point, dt);
      if (dt === 0) return pose();
      const control = 1 - (1 - STUNNED_SPEED) * (Number.isFinite(slow) ? clamp(slow, 0, 1) : 0);
      const wanted = {
        azimuth: control * SPEED.azimuth * (Number(Boolean(keys.right)) - Number(Boolean(keys.left))),
        distance: control * SPEED.distance * (Number(Boolean(keys.back)) - Number(Boolean(keys.forward))),
        height: control * SPEED.height * (Number(Boolean(keys.up)) - Number(Boolean(keys.down))),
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

/** Giro máximo de la cabeza dentro de la cabina (Designed): ±70° a los lados y ±40° arriba/abajo. */
export const HEAD_LIMITS = Object.freeze({ yaw: (70 * Math.PI) / 180, pitch: (40 * Math.PI) / 180 });
/** Radianes por píxel arrastrado (Designed). */
const HEAD_SENSITIVITY = 0.005;
/** Muelles críticos de la cabeza: rápido mientras arrastras (5 Hz), suave al volver al frente (1,5 Hz). */
const HEAD_FOLLOW_HZ = 5;
const HEAD_RETURN_HZ = 1.5;

/**
 * Mirar dentro de la cabina (decisión 45): arrastrar gira la cabeza y al soltar vuelve sola al frente.
 * yaw > 0 mira a la izquierda y pitch > 0 mira arriba (giros de la cámara alrededor de +Y y +X).
 * La nave sigue apuntando a la criatura: esto solo mueve la cabeza del piloto.
 */
export function createHeadLook(kernel) {
  const yaw = { value: 0, vel: 0 };
  const pitch = { value: 0, vel: 0 };
  const target = { yaw: 0, pitch: 0 };
  let dragging = false;
  const step = (axis, goal, dt, hz) => {
    const value = kernel.spring_pos(axis.value, axis.vel, goal, dt, hz, 1);
    axis.vel = kernel.spring_vel(axis.value, axis.vel, goal, dt, hz, 1);
    axis.value = value;
  };
  return {
    /** Píxeles arrastrados desde el último evento (derecha y abajo positivos, como en el DOM). */
    drag(dx, dy) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      dragging = true;
      target.yaw = clamp(target.yaw - dx * HEAD_SENSITIVITY, -HEAD_LIMITS.yaw, HEAD_LIMITS.yaw);
      target.pitch = clamp(target.pitch - dy * HEAD_SENSITIVITY, -HEAD_LIMITS.pitch, HEAD_LIMITS.pitch);
    },
    /** Al soltar el botón: la cabeza vuelve al frente. */
    release() { dragging = false; target.yaw = 0; target.pitch = 0; },
    /** Entrar o salir de la nave: de frente y sin inercia. */
    reset() { this.release(); yaw.value = yaw.vel = pitch.value = pitch.vel = 0; },
    update(delta) {
      const dt = Number.isFinite(delta) ? clamp(delta, 0, 0.1) : 0;
      if (dt > 0) {
        const hz = dragging ? HEAD_FOLLOW_HZ : HEAD_RETURN_HZ;
        step(yaw, target.yaw, dt, hz);
        step(pitch, target.pitch, dt, hz);
      }
      return { yaw: yaw.value, pitch: pitch.value };
    },
  };
}
