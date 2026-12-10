// Thin wrapper over the Rust `Signal`: exposes its analyser buffers in Wasm memory and reads
// one output array per frame. All signal maths and state live in Rust (rust/src/lib.rs).
export const SIGNAL_EXPORTS = ['memory', 'signal_new', 'signal_free', 'signal_waveform', 'signal_spectrum', 'signal_step', 'signal_reset'];
// Mirrors OUTPUT in rust/src/signal.rs.
export const OUTPUT = ['rms', 'bass', 'mid', 'high', 'cloth', 'glow', 'fireflies', 'fogDensity', 'strike',
  'tension', 'flash', 'onsets', 'fired', 'hover', 'strikeLight', 'moonbeam', 'emissive', 'fogCards', 'jumped',
  'tilt', 'sway', 'beatPeriod', 'tempoConfidence', 'beatPhase', 'downbeat', 'downbeatConfidence', 'floatPhase',
  'lightning', 'mistDrift', 'mistOpacity', 'intensity', 'atmosphere',
  // Titania's body light, the four pulse slots, the forest's wind, the cloth and flutter clocks
  // and the flare (rust/src/scene_effects.rs).
  'auraOpacity', 'windPhase', 'windStrength',
  'pulseRadius0', 'pulseRadius1', 'pulseRadius2', 'pulseRadius3',
  'pulseOpacity0', 'pulseOpacity1', 'pulseOpacity2', 'pulseOpacity3',
  'clothPhase', 'flutterPhase', 'flare',
  // Seconds the shown song position moved forward this step (the swarm's clock).
  'forward',
  // The pulses' ages and strengths (their plant kicks), the breath and the reduced-motion warmth.
  'pulseAge0', 'pulseAge1', 'pulseAge2', 'pulseAge3', 'pulseStrength0', 'pulseStrength1', 'pulseStrength2', 'pulseStrength3',
  'breathRadius', 'breathEnd', 'breathAge', 'breathStrength', 'warmRadius', 'warmLevel', 'reach', 'unfurl', 'gather'];
const WAVEFORM_LEN = 2048;
const SONG_LEN = 14; // SONG in rust/src/prescan.rs
const SPECTRUM_LEN = 1024;
const EVENT_LIMIT = 64;

// A bright release this frame: a flash, or a breath launched (a gesture; its age restarts).
// `last` is the previous frame's values (null after a reset).
export function released(values, last) {
  const launched = values.breathStrength > 0 && (!(last?.breathStrength > 0) || values.breathAge < last.breathAge);
  return Boolean(values.flash) || launched;
}

export function createSignal(exports) {
  const { memory } = exports;
  let pointer = exports.signal_new();
  const events = [];
  let buffer, waveform, spectrum, songInput;

  // Growing Wasm memory detaches every view, so re-create them whenever the buffer changes.
  function views() {
    if (buffer === memory.buffer) return;
    buffer = memory.buffer;
    waveform = new Float32Array(buffer, exports.signal_waveform(pointer), WAVEFORM_LEN);
    spectrum = new Float32Array(buffer, exports.signal_spectrum(pointer), SPECTRUM_LEN);
    songInput = new Float32Array(buffer, exports.signal_song_input(pointer), SONG_LEN);
  }
  function live() {
    if (!pointer) throw Error('Signal is disposed');
    views();
  }

  // `delta` is the raw frame interval in seconds; Rust caps it and detects media-time jumps.
  // `latency`: the browser's output latency (AudioContext.outputLatency), 0 if unknown; Rust
  // shows the music at the position being heard (signal.rs `presentation`).
  function step({ sampleRate, fftSize, time, delta, storm, release, reducedMotion, latency = 0 }) {
    live();
    const at = exports.signal_step(pointer, sampleRate, fftSize, time, delta, storm, release, reducedMotion ? 1 : 0, latency);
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

  // A scan's SONG values and cue timeline (null for none), with the analyser hearing the
  // recording at `gain`. Rust is told only when one changes, so the grid keeps its live
  // correction; it checks the values and the timeline itself (invalid: live analysis).
  let song = null, songCues = null, songGain = NaN;
  function useSong(values, cues, gain) {
    live();
    if (cues !== songCues) {
      songCues = cues;
      const at = exports.signal_cues_input(pointer, cues?.length ?? 0); // the one copy per song
      if (at && cues) {
        new Float32Array(memory.buffer, at, cues.length).set(cues);
        exports.signal_cues(pointer);
      }
      views(); // the timeline's allocation may have grown memory
    }
    if (values === song && gain === songGain) return;
    song = values; songGain = gain;
    if (values) songInput.set(values); else songInput.fill(0);
    exports.signal_song(pointer, gain);
  }

  return {
    get waveform() { live(); return waveform; },
    get spectrum() { live(); return spectrum; },
    step,
    useSong,
    reset() { live(); exports.signal_reset(pointer); events.length = 0; },
    events,
    dispose() {
      if (!pointer) return;
      exports.signal_free(pointer);
      pointer = 0;
    },
  };
}
