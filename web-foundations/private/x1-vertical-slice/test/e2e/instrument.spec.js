import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

async function capture(page, name) {
  if (!process.env.CAPTURE_REVIEW) return;
  const directory = resolve('../../../.impeccable/review');
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: resolve(directory, name), fullPage: true });
}

// Synthetic, deterministic 48 kHz mono 16-bit WAV; sample(t) returns -1..1.
function wav(name, seconds, sample) {
  const rate = 48000, count = rate * seconds;
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) buffer.writeInt16LE(Math.round(sample(i / rate) * 32767), 44 + i * 2);
  return { name, mimeType: 'audio/wav', buffer };
}
// Bass, high tone, then silence.
const waveFile = () => wav('bass-high-silence.wav', 14, (t) => (t < 12 ? Math.sin(2 * Math.PI * (t < 6 ? 100 : 4500) * t) * 0.45 : 0));
// 20 ms 80 Hz bursts every `period` s from 0.25 s (30 ms and longer blur together at 8/s).
const clickFile = (seconds, period) => wav('clicks.wav', seconds, (t) => {
  const into = (t - 0.25) % period;
  return t >= 0.25 && into < 0.02 ? 0.5 * Math.sin(2 * Math.PI * 80 * into) : 0;
});
const diagnostic = (page) => page.evaluate(() => window.orreryTest());
// Most tests use the short test tone (?track=fixture); `query` adds test-only switches.
async function ready(page, query = '') {
  await page.goto(`?test&track=fixture${query}`);
  await expect(page.locator('#play')).toBeEnabled();
  await expect.poll(async () => (await diagnostic(page)).duration).toBeGreaterThan(0);
}
async function seek(page, value) {
  await page.locator('#progress').fill(String(value));
  await page.locator('#progress').dispatchEvent('input');
}
async function key(page, name, times = 1) {
  await page.locator('#scene').focus();
  for (let i = 0; i < times; i++) await page.keyboard.press(name);
}

test('fresh load, local audio, mapped response, volume, mute, seek, loop and all shortcuts', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await ready(page);
  expect((await diagnostic(page)).playing).toBe(false);
  await page.locator('#file').setInputFiles(waveFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(14);
  await expect(page.locator('#track')).toHaveValue('own');
  await key(page, 'Space');
  await expect.poll(async () => (await diagnostic(page)).features.bass).toBeGreaterThan(0.12);
  const loud = (await diagnostic(page)).features.rms;
  await capture(page, 'desktop-playing.png');
  await expect.poll(async () => (await diagnostic(page)).values.cloth).toBeGreaterThan(0.1);
  await key(page, 'ArrowDown', 10); // 0.7 → 0.2
  expect((await diagnostic(page)).gain).toBeCloseTo(0.2);
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(loud * 0.6);
  await key(page, 'ArrowUp');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.25);
  await key(page, 'm');
  expect((await diagnostic(page)).muted).toBe(true);
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(0.005);
  await expect.poll(async () => (await diagnostic(page)).graphGain).toBeLessThan(0.001);
  await key(page, 'm');
  await key(page, 'ArrowUp', 9);
  await seek(page, 7);
  await expect.poll(async () => (await diagnostic(page)).features.high).toBeGreaterThan(0.1);
  expect((await diagnostic(page)).features.bass).toBeLessThan(0.02);
  await key(page, 'Space');
  expect((await diagnostic(page)).playing).toBe(false);
  const pausedTime = (await diagnostic(page)).time;
  await key(page, 'ArrowLeft');
  expect((await diagnostic(page)).time).toBeCloseTo(Math.max(0, pausedTime - 5), 1);
  await key(page, 'ArrowRight');
  expect((await diagnostic(page)).time).toBeCloseTo(pausedTime, 1);
  await key(page, 'l');
  expect((await diagnostic(page)).loop).toBe(true);
  await seek(page, 13.6);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeLessThan(3);
  expect((await diagnostic(page)).playing).toBe(true);
  await key(page, '?');
  await expect(page.locator('#info')).toBeVisible();
  await page.keyboard.press('?');
  await expect(page.locator('#info')).toBeHidden();
  await expect(page.locator('#scene')).toBeFocused();
  await key(page, 'r');
  const reset = await diagnostic(page);
  expect(reset.playing).toBe(false); expect(reset.time).toBe(0);
  expect(reset.gain).toBe(0.7); expect(reset.loop).toBe(false); expect(reset.muted).toBe(false);
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(0.001);
  await expect.poll(async () => (await diagnostic(page)).fps).toBeGreaterThan(0);
  expect(reset.drawCalls).toBeLessThan(150);
  expect(errors).toEqual([]);
});

