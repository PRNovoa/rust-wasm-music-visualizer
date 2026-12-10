// Whole-song pre-scan evidence: scan time, the grid on the tempo songs (known beats), and on
// Thais and WALT what the scan changes in playback (locked share, storm peak, lightning).
// Real songs are decoded with ffmpeg to 48 kHz mono; WALT comes from VITE_LOCAL_TRACK in
// .env.local and is skipped without it (it is never committed).
// Usage: node tools/offline/prescan.mjs > report.json (kept as `timeline` in
// docs/evidence/12c-timeline.json; the final audit's rerun is in docs/evidence/final-audit.md).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import { TEMPO_SONGS } from './synth.mjs';
import { analyse } from './analyser.mjs';
import { loadKernel } from './evaluate.mjs';
import { createSignal } from '../../src/signal.js';
import { runScan, songObject } from '../../src/prescan.js';

const GAIN = 0.7; // the app's default volume and its SCAN_GAIN
const LOCK = 0.4; // tempo confidence of a locked clock, as in float-sync.mjs
const round = (x, digits = 3) => Math.round(x * 10 ** digits) / 10 ** digits;

const kernel = await loadKernel();

function scan(samples, sampleRate) {
  const start = performance.now();
  const { values, cues } = runScan(kernel, { samples, sampleRate, gain: GAIN, storm: 1, release: 0.22 });
  return { values, cues, song: songObject(values), ms: performance.now() - start };
}

// Play the song through the Rust signal as the app does (the analyser hears the recording
// before the volume, at full scale), with or without the scan and its timeline.
function play(samples, sampleRate, values, song, cues = null) {
  const signal = createSignal(kernel);
  signal.useSong(values, cues, 1);
  let voiced = 0, locked = 0, onGrid = 0, maxTension = 0, bolts = 0, last = 0, accents = 0;
  for (const frame of analyse(samples, sampleRate)) {
    signal.waveform.set(frame.waveform);
    signal.spectrum.set(frame.spectrum);
    const v = signal.step({ ...frame, storm: 1, release: 0.22, reducedMotion: false });
    if (v.features.rms > 0) {
      voiced++;
      if (v.tempoConfidence >= LOCK) locked++;
      // The grid drives when the clock reports the grid's own period and the scan's fit.
      if (song?.period && v.beatPeriod === Math.fround(song.period) && v.tempoConfidence === Math.fround(song.fit)) onGrid++;
    }
    maxTension = Math.max(maxTension, v.tension);
    accents += v.flash;
    if (v.lightning > last && last < 0.05) bolts++;
    last = v.lightning;
  }
  signal.dispose();
  const share = (x) => round(x / Math.max(1, voiced), 2);
  const minutes = samples.length / sampleRate / 60;
  return { lockedShare: share(locked), ...(song ? { gridShare: share(onGrid) } : {}), maxTension: round(maxTension), bolts,
    flashesPerMinute: round(accents / minutes, 1), boltsPerMinute: round(bolts / minutes, 2) };
}

function measure(samples, sampleRate) {
  const { values, cues, song, ms } = scan(samples, sampleRate);
  const minutes = samples.length / sampleRate / 60;
  const result = {
    seconds: round(samples.length / sampleRate, 1),
    scanMsPerMinute: Math.round(ms / minutes),
    song: Object.fromEntries(Object.entries(song).map(([k, v]) => [k, round(v, 4)])),
    bpm: song.period ? round(60 / song.period, 1) : null,
    live: play(samples, sampleRate, null),
    withScan: play(samples, sampleRate, values, song, cues),
    timelineBytes: cues.byteLength,
  };
  return result;
}

function decode(path) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
}

const tempo = TEMPO_SONGS.map(({ name, bpm, build }) => {
  const { samples, sampleRate, downbeats } = build();
  const r = measure(samples, sampleRate);
  const period = 60 / bpm;
  // Distance of the grid's beat 0 from a true downbeat, wrapped to the nearest bar.
  const bar = 4 * period;
  const wrap = (x) => x - Math.round(x);
  const lag = r.song.period ? Math.abs(wrap((r.song.offset - downbeats[0]) / bar)) * bar : null;
  return { name, bpm, ...r, gridTempoErrorPct: r.song.period ? round(Math.abs(r.song.period / period - 1) * 100, 2) : null, downbeatLagMs: lag === null ? null : Math.round(lag * 1000) };
});

const real = [];
const thais = fileURLToPath(new URL('../../public/audio/thais_theme_owls_v2.mp3', import.meta.url));
real.push({ name: 'Thais Theme (Owls)', ...measure(decode(thais), 48000) });
const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
const walt = env.match(/^VITE_LOCAL_TRACK=(.+)$/m)?.[1]?.trim();
if (walt && existsSync(walt)) real.push({ name: 'We All Lift Together', ...measure(decode(walt), 48000) });

console.log(JSON.stringify({
  method: `Rust pre-scan (rust/src/prescan.rs) in Node over the compiled Wasm, at the app's default volume (${GAIN}). scanMsPerMinute: wall time of the whole scan per minute of audio on this machine's CPU. live/withScan: the song played at full scale (the app's analyser listens before the volume) through the offline AnalyserNode equivalent and the Rust signal, without the scan, and with its SONG values and cue timeline; flashesPerMinute = bass accents that flashed; boltsPerMinute = lightning bolts per minute; timelineBytes = the cue timeline's size; lockedShare = share of voiced frames with tempo confidence >= ${LOCK}; gridShare = share of voiced frames where the scan's grid drives the beat clock (live tracking took over the rest); bolts = lightning bolts over the song. Tempo songs have known beats: gridTempoErrorPct and downbeatLagMs compare the scan's grid with them.`,
  tempoSongs: tempo,
  realSongs: real,
}, null, 2));
