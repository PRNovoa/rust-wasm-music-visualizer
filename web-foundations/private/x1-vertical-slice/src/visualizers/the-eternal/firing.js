// Lógica de disparo del modo nave (A2, decisiones 19, 38, 41 y 42). Sin gráficos ni DOM: entran el
// onset del host, la energía y los segundos; salen los disparos de este frame. weapons.js los dibuja.
//   - Láser: uno en cada ONSET de graves (beatPulse del BeatTracker del host sube a 1). Nunca se llama "beat".
//   - Blanco: una parte del cuerpo que depende del instante del onset en la pista → la misma canción da los
//     mismos impactos, también después de un seek (no depende de cuántos disparos llevamos).
//   - Destellos: como mucho 3 por segundo (fotosensibilidad); por encima, el láser dispara sin destello.
//     Con movimiento reducido, ninguno.
//   - Trazadoras (decorativas): hasta 10 por segundo, proporcionales a la energía.

/** Partes que se pueden golpear (las resuelve the-eternal.js con partPosition). */
export const HIT_PARTS = ['head', 'body', 'upperL', 'upperR', 'lowerL', 'lowerR', 'tentacle'];
/** Límite de destellos (Designed, por seguridad): 3 por cada segundo. */
export const MAX_FLASHES_PER_S = 3;
/** Trazadoras por segundo con energía plena (Designed). */
const MAX_TRACERS_PER_S = 10;
/** Un onset es el frame en que beatPulse llega a 1 (el host lo pone a 1 y lo baja en 0,2 s). */
const ONSET_LEVEL = 0.99;

/**
 * Parte golpeada por el onset que ocurre en `trackTime` (segundos de pista). El instante se redondea a
 * 50 ms y se mezcla con un hash entero (xorshift multiplicativo): parece aleatorio, pero es repetible.
 */
export function partForOnset(trackTime) {
  let h = Math.round((Number.isFinite(trackTime) ? trackTime : 0) * 20) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return HIT_PARTS[(h >>> 0) % HIT_PARTS.length];
}

export function createFiring() {
  let previousPulse = 0;
  let clock = 0; // segundos de pantalla acumulados (para la ventana de destellos)
  let flashTimes = [];
  let tracerBudget = 0;

  return {
    /**
     * onsetPulse: beatPulse del host (0..1); energy: energía con la ganancia de entrada (0..1);
     * time: segundos de pista; active: modo nave + música sonando. Devuelve { lasers: [{ part, flash }], tracers, onset }
     * (onset: este frame es un onset; lo usa también el contraataque de A3, misma regla).
     */
    update({ onsetPulse, energy, time, delta, active, reducedMotion }) {
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      const pulse = Number.isFinite(onsetPulse) ? onsetPulse : 0;
      clock += dt;
      const onset = pulse >= ONSET_LEVEL && previousPulse < ONSET_LEVEL;
      previousPulse = pulse;
      if (!active) { tracerBudget = 0; return { lasers: [], tracers: 0, onset }; }

      const lasers = [];
      if (onset && Number.isFinite(time)) {
        flashTimes = flashTimes.filter((t) => clock - t < 1 - 1e-9);
        const flash = !reducedMotion && flashTimes.length < MAX_FLASHES_PER_S;
        if (flash) flashTimes.push(clock);
        lasers.push({ part: partForOnset(time), flash });
      }
      const level = Number.isFinite(energy) ? Math.min(Math.max(energy, 0), 1) : 0;
      tracerBudget += MAX_TRACERS_PER_S * level * dt;
      const tracers = Math.floor(tracerBudget + 1e-9);
      tracerBudget -= tracers;
      return { lasers, tracers, onset };
    },
  };
}
