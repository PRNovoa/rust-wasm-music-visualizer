// Compare the Rust onset detector and the template's BeatTracker against annotated strikes.
// Usage: node tools/offline/evaluate.mjs <track.wav> <annotations.json>
// Annotations validate only; they never drive the visuals.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createSignal } from '../../src/signal.js';
import { BeatTracker } from '../../src/rhythm.js';
import { readWav, analyse } from './analyser.mjs';

export const MATCH_WINDOW = 0.07;

export async function loadKernel(url = new URL('../../public/wasm/visualizer_kernel.wasm', import.meta.url)) {
  return (await WebAssembly.instantiate(await readFile(url))).instance.exports;
}

/** Media times at which each detector fires, frame by frame, with the app's defaults.
 *  BeatTracker reads the features Rust extracted from the same frame. */
export function detect(frames, kernel) {
  const signal = createSignal(kernel);
  signal.useSong(null, null, 1); // as src/main.js without a scan: live features at the tuned gain
  const tracker = new BeatTracker();
  const detector = [], beatTracker = [];
  let onsets = 0;
  for (const { time, delta, sampleRate, fftSize, waveform, spectrum } of frames) {
    signal.waveform.set(waveform);
    signal.spectrum.set(spectrum);
    const values = signal.step({ sampleRate, fftSize, time, delta, storm: 1, release: 0.22, reducedMotion: false });
    if (values.onsets > onsets) detector.push(time);
    onsets = values.onsets;
    if (tracker.update({ ...values.features, time, delta }).beatPulse === 1) beatTracker.push(time);
  }
  signal.dispose();
  return { detector, beatTracker };
}

const ms = (seconds) => Math.round(seconds * 10000) / 10;

/** Greedy nearest match within ±MATCH_WINDOW, counted only inside the annotated range. */
export function score(detections, strikes, { start = -Infinity, end = Infinity } = {}) {
  const pool = detections.filter((t) => t >= start - MATCH_WINDOW && t <= end + MATCH_WINDOW);
  const used = new Set();
  const offsets = [];
  for (const strike of [...strikes].sort((a, b) => a - b)) {
    let best = -1;
    for (let i = 0; i < pool.length; i++) {
      if (used.has(i) || Math.abs(pool[i] - strike) > MATCH_WINDOW) continue;
      if (best < 0 || Math.abs(pool[i] - strike) < Math.abs(pool[best] - strike)) best = i;
    }
    if (best >= 0) { used.add(best); offsets.push(pool[best] - strike); }
  }
  const sorted = [...offsets].sort((a, b) => a - b);
  return {
    hits: offsets.length,
    misses: strikes.length - offsets.length,
    falseTriggers: pool.length - offsets.length,
    medianOffsetMs: sorted.length ? ms(sorted[Math.floor(sorted.length / 2)]) : null,
    maxOffsetMs: sorted.length ? ms(Math.max(...sorted.map(Math.abs))) : null,
  };
}

export function evaluate(frames, annotations, kernel) {
  const found = detect(frames, kernel);
  const range = { start: annotations.start, end: annotations.end };
  return {
    detector: score(found.detector, annotations.strikes, range),
    beatTracker: score(found.beatTracker, annotations.strikes, range),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [wavPath, annotationPath] = process.argv.slice(2);
  if (!wavPath || !annotationPath) {
    console.error('Usage: node tools/offline/evaluate.mjs <track.wav> <annotations.json>');
    process.exit(2);
  }
  const annotations = JSON.parse(await readFile(annotationPath, 'utf8'));
  const { sampleRate, samples } = readWav(await readFile(wavPath));
  const report = evaluate(analyse(samples, sampleRate), annotations, await loadKernel());
  console.log(JSON.stringify({ annotations: annotationPath, strikes: annotations.strikes.length, start: annotations.start, end: annotations.end, matchWindowMs: MATCH_WINDOW * 1000, ...report }, null, 2));
}
