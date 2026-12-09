// Presets de movimiento de la criatura (paso 7, decisión 33): quedan Pulse, Arms y su combinación,
// elegibles en directo. Los tres comparten la misma base (clip del autor lento + offsets de huesos) y el
// aleteo de vuelo de los tentáculos. Las cuentas las hace MI kernel Rust: envelope (ataque/caída en
// segundos) y shape (umbral + curva no lineal); la ola de cada hueso, tentacle_wave (en the-eternal.js).
// Sin DOM ni Three.js: entra música (0..1) y BPM, salen canales (0..1) y la fase del aleteo.

/** Canales visuales que entiende the-eternal.js. Todos van de 0 (reposo) a 1 (máximo Designed). */
export const CHANNELS = ['wave', 'pulse', 'clap', 'stretch'];

/** Aleteo de vuelo (decisión 33): la energía, con caída lenta para que cada aleteo se termine. */
const FLIGHT = { feature: 'rms', channel: 'wave', attack: 0.2, release: 1.5, knee: 0.05, gamma: 1.1 };
const PULSE = { feature: 'rms', channel: 'pulse', attack: 0.02, release: 0.6, knee: 0.05, gamma: 1.3 };
const CLAP = { feature: 'onset', channel: 'clap', attack: 0.02, release: 0.25, knee: 0, gamma: 1 };
const STRETCH = { feature: 'rms', channel: 'stretch', attack: 0.15, release: 0.9, knee: 0.05, gamma: 1.2 };

/**
 * drives: { feature, channel, attack, release, knee, gamma }
 *   feature: rms (ya con la ganancia de entrada de main.js, 0..1)
 *            | onset (beatPulse del BeatTracker del host: 1 en cada onset de graves y cae en 0,2 s)
 *   attack / release: segundos de la envolvente; knee / gamma: curva de shape().
 */
export const PRESETS = [
  {
    key: 'pulse', label: 'Pulse',
    description: 'Energy gives quick pulses of size and light; the tentacles flap once every two beats.',
    perception: 'Energy that throbs while it flies (energy, not a detected beat)',
    drives: [PULSE, FLIGHT],
  },
  {
    key: 'arms', label: 'Arms',
    description: 'Each bass onset makes the upper arms clap; energy stretches all four arms; the tentacles flap.',
    perception: 'A creature clapping and reaching out while it flies',
    drives: [CLAP, STRETCH, FLIGHT],
  },
  {
    key: 'pulse-arms', label: 'Pulse + Arms',
    description: 'Both at once: pulses of size and light, claps on bass onsets, stretching arms and flapping tentacles.',
    perception: 'The whole creature dances and flies',
    drives: [PULSE, CLAP, STRETCH, FLIGHT],
  },
];

/** Preset con el que abre la página (decisión 33). */
export const DEFAULT_PRESET = 'pulse-arms';

/** Fundido entre presets: constante de tiempo 0,2 s (≈86 % a los 0,4 s), sin saltos (Designed). */
const FADE_S = 0.2;
/** Con movimiento reducido todos los canales quedan al 15 % como máximo (Designed). */
const REDUCED_MOTION_SCALE = 0.15;
/** Aleteo: 1 vuelta (2π) cada 2 golpes → π · BPM / 60 rad/s. Sin BPM válido, 0,4 vueltas/s (Designed). */
const TAU = Math.PI * 2;
const FALLBACK_TURNS_PER_S = 0.4;
const MIN_BPM = 40;
const MAX_BPM = 220;

/** Velocidad de la fase del aleteo en rad/s: el BPM del host si es válido (40–220), si no, el ritmo fijo. */
function flapRate(bpm) {
  return Number.isFinite(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM ? (Math.PI * bpm) / 60 : FALLBACK_TURNS_PER_S * TAU;
}

/** initialPreset: el que está elegido al arrancar; empieza con peso 1, sin fundido inicial. */
export function createPresetDriver(kernel, initialPreset = DEFAULT_PRESET) {
  const envelopes = new Map(PRESETS.map((p) => [p.key, p.drives.map(() => 0)]));
  const weights = new Map(PRESETS.map((p) => [p.key, p.key === initialPreset ? 1 : 0]));
  let phase = 0;

  return {
    /**
     * features: { rms, onset } en 0..1; preset: key activo; bpm: estimación del host (0 = desconocido).
     * Devuelve { wave, pulse, clap, stretch } en 0..1 y phase (rad, 0..2π) para tentacle_wave.
     */
    update({ features, delta, preset, reducedMotion, bpm }) {
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      // La fase se integra (no se calcula con el reloj): si el BPM cambia, sigue sin saltar.
      phase = (phase + flapRate(bpm) * dt) % TAU;
      const out = Object.fromEntries(CHANNELS.map((c) => [c, 0]));
      for (const { key, drives } of PRESETS) {
        // Todas las envolventes avanzan siempre: al cambiar de preset, el nuevo ya "está escuchando".
        const weight = kernel.envelope(weights.get(key), key === preset ? 1 : 0, delta, FADE_S, FADE_S);
        weights.set(key, weight);
        const state = envelopes.get(key);
        drives.forEach((drive, i) => {
          state[i] = kernel.envelope(state[i], features[drive.feature], delta, drive.attack, drive.release);
          out[drive.channel] += weight * kernel.shape(state[i], drive.knee, drive.gamma);
        });
      }
      const scale = reducedMotion ? REDUCED_MOTION_SCALE : 1;
      for (const c of CHANNELS) out[c] = Math.min(1, Math.max(0, out[c])) * scale;
      out.phase = phase;
      return out;
    },
    /** Seek o reinicio: la música se olvida (reposo) y el aleteo vuelve a empezar; el preset se mantiene. */
    reset() {
      for (const state of envelopes.values()) state.fill(0);
      phase = 0;
    },
  };
}
