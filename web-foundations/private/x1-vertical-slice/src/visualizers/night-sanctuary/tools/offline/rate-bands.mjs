// F6 of the final audit: does a song scanned at one sample rate and played at another give the
// same band levels? Reads one song decoded twice (mono WAV at 44.1 and 48 kHz), runs the offline
// analyser, and prints the 10th, 50th and 98th percentile of each band and the 44.1/48 ratios.
// Usage: node tools/offline/rate-bands.mjs song-44100.wav song-48000.wav
//   (decode with: ffmpeg -i song.mp3 -ac 1 -ar 44100 -c:a pcm_s16le song-44100.wav)
import { readFileSync } from 'node:fs';
import { readWav, analyse } from './analyser.mjs';

const BANDS = [[35, 250], [250, 2000], [2000, 10000]];
// The band level as features.rs reads it: power summed over the band's bins, then scaled.
const band = (spec, hz, lo, hi) => {
  const a = Math.max(1, Math.ceil(lo / hz)), b = Math.min(spec.length - 1, Math.floor(hi / hz));
  let s = 0;
  for (let k = a; k <= b; k++) s += 10 ** (Math.min(0, spec[k]) / 10);
  return Math.min(1, Math.sqrt(s) * 2);
};
const quantile = (v, p) => [...v].sort((x, y) => x - y)[Math.round((v.length - 1) * p)];

const levels = process.argv.slice(2, 4).map((path) => {
  const { samples, sampleRate } = readWav(readFileSync(path));
  const bands = BANDS.map(() => []);
  for (const f of analyse(samples, sampleRate)) BANDS.forEach(([lo, hi], i) => bands[i].push(band(f.spectrum, sampleRate / 2048, lo, hi)));
  return { sampleRate, percentiles: bands.map((v) => [0.1, 0.5, 0.98].map((p) => quantile(v, p))) };
});
// Ratios from the exact percentiles; both are rounded only for the report.
const ratios = Object.fromEntries(['bass', 'mid', 'high'].map((name, i) =>
  [name, levels[0].percentiles[i].map((x, j) => +(x / levels[1].percentiles[i][j]).toFixed(3))]));
for (const l of levels) l.percentiles = l.percentiles.map((band) => band.map((x) => +x.toFixed(4)));
console.log(JSON.stringify({ percentiles: [10, 50, 98], levels, ratios }, null, 2));
