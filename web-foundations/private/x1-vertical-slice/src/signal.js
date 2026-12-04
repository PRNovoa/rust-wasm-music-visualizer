// Thin wrapper over the Rust `Signal`: exposes its analyser buffers in Wasm memory and reads
// one output array per frame. All signal maths and state live in Rust (rust/src/lib.rs).
export const SIGNAL_EXPORTS = ['memory', 'signal_new', 'signal_free', 'signal_waveform', 'signal_spectrum', 'signal_step', 'signal_reset'];
// Mirrors OUTPUT in rust/src/signal.rs.
const OUTPUT = ['rms', 'bass', 'mid', 'high', 'cloth', 'glow', 'fireflies', 'fogDensity', 'strike',
  'tension', 'flash', 'onsets', 'fired', 'hover', 'strikeLight', 'moonbeam', 'emissive', 'fogCards', 'jumped',
  'tilt', 'sway', 'beatPeriod', 'tempoConfidence', 'beatPhase', 'downbeat', 'downbeatConfidence', 'floatPhase',
  'lightning', 'mistDrift', 'mistOpacity'];
const WAVEFORM_LEN = 2048;
const SPECTRUM_LEN = 1024;
const EVENT_LIMIT = 64;

export function createSignal(exports) {
  const { memory } = exports;
  let pointer = exports.signal_new();
  const events = [];
  let buffer, waveform, spectrum;

  // Growing Wasm memory detaches every view, so re-create them whenever the buffer changes.
  function views() {
    if (buffer === memory.buffer) return;
    buffer = memory.buffer;
    waveform = new Float32Array(buffer, exports.signal_waveform(pointer), WAVEFORM_LEN);
    spectrum = new Float32Array(buffer, exports.signal_spectrum(pointer), SPECTRUM_LEN);
  }
  function live() {
    if (!pointer) throw Error('Signal is disposed');
    views();
  }

  // `delta` is the raw frame interval in seconds; Rust caps it and detects media-time jumps.
  function step({ sampleRate, fftSize, time, delta, storm, release, reducedMotion }) {
    live();
    const at = exports.signal_step(pointer, sampleRate, fftSize, time, delta, storm, release, reducedMotion ? 1 : 0);
    const out = new Float32Array(memory.buffer, at, OUTPUT.length);
    const values = Object.fromEntries(OUTPUT.map((name, i) => [name, out[i]]));
    if (values.jumped) events.length = 0; // Rust reset itself on a loop wrap or seek
    if (values.fired) {
      events.push({ mediaTime: Number.isFinite(time) ? time : 0 });
      if (events.length > EVENT_LIMIT) events.shift();
    }
    const { rms, bass, mid, high, fired, ...rest } = values;
    return { ...rest, features: { rms, bass, mid, high } };
  }

  return {
    get waveform() { live(); return waveform; },
    get spectrum() { live(); return spectrum; },
    step,
    reset() { live(); exports.signal_reset(pointer); events.length = 0; },
    events,
    dispose() {
      if (!pointer) return;
      exports.signal_free(pointer);
      pointer = 0;
    },
  };
}