test('file replacement, invalid files, decode failure, rapid start/reset and ended state recover', async ({ page }) => {
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  const geometryCount = (await diagnostic(page)).geometries;
  await page.locator('#file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not audio') });
  await expect(page.locator('#status')).toContainText('non-empty audio');
  expect((await diagnostic(page)).playing).toBe(true);
  await page.locator('#file').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('broken header') });
  await expect(page.locator('#status')).toContainText('Cannot decode');
  await page.locator('#track').selectOption('thais');
  await expect(page.locator('#track')).toHaveValue('thais');
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  for (const invalid of [
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not audio') },
    { name: 'empty.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(0) },
  ]) {
    await page.locator('#file').setInputFiles(invalid);
    await expect(page.locator('#status')).toContainText('non-empty audio');
    await expect(page.locator('#track')).toHaveValue('thais');
    expect((await diagnostic(page)).playing).toBe(true);
  }
  for (let i = 0; i < 4; i++) {
    await page.locator('#file').setInputFiles(waveFile());
    await page.locator('#play').click();
    await key(page, 'r');
  }
  await page.waitForTimeout(250);
  expect((await diagnostic(page)).playing).toBe(false);
  expect((await diagnostic(page)).geometries).toBe(geometryCount);
  await seek(page, 13.5);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).state).toBe('ended');
  expect((await diagnostic(page)).playing).toBe(false);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeLessThan(3);
});

test('model decoding releases its workers after success or failure', async ({ page }) => {
  await page.addInitScript(() => {
    // Loading does not need a drawn frame; skip GPU work to isolate decoder ownership.
    window.requestAnimationFrame = () => 0;
    const workers = new Set(), NativeWorker = window.Worker;
    window.decoderWorkersCreated = 0;
    window.liveDecoderWorkers = () => workers.size;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        workers.add(this);
        window.decoderWorkersCreated++;
      }
      terminate() { workers.delete(this); super.terminate(); }
    };
  });
  for (const failed of [false, true]) {
    if (failed) await page.route('**/titania-1k.glb', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('?test&models&quality=low&track=fixture');
    await expect.poll(async () => (await diagnostic(page)).modelState).toBe(failed ? 'error' : 'ready');
    expect(await page.evaluate(() => window.decoderWorkersCreated)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => window.liveDecoderWorkers())).toBe(0);
  }
});

test('reduced motion holds the camera still until dragged, and mobile stays usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  expect((await diagnostic(page)).reducedMotion).toBe(true);
  await page.locator('#file').setInputFiles(waveFile());
  await key(page, 'l'); // the slow software path can outlast the 14 s file
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeGreaterThan(0.1);
  const camera = (await diagnostic(page)).camera;
  await page.waitForTimeout(350);
  expect((await diagnostic(page)).camera).toEqual(camera); // no drift
  // The camera still moves deliberately: drag to nudge, and it eases back on release.
  const box = await page.locator('#scene').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 3, { steps: 5 });
  await expect.poll(async () => (await diagnostic(page)).camera).not.toEqual(camera);
  await page.mouse.up();
  await expect.poll(async () => {
    const now = (await diagnostic(page)).camera;
    return Math.hypot(now[0] - camera[0], now[1] - camera[1], now[2] - camera[2]);
  }, { timeout: 15000 }).toBeLessThan(0.05);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.move(100, 100);
  await expect(page.locator('#play')).toBeInViewport();
  await capture(page, 'mobile-playing.png');
  await page.locator('#info-toggle').click();
  await expect(page.locator('#info')).toBeVisible();
  await capture(page, 'mobile-info.png');
  await page.keyboard.press('Escape');
  await expect(page.locator('#info')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('#scene').evaluate((node) => node.width > 0 && node.height > 0)).toBe(true);
  expect((await diagnostic(page)).letterbox).toBe(0); // portrait: no bars
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(false);
});

