// Run the tempo songs (tools/offline/synth.mjs) through the offline analyser and the Rust
// signal, and report how well Titania's float follows the beat: tempo error, lock time,
// float-low offsets from the nearest beat, the downbeat hit rate and the flash counts.
// Usage: node tools/offline/float-sync.mjs > docs/evidence/float-sync.json
import { TEMPO_SONGS } from './synth.mjs';
import { analyse } from './analyser.mjs';
import { loadKernel } from './evaluate.mjs';
import { createSignal } from '../../src/signal.js';

const LOW_WINDOW = 0.04; // a float low within ±40 ms of a beat counts as on the beat
const ms = (seconds) => Math.round(seconds * 10000) / 10;
const nearest = (times, t) => times.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), Infinity);

const kernel = await loadKernel();
const songs = TEMPO_SONGS.map(({ name, bpm, build }) => {
  const { samples, sampleRate, beats, downbeats } = build();
  const signal = createSignal(kernel);
  signal.useSong(null, null, 1); // as src/main.js without a scan: live features at the tuned gain
  const period = 60 / bpm;
  let lastPhase = 0, lock = null, adopted = null, values;
  const lows = [], flashes = [];
  for (const frame of analyse(samples, sampleRate)) {
    signal.waveform.set(frame.waveform);
    signal.spectrum.set(frame.spectrum);
    values = signal.step({ ...frame, storm: 1, release: 0.22, reducedMotion: false });
    const locked = Math.abs(values.beatPeriod / period - 1) < 0.03 && values.tempoConfidence >= 0.4;
    // Lock time: from the first beat of the final tempo to the moment it stays locked.
    if (!locked) lock = null; else lock ??= frame.time;
    if (values.downbeatConfidence > 0) adopted ??= frame.time;
    if (values.floatPhase < lastPhase - 0.5) lows.push(frame.time);
    lastPhase = values.floatPhase;
    if (values.flash) flashes.push(frame.time);
  }
  signal.dispose();
  const finalStart = beats.find((t) => Math.abs((nearest(beats, t + period) - t) / period - 1) < 0.01 && t >= (name.includes('change') ? 20 : 0));
  // Lows once settled: 8 s after the lock, and one cycle (<= 8 s) after the downbeat is
  // adopted, because the float glides to a new downbeat over a cycle instead of jumping.
  const from = Math.max(lock ?? Infinity, adopted === null ? -Infinity : adopted) + 8;
  const settled = lows.filter((t) => t > from);
  const offsets = settled.map((t) => t - nearest(beats, t)).sort((a, b) => a - b);
  const onDownbeat = settled.filter((t) => Math.abs(t - nearest(downbeats, t)) <= LOW_WINDOW).length;
  const perSecond = Math.max(0, ...flashes.map((t) => flashes.filter((x) => x >= t && x < t + 1).length));
  return {
    name,
    bpm,
    tempoErrorPct: Math.round(Math.abs(values.beatPeriod / period - 1) * 1000) / 10,
    lockSeconds: lock === null ? null : Math.round((lock - finalStart) * 100) / 100,
    downbeatAdoptedAt: adopted === null ? null : Math.round(adopted * 100) / 100,
    floatLows: settled.length,
    lowOffsetMs: offsets.length ? { median: ms(offsets[Math.floor(offsets.length / 2)]), worst: ms(Math.max(...offsets.map(Math.abs))) } : null,
    lowsOnBeat: offsets.filter((o) => Math.abs(o) <= LOW_WINDOW).length,
    downbeatHitRate: settled.length ? Math.round(onDownbeat / settled.length * 100) / 100 : null,
    flashes: flashes.length,
    maxFlashesPerSecond: perSecond,
  };
});
console.log(JSON.stringify({
  method: 'Synthetic songs with known beats and accented downbeats (TEMPO_SONGS in tools/offline/synth.mjs), analysed by the offline AnalyserNode equivalent (fftSize 2048, Blackman, 60 frames/s), Rust Signal with the app defaults. Locked = beat period within 3 % and tempo confidence >= 0.4. Float lows are counted from 8 s (one cycle at most) after both the lock and the downbeat adoption: the float glides to a new downbeat over a cycle on purpose.',
  lowWindowMs: LOW_WINDOW * 1000,
  songs,
}, null, 2));
