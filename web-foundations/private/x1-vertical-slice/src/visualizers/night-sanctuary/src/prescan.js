// Whole-song pre-scan, browser part only: fetch and decode the file and mix it to mono on the
// page (decodeAudioData has no worker version), then hand the samples to a worker that runs
// the Rust scan (rust/src/prescan.rs) in its own instance of the kernel, so the frame loop
// never waits for it. Rust does every bit of analysis; the page gets the SONG values and the
// cue timeline (rust/src/cues.rs: intensity, mid and high curves, bass attacks) back.
export const PRESCAN_EXPORTS = ['prescan_new', 'prescan_free', 'prescan_input', 'prescan_push', 'prescan_finish',
  'prescan_cues', 'prescan_cues_len', 'signal_song_input', 'signal_song', 'signal_cues_input', 'signal_cues'];
// Mirrors SONG in rust/src/prescan.rs.
export const SONG = ['bassFloor', 'bassGain', 'midFloor', 'midGain', 'highFloor', 'highGain', 'lightning',
  'period', 'offset', 'fit', 'downbeatConfidence', 'onsets', 'frames', 'scanGain'];
const SLICE = 65536;
// Report progress every this many slices (about 22 s of 48 kHz audio).
const PROGRESS_SLICES = 16;
// Decode at the usual output rate; the scan takes any rate (its bands are in Hz).
const RATE = 48000;
// Memory budget: longer songs are not decoded (live tracking only). 15 min of 48 kHz stereo is
// ~350 MB decoded plus ~170 MB for the mono copy, the peak the page holds for one scan.
export const MAX_SCAN_SECONDS = 15 * 60;
// How long the scan waits for the audio element's metadata, and for the whole scan (fetch,
// decode, Rust): a stalled download must not hang Play. A 15-minute song scans in seconds.
export const METADATA_MS = 20000;
export const SCAN_MS = 90000;

/**
 * Run the Rust scan over mono `samples` in `kernel` (synchronous: call it in a worker or a
 * tool). Returns copies of the SONG values and the cue timeline ({ values, cues }, both
 * Float32Array); the Rust scan is freed.
 */
export function runScan(kernel, { samples, sampleRate, gain, storm, release }, onProgress = () => {}) {
  const pointer = kernel.prescan_new(sampleRate, samples.length / sampleRate, gain);
  if (!pointer) throw Error('unsupported sample rate');
  try {
    for (let start = 0, slices = 0; start < samples.length; start += SLICE, slices++) {
      const slice = samples.subarray(start, start + SLICE);
      // A fresh view each slice, made after the call: memory grows as the scan stores frames.
      const input = kernel.prescan_input(pointer);
      new Float32Array(kernel.memory.buffer, input, SLICE).set(slice);
      kernel.prescan_push(pointer, slice.length);
      if (slices % PROGRESS_SLICES === 0) onProgress(start / samples.length);
    }
    const at = kernel.prescan_finish(pointer, storm, release);
    // Read after finish (it may grow memory), each view made right before its copy.
    const values = Float32Array.from(new Float32Array(kernel.memory.buffer, at, SONG.length));
    const cues = Float32Array.from(new Float32Array(kernel.memory.buffer, kernel.prescan_cues(pointer), kernel.prescan_cues_len(pointer)));
    return { values, cues };
  } finally {
    kernel.prescan_free(pointer);
  }
}

/** SONG values as an object, for diagnostics and the evidence tools. */
export const songObject = (values) => Object.fromEntries(SONG.map((name, i) => [name, values[i]]));

/**
 * Scan the song at `url` as heard at `gain`, with the compiled kernel `module`; `duration`
 * resolves to its length in seconds (from the audio element). Resolves to { values, cues }
 * (Float32Arrays, see runScan). Rejects for a song over MAX_SCAN_SECONDS (before fetching it), if its
 * metadata does not arrive within `metadataMs`, if the file cannot be fetched or decoded, if
 * the whole scan takes over `scanMs`, or when `abort` fires (a newer song); either stops the
 * download and the worker.
 */
export async function scanSong(module, url, { duration, gain, storm, release, abort: newer, metadataMs = METADATA_MS, scanMs = SCAN_MS, onProgress = () => {} }) {
  const abort = AbortSignal.any([newer, AbortSignal.timeout(scanMs)]);
  // Steps that cannot be cancelled themselves (decoding) still end the wait.
  const cancellable = (promise) => new Promise((resolve, reject) => {
    abort.addEventListener('abort', () => reject(abort.reason), { once: true });
    promise.then(resolve, reject);
    if (abort.aborted) reject(abort.reason);
  });
  let timer;
  const seconds = await new Promise((resolve, reject) => {
    duration.then(resolve, reject);
    abort.addEventListener('abort', () => reject(abort.reason), { once: true });
    timer = setTimeout(() => reject(Error('no duration')), metadataMs);
    abort.throwIfAborted();
  }).finally(() => clearTimeout(timer));
  if (seconds > MAX_SCAN_SECONDS) throw Error(`over ${MAX_SCAN_SECONDS / 60} minutes`);
  const response = await cancellable(fetch(url, { signal: abort }));
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  const audio = await cancellable(new OfflineAudioContext(1, 1, RATE).decodeAudioData(await cancellable(response.arrayBuffer())));
  abort.throwIfAborted();
  // Mono as the analyser hears it (Web Audio's "speakers" down-mix). For mono and stereo that
  // is the mean of the channels; other layouts (5.1 drops the LFE, weights the rest) are mixed
  // by the browser itself.
  let samples;
  if (audio.numberOfChannels <= 2) {
    samples = Float32Array.from(audio.getChannelData(0));
    if (audio.numberOfChannels === 2) {
      const right = audio.getChannelData(1);
      for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] + right[i]) / 2;
    }
  } else {
    const mix = new OfflineAudioContext(1, audio.length, audio.sampleRate);
    const source = new AudioBufferSourceNode(mix, { buffer: audio });
    source.connect(mix.destination);
    source.start();
    samples = Float32Array.from((await cancellable(mix.startRendering())).getChannelData(0));
  }
  const worker = new Worker(new URL('./prescan-worker.js', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      abort.addEventListener('abort', () => reject(abort.reason), { once: true });
      worker.onerror = (event) => reject(Error(event.message || 'scan worker failed'));
      worker.onmessage = ({ data }) => {
        if (data.progress !== undefined) onProgress(data.progress);
        else if (data.error) reject(Error(data.error));
        else resolve({ values: data.values, cues: data.cues });
      };
      // The samples move to the worker (transferred, not copied); the decoded audio is dropped.
      worker.postMessage({ module, samples, sampleRate: audio.sampleRate, gain, storm, release }, [samples.buffer]);
    });
  } finally {
    worker.terminate();
  }
}