test('missing Wasm has an actionable message and prevents disconnected playback', async ({ page }) => {
  await page.route('**/wasm/*.wasm', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('?test');
  await expect(page.locator('#status')).toContainText('Rust/Wasm could not load');
  await expect(page.locator('#play')).toBeDisabled();
});

test('production Pages subpath includes architecture and local assets', async ({ page }) => {
  await ready(page);
  await page.locator('#info-toggle').click();
  await page.getByRole('link', { name: 'See how it works' }).click();
  await expect(page.getByRole('heading', { name: 'From sound to sculpture' })).toBeVisible();
  await page.getByRole('link', { name: 'Return to the instrument' }).click();
  await expect(page.getByRole('heading', { name: 'Night Sanctuary', exact: true })).toBeVisible();
});

test("the 'i' dialog shows the credits and the professor track is selectable", async ({ page }) => {
  await ready(page);
  await page.locator('#info-toggle').click();
  await expect(page.locator('#info')).toBeVisible();
  await expect(page.locator('#info')).toContainText('© 2024 Rubén Vega Balbás & Thais Vega Egido');
  await expect(page.locator('#info')).toContainText('CC BY 4.0');
  await expect(page.locator('#info-close')).toBeFocused(); // focus moved into the modal
  await page.keyboard.press('Escape');
  await expect(page.locator('#info')).toBeHidden();
  await expect(page.locator('#info-toggle')).toBeFocused(); // and back
  await page.locator('#track').selectOption('thais');
  await expect(page.locator('#track')).toHaveValue('thais');
  await expect(page.locator('#status')).toContainText('Ready: Thais Theme');
});

test('the readings button shows the live feature bars', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#readings')).toBeHidden();
  await page.locator('#readings-toggle').click();
  await expect(page.locator('#readings')).toBeVisible();
  await expect(page.locator('#readings-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => Number(await page.locator('#bass-meter').getAttribute('value') ?? await page.locator('#bass-meter').evaluate((m) => m.value)))
    .toBeGreaterThan(0.1);
  await expect(page.locator('#bass-output')).not.toHaveText('0%');
  await key(page, 'b');
  await expect(page.locator('#readings')).toBeHidden();
});

test('the HUD hides when idle, returns on mouse move and stays while focused', async ({ page }) => {
  await ready(page);
  await page.mouse.move(10, 10);
  await page.waitForTimeout(3300);
  expect((await diagnostic(page)).hud).toBe(true); // nothing has played yet
  await page.locator('#play').click(); // a mouse click leaves focus on Play: that must not pin the box
  await page.mouse.move(20, 20); // off the box
  await expect.poll(async () => (await diagnostic(page)).hud, { timeout: 6000 }).toBe(false);
  await expect(page.locator('body')).toHaveClass(/idle/); // the cursor hides with it
  await page.mouse.move(300, 300);
  expect((await diagnostic(page)).hud).toBe(true);
  await key(page, 'Tab'); // keyboard focus inside the box does keep it
  await page.mouse.move(20, 20);
  await page.waitForTimeout(3300);
  expect((await diagnostic(page)).hud).toBe(true);
});

test('letterbox bars are black at 16:9 and absent on portrait', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await ready(page);
  await expect.poll(async () => (await diagnostic(page)).letterbox).toBeCloseTo((1 - 16 / 9 / 2.39) / 2, 3);
  await expect.poll(async () => (await diagnostic(page)).reveal, { timeout: 20000 }).toBe(1);
  // Read the drawn frame right after the app's own frame callback, before the buffer clears.
  const pixels = () => page.locator('#scene').evaluate((canvas) => new Promise((resolve) => requestAnimationFrame(() => {
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    const context = copy.getContext('2d');
    context.drawImage(canvas, 0, 0);
    const row = (y) => [...context.getImageData(0, Math.round(y * canvas.height), canvas.width, 1).data];
    const lit = (data) => data.some((v, i) => i % 4 !== 3 && v > 2);
    resolve({ top: lit(row(0.02)), bottom: lit(row(0.98)), middle: lit(row(0.5)) });
  })));
  expect(await pixels()).toEqual({ top: false, bottom: false, middle: true });
  await page.setViewportSize({ width: 600, height: 900 });
  await expect.poll(async () => (await diagnostic(page)).letterbox).toBe(0);
});

test('loading reveal ends with the scene visible even when Titania 404s', async ({ page }) => {
  // Software WebGL draws the forced models at ~1 fps and Rust caps each frame at 0.1 s, so
  // the 3 s reveal takes about 30 frames here.
  test.setTimeout(120000);
  await page.route('**/titania-2k.glb', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('?test&models&track=fixture');
  expect((await diagnostic(page)).exposure).toBeLessThan(0.5); // starts dark
  await expect(page.locator('#status')).toContainText('Titania could not load', { timeout: 30000 });
  await expect.poll(async () => (await diagnostic(page)).reveal, { timeout: 80000 }).toBe(1);
  expect((await diagnostic(page)).exposure).toBeGreaterThan(0.9);
});

test('quality switch (?quality) changes tier and keeps rendering', async ({ page }) => {
  for (const tier of ['low', 'high']) {
    await ready(page, `&quality=${tier}`);
    await page.locator('#play').click();
    await expect.poll(async () => (await diagnostic(page)).quality).toBe(tier);
    expect((await diagnostic(page)).composer).toBe(true);
    const frames = (await diagnostic(page)).renderedFrames;
    await expect.poll(async () => (await diagnostic(page)).renderedFrames).toBeGreaterThan(frames + 2);
    expect((await diagnostic(page)).drawCalls).toBeGreaterThan(0);
  }
});

test('automatic quality downgrade reuses the warmed shaders', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 450 });
  await page.addInitScript(() => {
    window.linkedPrograms = 0;
    const link = WebGL2RenderingContext.prototype.linkProgram;
    WebGL2RenderingContext.prototype.linkProgram = function (...args) {
      window.linkedPrograms++;
      return link.apply(this, args);
    };
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => window.slowFrames
      ? setTimeout(() => raf(callback), 50) : raf(callback);
  });
  await ready(page);
  await expect.poll(async () => (await diagnostic(page)).reveal, { timeout: 20000 }).toBe(1);
  expect((await diagnostic(page)).quality).toBe('high');
  const warmed = await page.evaluate(() => window.linkedPrograms);
  await page.evaluate(() => { window.slowFrames = true; });
  await key(page, 'l');
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).quality, { timeout: 15000 }).toBe('low');
  const frames = (await diagnostic(page)).renderedFrames;
  await expect.poll(async () => (await diagnostic(page)).renderedFrames).toBeGreaterThan(frames + 3);
  expect(await page.evaluate(() => window.linkedPrograms)).toBe(warmed);
});

