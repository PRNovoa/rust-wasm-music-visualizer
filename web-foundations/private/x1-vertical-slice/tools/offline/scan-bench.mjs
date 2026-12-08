// Paired scan benchmark (Task 12d Steps 5a-5c): the same deterministic mono buffers through two
// compiled kernels. Times the sample pushing (FFT, features, flux) and prescan_finish (levels,
// tension, beat grid) separately over warmed runs, and checks both give the same SONG values.
// Usage: node tools/offline/scan-bench.mjs <before.wasm> <after.wasm> [runs=5] [minutes=1,7,15]
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SONG } from '../../src/prescan.js';

const [beforePath, afterPath, runsArg = '5', minutesArg = '1,7,15'] = process.argv.slice(2);
const RATE = 48000, SLICE = 65536, GAIN = 0.7;
const runs = Number(runsArg), minutes = minutesArg.split(',').map(Number);

// The bundled Thais track, decoded once with ffmpeg to 48 kHz mono and repeated or cut to the
// requested length: real music with a beat grid, the same samples for both kernels.
const thais = (() => {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', fileURLToPath(new URL('../../public/audio/thais_theme_owls_v2.mp3', import.meta.url)),
    '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
})();
function song(seconds) {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < samples.length; i += thais.length) samples.set(thais.subarray(0, Math.min(thais.length, samples.length - i)), i);
  return samples;
}

async function kernel(path) {
  const bytes = readFileSync(path);
  const { instance } = await WebAssembly.instantiate(bytes);
  return { k: instance.exports, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

function scan(k, samples) {
  const t0 = performance.now();
  const p = k.prescan_new(RATE, samples.length / RATE, GAIN);
  for (let start = 0; start < samples.length; start += SLICE) {
    const slice = samples.subarray(start, start + SLICE);
    const input = k.prescan_input(p);
    new Float32Array(k.memory.buffer, input, SLICE).set(slice);
    k.prescan_push(p, slice.length);
  }
  const t1 = performance.now();
  const at = k.prescan_finish(p, 1, 0.22); // may grow memory: read the buffer after it
  const values = [...new Float32Array(k.memory.buffer, at, SONG.length)];
  const t2 = performance.now();
  k.prescan_free(p);
  return { push: t1 - t0, finish: t2 - t1, values };
}

const stats = (xs) => { const s = [...xs].sort((a, b) => a - b); return { median: +s[s.length >> 1].toFixed(1), min: +s[0].toFixed(1), max: +s.at(-1).toFixed(1) }; };
const kernels = { before: await kernel(beforePath), after: await kernel(afterPath) };
const report = { method: `Node ${process.version}, ${runs} runs per kernel after one warm-up, kernels alternated; ms of wall time on this machine's CPU`,
  kernels: Object.fromEntries(Object.entries(kernels).map(([n, v]) => [n, { bytes: v.bytes, sha256: v.sha256 }])), results: [] };
for (const m of minutes) {
  const samples = song(m * 60);
  const times = { before: { push: [], finish: [] }, after: { push: [], finish: [] } };
  const values = {};
  for (const name of ['before', 'after']) values[name] = scan(kernels[name].k, samples).values; // warm-up
  for (let r = 0; r < runs; r++) {
    for (const name of r % 2 ? ['after', 'before'] : ['before', 'after']) {
      const { push, finish } = scan(kernels[name].k, samples);
      times[name].push.push(push); times[name].finish.push(finish);
    }
  }
  // Relative to the larger magnitude; two exact zeros (or equal values) differ by 0.
  const diff = Math.max(...values.before.map((v, i) => { const w = values.after[i], scale = Math.max(Math.abs(v), Math.abs(w)); return v === w ? 0 : Math.abs(v - w) / scale; }));
  report.results.push({ minutes: m,
    before: { push: stats(times.before.push), finish: stats(times.before.finish) },
    after: { push: stats(times.after.push), finish: stats(times.after.finish) },
    maxRelativeSongDifference: diff, song: Object.fromEntries(SONG.map((n, i) => [n, [values.before[i], values.after[i]]])) });
}
console.log(JSON.stringify(report, null, 1));
