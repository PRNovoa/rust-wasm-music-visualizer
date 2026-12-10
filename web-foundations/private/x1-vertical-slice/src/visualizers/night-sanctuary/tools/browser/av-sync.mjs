// Audio-to-visual timing on the real renderer (Task 12c Step 4c). Plays a click track with
// kicks at known media times (off the 60 Hz grid) in headless Chromium on the GPU, with the
// test-only per-frame trace (?test&trace=1), and reports for every kick:
// - visual: media time of the frame that decided its accent minus the kick time (the trace is
//   recorded before render(): cue dispatch, not the image on screen, which comes about one
//   frame later);
// - live: media time of the first frame whose live analyser bass rose minus the kick time
//   (where audio.currentTime stands against the audio the Web Audio graph is processing);
// - output: the browser's own output-latency estimates (outputLatency + baseLatency, and
//   AudioContext.getOutputTimestamp: the graph's time minus the time leaving for the device).
// The headless browser runs with --mute-audio: nothing reaches a speaker, so acoustic latency
// (driver, Bluetooth, speaker) is not measured; the output numbers are the browser's estimates.
// Usage: node tools/browser/av-sync.mjs <url>   (a running preview or dev server)
//   GPU=nvidia (default) reaches an NVIDIA PRIME GPU on Linux; GPU=default the browser's own.
import { chromium } from '@playwright/test';

const [url = 'http://127.0.0.1:5180/'] = process.argv.slice(2);
const RATE = 48000, SECONDS = 14;
export const KICKS = Array.from({ length: 24 }, (_, k) => 1.5 + 0.5 * k + ((k * 0.0071) % (1 / 60)));

function clickTrack() {
  const n = RATE * SECONDS, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = 0.02 * Math.sin(2 * Math.PI * 440 * i / RATE);
  for (const t of KICKS) {
    const start = Math.round(t * RATE);
    for (let i = 0; i < 0.06 * RATE; i++) samples[start + i] += 0.8 * Math.exp(-i / RATE / 0.02) * Math.sin(2 * Math.PI * 80 * i / RATE);
  }
  samples.forEach((v, i) => wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return { name: 'clicks.wav', mimeType: 'audio/wav', buffer: wav };
}

const stats = (xs) => {
  const s = [...xs].filter(Number.isFinite).sort((a, b) => a - b);
  const ms = (x) => Math.round(x * 10000) / 10;
  return s.length ? { n: s.length, medianMs: ms(s[s.length >> 1]), minMs: ms(s[0]), maxMs: ms(s.at(-1)) } : { n: 0 };
};

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  env: { ...process.env, ...(process.env.GPU === 'default' ? {} : { __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia' }) },
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const d = () => page.evaluate(() => window.orreryTest());
await page.goto(`${url}?test&track=fixture&trace=1`);
await page.waitForFunction(() => window.orreryTest?.().modelState === 'ready', null, { timeout: 90000 });
await page.locator('#file').setInputFiles(clickTrack());
await page.waitForFunction(() => window.orreryTest().duration > 13 && window.orreryTest().scan === 'done', null, { timeout: 60000 });
await page.evaluate(() => window.orreryTrace());
await page.locator('#play').click();
await page.waitForFunction(() => window.orreryTest().time > 13.8 || window.orreryTest().state === 'ended', null, { timeout: 60000, polling: 200 });
const rows = await page.evaluate(() => window.orreryTrace());
const info = await d();
await browser.close();

const [NOW, MEDIA, ONSETS, , BASS, CTX, OUT_CTX, OUT_PERF, OUT_LAT, BASE_LAT, CALL] = [...Array(11).keys()];
const pad = [...rows].filter((r) => r[MEDIA] > 0.3 && r[MEDIA] < 1.3).map((r) => r[BASS]).sort((a, b) => a - b);
const quietBass = pad[pad.length >> 1] ?? 0;
const visual = [], live = [];
for (const t of KICKS) {
  const shown = rows.find((r, i) => i > 0 && r[ONSETS] > rows[i - 1][ONSETS] && r[MEDIA] >= t - 0.1);
  if (shown && shown[MEDIA] < t + 0.25) visual.push(shown[MEDIA] - t);
  const heard = rows.find((r) => r[MEDIA] >= t - 0.1 && r[BASS] > Math.max(0.05, 4 * quietBass));
  if (heard && heard[MEDIA] < t + 0.25) live.push(heard[MEDIA] - t);
}
const playing = rows.filter((r) => r[MEDIA] > 1 && r[MEDIA] < 13);
// The graph's time minus the context time leaving for the device at the moment of the call.
const output = playing.map((r) => r[CTX] - (r[OUT_CTX] + (r[CALL] - r[OUT_PERF]) / 1000));
const intervals = playing.slice(1).map((r, i) => (r[NOW] - playing[i][NOW]) / 1000);
const mediaMinusCtx = playing.map((r) => r[MEDIA] - r[CTX]);
console.log(JSON.stringify({
  method: 'tools/browser/av-sync.mjs: 24 kicks at known media times off the 60 Hz grid, headless Chromium with --mute-audio on the GPU below, 1920x1080, DPR 1. visual = media time of the frame that decided the accent of the kick (recorded before render(); drawing and display add about one more frame, not measured) minus the kick time; live = same for the first frame whose live analyser bass rose; output = browser output-latency estimates. Acoustic (driver/speaker) latency is not measured.',
  gpu: info.gpu, kicks: KICKS.length,
  visual: stats(visual), live: stats(live),
  output: {
    reportedOutputLatencyMs: Math.round((playing.at(-1)?.[OUT_LAT] ?? NaN) * 1e4) / 10,
    reportedBaseLatencyMs: Math.round((playing.at(-1)?.[BASE_LAT] ?? NaN) * 1e4) / 10,
    outputTimestamp: stats(output),
  },
  frameInterval: stats(intervals),
  // Frames slower than 50 ms (shader compiles, a busy GPU) and the media time the trace covers:
  // a missed kick is one whose accent fell in a stall (dropped as stale, cues.rs LATE).
  stalls: intervals.filter((x) => x > 0.05).length, stallMs: Math.round(intervals.filter((x) => x > 0.05).reduce((a, b) => a + b, 0) * 1000),
  mediaCovered: [rows[0]?.[MEDIA], rows.at(-1)?.[MEDIA]].map((x) => Math.round(x * 100) / 100), frames: rows.length,
  missedKicks: KICKS.filter((t) => !rows.some((r, i) => i > 0 && r[ONSETS] > rows[i - 1][ONSETS] && Math.abs(r[MEDIA] - t) < 0.25)).map((t) => Math.round(t * 100) / 100),
  mediaMinusContextDrift: stats(mediaMinusCtx.map((x) => x - mediaMinusCtx[0])),
}, null, 2));
