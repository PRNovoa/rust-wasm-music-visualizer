// Run the Rust onset detector and the template's BeatTracker over every synthetic scenario
// (known strike times) and print one JSON report. Usage: node tools/offline/benchmark.mjs
import { SCENARIOS } from './synth.mjs';
import { analyse } from './features.mjs';
import { evaluate, loadKernel, MATCH_WINDOW } from './evaluate.mjs';

const kernel = await loadKernel();
const scenarios = SCENARIOS.map(({ name, proves, allow, knownLimit, build }) => {
  const { samples, sampleRate, strikes } = build();
  return { name, proves, strikes: strikes.length, ...(allow && { allow }), ...(knownLimit && { knownLimit }), ...evaluate(analyse(samples, sampleRate), { strikes }, kernel) };
});
const total = (key) => Object.fromEntries(['hits', 'misses', 'falseTriggers'].map((field) =>
  [field, scenarios.reduce((sum, s) => sum + s[key][field], 0)]));
console.log(JSON.stringify({
  method: 'Synthetic songs with known strike times (tools/offline/synth.mjs), analysed by an offline AnalyserNode equivalent (fftSize 2048, Blackman, 60 frames/s), both detectors with the app defaults. A strike is a kick; pads, snares and hats are not.',
  matchWindowMs: MATCH_WINDOW * 1000,
  strikes: scenarios.reduce((sum, s) => sum + s.strikes, 0),
  totals: { detector: total('detector'), beatTracker: total('beatTracker') },
  scenarios,
}, null, 2));
