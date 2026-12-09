// Presets de movimiento de la criatura (paso 6, decisiones 6 y 10). Es una prueba: cuando el usuario elija
// uno, se borran los demás de esta tabla.
// Todos comparten la misma base (clip del autor lento + offsets de huesos) y solo se diferencian en qué
// característica mueve qué canal, con qué envolvente y con qué curva. Las cuentas las hace MI kernel Rust:
// envelope (ataque/caída en segundos) y shape (umbral + curva no lineal).
// Sin DOM ni Three.js: entra música (0..1), salen canales (0..1). the-eternal.js convierte canales en huesos.

/** Canales visuales que entiende the-eternal.js. Todos van de 0 (reposo) a 1 (máximo Designed). */
export const CHANNELS = ['breathe', 'wave', 'pulse', 'sway', 'turn', 'clap', 'stretch'];

/**
 * drives: { feature, channel, attack, release, knee, gamma }
 *   feature: rms | bass | mid | high (ya con la ganancia de entrada de main.js, 0..1)
 *            | onset (beatPulse del BeatTracker del host: 1 en cada onset de graves y cae en 0,2 s)
 *   attack / release: segundos de la envolvente; knee / gamma: curva de shape().
 */
export const PRESETS = [
  {
    key: 'breath', label: 'Breath',
    description: 'Bass swells and tilts the whole body slowly.',
    perception: 'A heavy being breathing',
    drives: [{ feature: 'bass', channel: 'breathe', attack: 0.12, release: 1, knee: 0.05, gamma: 1.1 }],
  },
  {
    key: 'ripple', label: 'Ripple',
    description: 'Highs send a wave from the body to the tentacle tips.',
    perception: 'Lightness, a shiver',
    drives: [{ feature: 'high', channel: 'wave', attack: 0.03, release: 0.5, knee: 0.03, gamma: 1.2 }],
  },
  {
    key: 'pulse', label: 'Pulse',
    description: 'Energy gives quick pulses of size and light (fast attack, slow release).',
    perception: 'Energy that throbs (energy, not a detected beat)',
    drives: [{ feature: 'rms', channel: 'pulse', attack: 0.02, release: 0.6, knee: 0.05, gamma: 1.3 }],
  },
  {
    key: 'sway', label: 'Sway',
    description: 'Bass rocks the body side to side, mids turn the head, rings counter-rotate.',
    perception: 'A slow dance',
    drives: [
      { feature: 'bass', channel: 'sway', attack: 0.1, release: 0.8, knee: 0.05, gamma: 1.1 },
      { feature: 'mid', channel: 'turn', attack: 0.1, release: 0.8, knee: 0.05, gamma: 1.1 },
    ],
  },
  {
    key: 'arms', label: 'Arms',
    description: 'Each bass onset makes the upper arms clap; energy stretches all four arms at once.',
    perception: 'A creature clapping and reaching out',
    drives: [
      { feature: 'onset', channel: 'clap', attack: 0.02, release: 0.25, knee: 0, gamma: 1 },
      { feature: 'rms', channel: 'stretch', attack: 0.15, release: 0.9, knee: 0.05, gamma: 1.2 },
    ],
  },
];

/** Fundido entre presets: constante de tiempo 0,2 s (≈86 % a los 0,4 s), sin saltos (Designed). */
const FADE_S = 0.2;
/** Con movimiento reducido todos los canales quedan al 15 % como máximo (Designed). */
const REDUCED_MOTION_SCALE = 0.15;

/** initialPreset: el que está elegido al arrancar; empieza con peso 1, sin fundido inicial. */
export function createPresetDriver(kernel, initialPreset = PRESETS[0].key) {
  const envelopes = new Map(PRESETS.map((p) => [p.key, p.drives.map(() => 0)]));
  const weights = new Map(PRESETS.map((p) => [p.key, p.key === initialPreset ? 1 : 0]));

  return {
    /** features: { rms, bass, mid, high } en 0..1; preset: key activo. Devuelve { breathe, wave, … } en 0..1. */
    update({ features, delta, preset, reducedMotion }) {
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
      return out;
    },
    /** Seek o reinicio: la música se olvida (reposo); el preset elegido se mantiene sin fundido. */
    reset() {
      for (const state of envelopes.values()) state.fill(0);
    },
  };
}
