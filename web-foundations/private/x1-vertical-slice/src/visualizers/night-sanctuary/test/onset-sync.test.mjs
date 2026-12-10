import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readWav, analyse } from '../tools/offline/analyser.mjs';
import { evaluate, loadKernel } from '../tools/offline/evaluate.mjs';

// 16-bit PCM stereo WAV, the format the tools read.
function encodeWav(mono, sampleRate) {
  const buffer = Buffer.alloc(44 + mono.length * 4);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + mono.length * 4, 4); buffer.write('WAVE', 8);
  buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * 4, 28); buffer.writeUInt16LE(4, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(mono.length * 4, 40);
  mono.forEach((value, i) => {
    const sample = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
    buffer.writeInt16LE(sample, 44 + i * 4);
    buffer.writeInt16LE(sample, 46 + i * 4);
  });
  return buffer;
}

function clickTrack({ seconds = 20, sampleRate = 44100, period = 0.5, burst = 0.1, hz = 80, gain = 0.5 } = {}) {
  const samples = new Float32Array(seconds * sampleRate);
  let seed = 427;
  const noise = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5) * 0.004;
  const starts = [];
  for (let start = 0.25; start < seconds - burst; start += period) starts.push(Number(start.toFixed(6)));
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    const into = (t - 0.25) % period;
    const inBurst = t >= 0.25 && into < burst;
    samples[i] = noise() + (inBurst ? gain * Math.sin(2 * Math.PI * hz * into) : 0);
  }
  return { wav: encodeWav(samples, sampleRate), starts };
}

test('WAV reader mixes 16-bit stereo to mono at the file sample rate', () => {
  const { wav } = clickTrack({ seconds: 1 });
  const { sampleRate, samples } = readWav(wav);
  assert.equal(sampleRate, 44100);
  assert.equal(samples.length, 44100);
  assert.throws(() => readWav(Buffer.from('not a wav file at all, sorry')), /WAV/);
  // A header with sample rate 0 or no channels is refused before anything is allocated.
  const zeroRate = Buffer.from(wav); zeroRate.writeUInt32LE(0, 24);
  assert.throws(() => readWav(zeroRate), /sample rate 0 Hz/);
  const noChannels = Buffer.from(wav); noChannels.writeUInt16LE(0, 22);
  assert.throws(() => readWav(noChannels), /no channels/);
  assert.throws(() => readWav(wav.subarray(0, 30)), /truncated/);
});

test('click track: every click detected once within one frame', async () => {
  const { wav, starts } = clickTrack();
  const { sampleRate, samples } = readWav(wav);
  const frames = analyse(samples, sampleRate);
  const report = evaluate(frames, { strikes: starts }, await loadKernel());
  assert.equal(report.detector.misses, 0, JSON.stringify(report.detector));
  assert.equal(report.detector.falseTriggers, 0, JSON.stringify(report.detector));
  assert.ok(report.detector.maxOffsetMs <= 1000 / 60 + 1, JSON.stringify(report.detector));
  assert.equal(report.detector.hits, starts.length);
  assert.ok('hits' in report.beatTracker && 'medianOffsetMs' in report.beatTracker);
});

// The recording level reaches the analyser unchanged (it sits before the volume): very quiet
// and clipped recordings must still give one detection per click.
for (const [label, gain] of [['5% gain', 0.025], ['clipping', 4]]) {
  test(`click track at ${label}: every click detected once, within two frames`, async () => {
    const { wav, starts } = clickTrack({ gain });
    const { sampleRate, samples } = readWav(wav);
    const { detector } = evaluate(analyse(samples, sampleRate), { strikes: starts }, await loadKernel());
    assert.equal(detector.misses, 0, JSON.stringify(detector));
    assert.equal(detector.falseTriggers, 0, JSON.stringify(detector));
    assert.ok(detector.maxOffsetMs <= 2000 / 60 + 1, JSON.stringify(detector));
  });
}

// 8 bursts/s: the old peak rule caught every burst only on an exact 60 fps grid (59 fps: 59/78).
test('click track at 8 bursts/s: every burst detected at 50 to 61 fps', async () => {
  const { wav, starts } = clickTrack({ seconds: 10, period: 0.125, burst: 0.02 });
  const { sampleRate, samples } = readWav(wav);
  const kernel = await loadKernel();
  for (const fps of [50, 55, 59, 60, 61]) {
    const frames = analyse(samples, sampleRate, { fps });
    const { detector } = evaluate(frames, { strikes: starts }, kernel);
    assert.equal(detector.misses, 0, `${fps} fps: ${JSON.stringify(detector)}`);
    assert.equal(detector.falseTriggers, 0, `${fps} fps: ${JSON.stringify(detector)}`);
  }
});

// Synthetic songs with known strike times: kicks are the strikes; pads, snares and hats are not.
import { SCENARIOS } from '../tools/offline/synth.mjs';

for (const scenario of SCENARIOS) {
  test(`scenario "${scenario.name}": Rust detector finds the kicks and ignores the rest`, async (t) => {
    const { samples, sampleRate, strikes } = scenario.build();
    const { detector } = evaluate(analyse(samples, sampleRate), { strikes }, await loadKernel());
    const detail = JSON.stringify(detector);
    // The only allowances are named and explained in synth.mjs; anything beyond them fails.
    assert.ok(detector.misses <= (scenario.allow?.misses ?? 0), `misses: ${detail}`);
    // A known limit is reported, not hidden: every kick must still be found.
    if (scenario.knownLimit) return t.diagnostic(`known limit, ${detector.falseTriggers} false triggers: ${scenario.knownLimit}`);
    assert.ok(detector.falseTriggers <= (scenario.allow?.falseTriggers ?? 0), `false triggers: ${detail}`);
    assert.ok(detector.medianOffsetMs <= 2000 / 60, `latency: ${detail}`);
  });
}