test('WebGL context loss pauses audio and recovers without a new graph', async ({ page }) => {
  await ready(page, '&quality=high'); // the composer and its render targets go through the loss
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  await page.locator('#scene').evaluate((canvas) => {
    const extension = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if (!extension) throw Error('Context-loss test extension unavailable');
    extension.loseContext();
    setTimeout(() => extension.restoreContext(), 500);
  });
  await expect(page.locator('#render-error')).toBeVisible();
  expect((await diagnostic(page)).playing).toBe(false);
  await expect(page.locator('#render-error')).toBeHidden();
  await expect(page.locator('#play')).toBeEnabled();
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeGreaterThan(0.05);
  const restored = await diagnostic(page);
  expect(restored.composer).toBe(true);
  await expect.poll(async () => (await diagnostic(page)).renderedFrames).toBeGreaterThan(restored.renderedFrames + 2);
  expect((await diagnostic(page)).drawCalls).toBeGreaterThan(0);
});

test('record local playback frame timing without a hardware-independent performance claim', async ({ page }, testInfo) => {
  await ready(page);
  await key(page, 'l');
  await page.locator('#play').click();
  const measurement = await page.evaluate(async () => {
    const intervals = [];
    let previous;
    await new Promise((resolve) => {
      function tick(now) {
        if (previous !== undefined) intervals.push(now - previous);
        previous = now;
        if (intervals.length < 120) requestAnimationFrame(tick); else resolve();
      }
      requestAnimationFrame(tick);
    });
    const sorted = [...intervals].sort((a, b) => a - b);
    return { averageFps: 1000 / (intervals.reduce((a, b) => a + b, 0) / intervals.length), p95FrameMs: sorted[Math.floor(sorted.length * .95)], renderer: window.orreryTest() };
  });
  await testInfo.attach('frame-timing', { body: JSON.stringify(measurement, null, 2), contentType: 'application/json' });
  console.log('Local Chromium frame timing:', JSON.stringify(measurement));
  expect(measurement.renderer.drawCalls).toBeLessThan(150);
});

test('click track fires onsets and flashes at most 3 per second', async ({ page }, testInfo) => {
  // The analyser only sees the audio at each frame; 8 bursts/s need ~60 fps, which software
  // WebGL reaches only on a small canvas and the low tier.
  await page.setViewportSize({ width: 480, height: 640 });
  await ready(page, '&quality=low');
  await page.locator('#file').setInputFiles(clickFile(10, 0.125));
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(10);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).state, { timeout: 20000 }).toBe('ended');
  const { onsets, flashTimes, gpu, fps, modelState } = await diagnostic(page);
  await testInfo.attach('rapid-clicks', { body: JSON.stringify({ onsets, totalBursts: 78, gpu, fps, modelState }), contentType: 'application/json' });
  // 78 bursts. Chrome's 512-sample blocks and display timing can hide short attacks;
  // keep the user-approved minimum of 55, including with the real models.
  expect(onsets).toBeGreaterThanOrEqual(55);
  expect(flashTimes.length).toBeGreaterThan(0);
  // flashTimes keeps the last 32 flashes: any 4 of them must span more than 1 s.
  for (let i = 3; i < flashTimes.length; i++) expect(flashTimes[i] - flashTimes[i - 3]).toBeGreaterThan(1);
});

