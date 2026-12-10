// Full-scene frame timing on a real GPU (Task 12d Steps 4 and 8). Headless Chromium at
// 1920x1080, DPR 1, the authored scene with the real models; per song: load phases, then
// RUNS warmed samples of SECONDS each (requestAnimationFrame intervals, draw calls, triangles).
// Headless Chromium caps rAF near 60 Hz: 60 fps means "holds 60", not the GPU's maximum.
// Usage: node tools/perf-baseline.mjs <url> [walt.wav] > report.json
//   GPU=nvidia (default) reaches an NVIDIA PRIME GPU on Linux; GPU=default uses the browser's.
//   RUNS (3) and SECONDS (60) shorten a trial run. WALT is optional and only read locally.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [url = 'http://127.0.0.1:5180/', waltPath] = process.argv.slice(2);
const RUNS = Number(process.env.RUNS ?? 3), SECONDS = Number(process.env.SECONDS ?? 60), WARMUP = 5;
const args = ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl', '--mute-audio'];
const env = process.env.GPU === 'default' ? {} : { __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia' };

// The 95 s acceptance fixture of the 12c captures: quiet pad, build, peak, silence.
function fixture() {
  const rate = 48000, n = rate * 95, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  const ramp = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  for (let i = 0; i < n; i++) {
    const t = i / rate, build = ramp(t, 20, 50);
    const pad = (0.07 + 0.08 * build) * (1 + 0.3 * Math.sin(2 * Math.PI * 0.1 * t))
      * (Math.sin(2 * Math.PI * 220 * t) + 0.7 * Math.sin(2 * Math.PI * 277.2 * t) + 0.5 * Math.sin(2 * Math.PI * 329.6 * t)) / 2.2;
    const beat = (t - 20) % 0.5, off = (t - 20.25) % 0.5;
    const kick = t >= 20 && beat < 0.15 ? (0.2 + 0.5 * build) * Math.sin(2 * Math.PI * 55 * beat) * Math.exp(-beat / 0.08) : 0;
    const hat = t >= 20.25 && off < 0.04 ? 0.12 * build * Math.sin(2 * Math.PI * 6000 * off) * Math.exp(-off / 0.01) : 0;
    const v = t < 80 ? pad + kick + hat : 0;
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2);
  }
  return { name: 'fixture.wav', mimeType: 'audio/wav', buffer: wav };
}

const songs = [
  { name: 'fixture (95 s, pad/build/peak/silence)', file: fixture(), from: 20 },
  { name: 'Thais Theme (bundled)', track: 'thais', from: 60 },
  ...(waltPath ? [{ name: 'We All Lift Together (local copy, not distributed)', file: { name: 'walt.wav', mimeType: 'audio/wav', buffer: readFileSync(waltPath) }, from: 60 }] : []),
];

const browser = await chromium.launch({ headless: true, args, env: { ...process.env, ...env } });
const report = {
  measuredAt: new Date().toISOString(), url, browser: browser.version(), args, env,
  viewport: { width: 1920, height: 1080, deviceScaleFactor: 1 }, runs: RUNS, seconds: SECONDS, warmupSeconds: WARMUP,
  // The checkout this script runs from: the url must serve a build of it, or these do not apply.
  commit: execFileSync('git', ['rev-parse', 'HEAD']).toString().trim(),
  dirtyTree: execFileSync('git', ['status', '--porcelain']).toString().trim() !== '',
  sourcesAre: 'files of the checkout running this script, not read from the served build',
  sources: Object.fromEntries(['rust/src/quality.rs', 'src/main.js', 'src/render.js', 'src/visualizers/night-sanctuary.js', 'public/wasm/visualizer_kernel.wasm']
    .map((f) => [f, createHash('sha256').update(readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)))).digest('hex')])),
  songs: [],
};
for (const song of songs) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now(), at = () => (Date.now() - t0) / 1000;
  await page.goto(`${url}?test&track=fixture`);
  await page.waitForFunction(() => window.orreryTest?.().ready, null, { timeout: 60000 });
  const phases = { kernelAndRenderer: at() };
  await page.waitForFunction(() => window.orreryTest().modelState !== 'loading', null, { timeout: 120000 });
  phases.models = at();
  await page.waitForFunction(() => window.orreryTest().reveal === 1, null, { timeout: 60000 });
  phases.revealDone = at();
  const first = await page.evaluate(() => window.orreryTest());
  if (song.track) await page.locator('#track').selectOption(song.track); else await page.locator('#file').setInputFiles(song.file);
  const t1 = Date.now();
  await page.waitForFunction(() => window.orreryTest().duration > 30 && window.orreryTest().scan === 'done', null, { timeout: 180000 });
  phases.songScan = (Date.now() - t1) / 1000;
  const scanMs = (await page.evaluate(() => window.orreryTest())).scanMs;
  const samples = [];
  for (let run = 0; run < RUNS; run++) {
    // The HUD is hidden while watching: seek through the slider by script.
    await page.locator('#progress').evaluate((el, from) => { el.value = String(from); el.dispatchEvent(new Event('input', { bubbles: true })); }, song.from);
    if (!(await page.evaluate(() => window.orreryTest().playing))) await page.locator('#play').click({ force: true });
    await page.mouse.move(5, 5); // the HUD fades, as when watching
    await page.waitForTimeout(WARMUP * 1000);
    samples.push(await page.evaluate((seconds) => new Promise((resolve) => {
      const intervals = [], calls = [], triangles = []; let previous; const end = performance.now() + seconds * 1000;
      function tick(now) {
        if (previous !== undefined) intervals.push(now - previous);
        previous = now;
        const d = window.orreryTest();
        calls.push(d.drawCalls); triangles.push(d.triangles);
        if (now < end) requestAnimationFrame(tick);
        else {
          const sorted = [...intervals].sort((a, b) => a - b), pick = (p) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2);
          const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
          resolve({ frames: intervals.length, meanFps: +(1000 / mean).toFixed(2), p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), max: +sorted.at(-1).toFixed(2),
            over20ms: intervals.filter((x) => x > 20).length, drawCalls: [Math.min(...calls), Math.max(...calls)], triangles: [Math.min(...triangles), Math.max(...triangles)],
            playing: d.playing, mediaTime: +d.time.toFixed(2), tension: +d.values.tension.toFixed(3) });
        }
      }
      requestAnimationFrame(tick);
    }), SECONDS));
  }
  report.songs.push({ song: song.name, gpu: first.gpu, software: first.software, modelState: first.modelState, phasesSeconds: phases, scanMs, samples, errors });
  await page.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
