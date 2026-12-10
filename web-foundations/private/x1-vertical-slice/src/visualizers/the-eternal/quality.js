// Respaldo de rendimiento (A3, decisión 64). Solo lógica, sin DOM ni Three.js: entran los intervalos de frame
// (segundos) y sale el nivel de calidad. main.js lo aplica (pixel ratio, estrellas, chispas, trazadoras).
//   - Auto: mide el p95 del intervalo de frame en ventanas de QUALITY.windowSeconds. Si pasa del presupuesto
//     (33,3 ms, ~30 FPS a 1280×720, del CLAUDE.md), baja UN nivel. La primera ventana no cuenta (calentamiento:
//     compilar shaders, cargar el modelo). Nunca sube sola: así no oscila entre niveles.
//   - Forzado (High / Medium / Low): ignora la medición. Volver a Auto empieza de nuevo en High.
//
// createQuality() → { sample(seconds), setMode(mode), mode, level, settings, p95 }

/** Valores Designed de la medición. */
export const QUALITY = Object.freeze({ windowSeconds: 3, budgetMs: 33.3, maxSampleSeconds: 1 });

/** Niveles (Designed): pixel ratio máximo y fracción de estrellas y chispas que se dibujan. */
export const QUALITY_LEVELS = Object.freeze({
  high: Object.freeze({ pixelRatio: 1.5, stars: 1, sparks: 1, tracers: true }),
  medium: Object.freeze({ pixelRatio: 1, stars: 0.5, sparks: 0.5, tracers: true }),
  low: Object.freeze({ pixelRatio: 0.75, stars: 0.25, sparks: 0.25, tracers: false }),
});
const ORDER = ['high', 'medium', 'low'];
const MODES = new Set(['auto', ...ORDER]);

/** Percentil 95 (ms) de una lista de intervalos en segundos. */
function percentile95(samples) {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] * 1000;
}

export function createQuality() {
  let mode = 'auto';
  let level = 'high';
  let samples = [];
  let windowTime = 0;
  let warmedUp = false;
  let p95 = 0;

  return {
    get mode() { return mode; },
    get level() { return level; },
    get settings() { return QUALITY_LEVELS[level]; },
    /** p95 (ms) de la última ventana completa; 0 si todavía no hay ninguna. */
    get p95() { return p95; },
    /** Un intervalo de frame en segundos. Pausas largas (pestaña oculta) y valores no válidos no cuentan. */
    sample(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > QUALITY.maxSampleSeconds) return;
      samples.push(seconds);
      windowTime += seconds;
      if (windowTime < QUALITY.windowSeconds - 1e-9) return; // tolerancia: 60 × 0,05 da 2,9999… en coma flotante
      p95 = percentile95(samples);
      samples = [];
      windowTime = 0;
      if (!warmedUp) { warmedUp = true; return; }
      if (mode === 'auto' && p95 > QUALITY.budgetMs) level = ORDER[Math.min(ORDER.length - 1, ORDER.indexOf(level) + 1)];
    },
    /** 'auto', 'high', 'medium' o 'low' (Settings → Quality). Cualquier otro valor = 'auto'. */
    setMode(next) {
      mode = MODES.has(next) ? next : 'auto';
      level = mode === 'auto' ? 'high' : mode;
      samples = [];
      windowTime = 0;
      warmedUp = false;
    },
  };
}