test('lightning at the storm peak respects the 3-per-second cap', async ({ page }) => {
  test.setTimeout(90000);
  // Kicks twice a second over a loud low drone and a mid tone; ?storm=1.5 (the old slider's
  // top) builds tension past 0.85 in about 23 s (offline: first bolt at 23.3 s).
  const storm = wav('storm.wav', 36, (t) => {
    const into = (t - 0.25) % 0.5;
    const kick = t >= 0.25 && into < 0.15 ? 0.6 * Math.sin(2 * Math.PI * 60 * into) * Math.exp(-into / 0.08) : 0;
    return 0.8 * (kick + 0.25 * Math.sin(2 * Math.PI * 110 * t) + 0.12 * Math.sin(2 * Math.PI * 600 * t));
  });
  await page.setViewportSize({ width: 480, height: 640 });
  await ready(page, '&quality=low&storm=1.5');
  await page.locator('#file').setInputFiles(storm);
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(36);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).state, { timeout: 60000 }).toBe('ended');
  const { lightningTimes, flashTimes } = await diagnostic(page);
  expect(lightningTimes.length).toBeGreaterThan(0);
  // Every bolt is one of the flashes, at least 1 s apart, and flashes stay within 3 per second.
  for (const bolt of lightningTimes) expect(flashTimes).toContain(bolt);
  for (let i = 1; i < lightningTimes.length; i++) expect(lightningTimes[i] - lightningTimes[i - 1]).toBeGreaterThanOrEqual(1 - 1e-6);
  for (let i = 3; i < flashTimes.length; i++) expect(flashTimes[i] - flashTimes[i - 3]).toBeGreaterThan(1);
});

test('silence after sound settles the forest', async ({ page }) => {
  await ready(page);
  await page.locator('#file').setInputFiles(wav('bass-then-silence.wav', 12, (t) => (t < 3 ? Math.sin(2 * Math.PI * 100 * t) * 0.45 : 0)));
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(12);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeGreaterThan(3.2);
  const loud = (await diagnostic(page)).values;
  expect(loud.tension).toBeGreaterThan(0.01);
  // The cloth now billows slowly (1.5 s release) and keeps a share of the tension.
  await expect.poll(async () => (await diagnostic(page)).values.cloth, { timeout: 8000 }).toBeLessThan(loud.cloth * 0.5);
  expect((await diagnostic(page)).values.tension).toBeLessThan(loud.tension);
});

test('pause freezes the scene', async ({ page }) => {
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.bass).toBeGreaterThan(0.1);
  await page.locator('#play').click();
  expect((await diagnostic(page)).playing).toBe(false);
  await page.waitForTimeout(100); // let the frame after the pause land
  const frames = (await diagnostic(page)).renderedFrames;
  const before = await diagnostic(page);
  await page.waitForTimeout(1000);
  const after = await diagnostic(page);
  expect(after.renderedFrames).toBeGreaterThan(frames); // still rendering, just not moving
  expect(after.sceneHash).toBe(before.sceneHash);
  expect(after.camera).toEqual(before.camera); // the drift follows media time
});

test('seek resets storm state', async ({ page }) => {
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).values.tension).toBeGreaterThan(0.01);
  await page.locator('#play').click();
  expect((await diagnostic(page)).values.onsets).toBeGreaterThan(0);
  await seek(page, 1);
  await expect.poll(async () => (await diagnostic(page)).values?.tension).toBe(0);
  expect((await diagnostic(page)).values.onsets).toBe(0);
});

test('missing model keeps audio and forest usable', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/titania-2k.glb', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('?test&models&track=fixture'); // models on even with software WebGL
  await expect(page.locator('#play')).toBeEnabled();
  await expect(page.locator('#status')).toContainText('Titania could not load', { timeout: 30000 });
  expect((await diagnostic(page)).modelState).toBe('error');
  await page.locator('#play').click();
  // Software WebGL draws the real forest at ~1 fps: give the frame loop time.
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 20000 }).toBe(true);
  await expect.poll(async () => (await diagnostic(page)).features.rms, { timeout: 20000 }).toBeGreaterThan(0.01);
  expect(errors).toEqual([]);
});

test('production build offers WALT only as load-your-own-copy', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#track option[value=walt]')).toContainText('load your own copy');
});
