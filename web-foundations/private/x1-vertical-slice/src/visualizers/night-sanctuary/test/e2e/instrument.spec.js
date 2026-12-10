import { test, expect } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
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

// A one-triangle GLB whose only node is `name`: a small labelled stand-in for forest.glb and
// titania-2k.glb, so transport checks run on the software-WebGL test runner. Runs that use it
// cannot certify the scene's appearance or its frame time (those use the real models on
// verified accelerated hardware).
function fixtureGlb(name) {
  const bin = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const gltf = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteLength: bin.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }] };
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
  header.write('glTF', 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  jsonHead.writeUInt32LE(json.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4);
  binHead.writeUInt32LE(bin.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHead, json, binHead, bin]);
}
// Serve the fixture models; `hold` (a promise) delays them, as a slow network would.
const fixtureModels = (page, hold) => page.route('**/models/*.glb', async (route) => {
  await hold;
  await route.fulfill({ contentType: 'model/gltf-binary', body: fixtureGlb(route.request().url().includes('titania') ? 'Titania' : 'Rock') });
});
// Most tests use the short test tone (?track=fixture) and the fixture models; allowSoftware=1 is
// the test-only bypass of the hardware gate for this software-WebGL runner. `query` adds
// test-only switches.
async function ready(page, query = '', { models = true } = {}) {
  if (models) await fixtureModels(page);
  await page.goto(`?test&allowSoftware=1&track=fixture${query}`);
  await expect(page.locator('#play')).toBeEnabled();
  await expect.poll(async () => (await diagnostic(page)).duration).toBeGreaterThan(0);
  // A gpu-project run must really be on accelerated graphics, or its timing proves nothing.
  if (test.info().project.name === 'gpu') expect((await diagnostic(page)).software).toBe(false);
}
// Mean brightness (0..1) of the canvas's middle band, read right after the app's own frame
// callback, before the drawing buffer clears.
const brightness = (page) => page.locator('#scene').evaluate((canvas) => new Promise((resolve) => requestAnimationFrame(() => {
  const copy = document.createElement('canvas');
  copy.width = canvas.width; copy.height = canvas.height;
  const context = copy.getContext('2d');
  context.drawImage(canvas, 0, 0);
  const data = context.getImageData(0, Math.round(canvas.height * 0.3), canvas.width, Math.round(canvas.height * 0.4)).data;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
  resolve(sum / (data.length / 4) / 765);
})));
// RGBA of the foreground plants left of the player (x 7-29 %, y 64-78 % of the canvas), read
// right after the app's own frame callback.
const plants = (page) => page.locator('#scene').evaluate((canvas) => new Promise((resolve) => requestAnimationFrame(() => {
  const copy = document.createElement('canvas');
  copy.width = canvas.width; copy.height = canvas.height;
  const context = copy.getContext('2d');
  context.drawImage(canvas, 0, 0);
  const [x, y] = [Math.round(canvas.width * 0.07), Math.round(canvas.height * 0.64)];
  resolve([...context.getImageData(x, y, Math.round(canvas.width * 0.22), Math.round(canvas.height * 0.14)).data]);
})));
async function seek(page, value) {
  await page.locator('#progress').fill(String(value));
  await page.locator('#progress').dispatchEvent('input');
}
async function key(page, name, times = 1) {
  await page.locator('#scene').focus();
  for (let i = 0; i < times; i++) await page.keyboard.press(name);
}

test('fresh load, local audio, mapped response, volume, mute, seek, loop and all shortcuts @gpu', async ({ page }) => {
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
  // Volume and mute change what you hear, never the scene: the analyser listens before them.
  await key(page, 'ArrowDown', 10); // 0.7 → 0.2
  expect((await diagnostic(page)).gain).toBeCloseTo(0.2);
  await expect.poll(async () => (await diagnostic(page)).graphGain).toBeLessThan(0.25);
  expect((await diagnostic(page)).features.rms).toBeGreaterThan(loud * 0.6);
  await key(page, 'ArrowUp');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.25);
  await key(page, 'm');
  expect((await diagnostic(page)).muted).toBe(true);
  await expect.poll(async () => (await diagnostic(page)).graphGain).toBeLessThan(0.001);
  expect((await diagnostic(page)).features.rms).toBeGreaterThan(loud * 0.6);
  await key(page, 'm');
  await key(page, 'ArrowUp', 9);
  await seek(page, 7);
  await expect.poll(async () => (await diagnostic(page)).features.high).toBeGreaterThan(0.1);
  // The analyser's smoothing releases the 100 Hz tone from before the seek over a few frames.
  await expect.poll(async () => (await diagnostic(page)).features.bass).toBeLessThan(0.02);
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
  // Play waits for the scan of the 7-minute song (slow next to software WebGL).
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 30000 }).toBe(true);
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
    if (failed) await page.route('**/titania-2k.glb', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('?test&allowSoftware=1&track=fixture'); // the real Draco models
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
  await expect(page.getByRole('heading', { name: 'How the forest listens' })).toBeVisible();
  await page.getByRole('link', { name: 'Return to the forest' }).click();
  await expect(page.getByRole('heading', { name: 'Night Sanctuary', exact: true })).toBeVisible();
});

test("the 'i' dialog shows the credits and the professor track is selectable", async ({ page }) => {
  await ready(page);
  await page.locator('#info-toggle').click();
  await expect(page.locator('#info')).toBeVisible();
  await expect(page.locator('#info')).toContainText('© 2024 Rubén Vega Balbás & Thais Vega Egido');
  await expect(page.locator('#info')).toContainText('CC BY 4.0');
  // Focus moves into the modal at its top, so a phone opens it at the heading, not the end.
  await expect(page.locator('#info-heading')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#info')).toBeHidden();
  await expect(page.locator('#info-toggle')).toBeFocused(); // and back
  await page.locator('#track').selectOption('thais');
  await expect(page.locator('#track')).toHaveValue('thais');
  await expect(page.locator('#status')).toContainText('Ready: Thais Theme');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#info-toggle').click();
  await expect(page.locator('#info-heading')).toBeInViewport();
  await expect(page.locator('#info-heading')).toBeFocused();
  await page.locator('#info-close').click();
  await expect(page.locator('#info')).toBeHidden();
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
  // A paused, settled scene is not redrawn (its buffer is already cleared): play, so the
  // frame read below is one the app has just drawn.
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 20000 }).toBe(true);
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

test('a missing model blocks playback with a retry; the reveal still ends', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await fixtureModels(page);
  // Registered last, so it wins over the fixture route for Titania.
  await page.route('**/titania-2k.glb', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('?test&allowSoftware=1&track=fixture');
  expect((await diagnostic(page)).exposure).toBeLessThan(0.5); // starts dark
  await expect(page.locator('#status')).toContainText('Titania could not load', { timeout: 30000 });
  await expect(page.locator('#status')).toContainText('Reload to retry');
  expect((await diagnostic(page)).modelState).toBe('error');
  await expect(page.locator('#play')).toBeDisabled();
  await expect(page.locator('#render-retry')).toBeVisible();
  await page.locator('#render-retry').focus();
  await expect(page.locator('#render-retry')).toBeFocused();
  await expect.poll(async () => (await diagnostic(page)).reveal, { timeout: 30000 }).toBe(1);
  expect((await diagnostic(page)).exposure).toBeGreaterThan(0.9);
  expect((await diagnostic(page)).playing).toBe(false);
  expect(errors).toEqual([]);
});

test('unavailable or known software graphics blocks playback with setup help @software', async ({ page }) => {
  let models = 0;
  page.on('request', (request) => { if (request.url().includes('/models/')) models++; });
  await page.goto('?test&track=fixture'); // this runner's WebGL is software (SwiftShader)
  await expect(page.locator('#render-error')).toBeVisible();
  await expect(page.locator('#render-error')).toContainText('hardware acceleration');
  await expect(page.locator('#render-retry')).toBeVisible();
  await page.keyboard.press('Tab'); // keyboard-reachable
  await expect.poll(async () => page.evaluate(() => document.activeElement?.id)).toMatch(/render-retry|scene|play|track/);
  await page.locator('#render-retry').focus();
  await expect(page.locator('#render-retry')).toBeFocused();
  await page.waitForTimeout(500);
  await expect(page.locator('#play')).toBeDisabled();
  const state = await diagnostic(page);
  expect(state.ready).toBe(false);
  expect(state.playing).toBe(false);
  expect(models).toBe(0); // no stripped or model-free scene
  expect(state.gpu).toMatch(/SwiftShader/i); // the project really chose software rendering
});

test('play waits for the models and the scan, and either wait can be cancelled', async ({ page }) => {
  let releaseModels, releaseScan;
  const models = new Promise((resolve) => { releaseModels = resolve; });
  const scanned = new Promise((resolve) => { releaseScan = resolve; });
  await fixtureModels(page, models);
  await onScanFetch(page, async (route) => { await scanned; await route.continue(); });
  await ready(page, '', { models: false });
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText('Cancel');
  await expect(page.locator('#status')).toContainText('Loading the forest and Titania');
  await page.waitForTimeout(300);
  expect((await diagnostic(page)).playing).toBe(false);
  // Cancel while the models load: their completion must not start the audio.
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText('Play');
  releaseModels();
  await expect.poll(async () => (await diagnostic(page)).modelState).toBe('ready');
  await page.waitForTimeout(300);
  expect((await diagnostic(page)).playing).toBe(false);
  // Now the scan is the only wait; replacing the file during it drops the stale completion.
  await page.locator('#play').click();
  await expect(page.locator('#status')).toContainText('Scanning the song');
  await page.locator('#file').setInputFiles(clickFile(4, 0.5));
  releaseScan();
  await expect.poll(async () => (await diagnostic(page)).scan, { timeout: 20000 }).toBe('done');
  await page.waitForTimeout(300);
  expect((await diagnostic(page)).playing).toBe(false);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 20000 }).toBe(true);
});

test('WebGL context loss pauses audio and recovers without a new graph', async ({ page }) => {
  // The composer and its render targets go through the loss; on a GPU with the real models,
  // so their textures and shaders are restored too.
  const gpu = test.info().project.name === 'gpu';
  await ready(page, '', { models: !gpu });
  if (gpu) await expect.poll(async () => (await diagnostic(page)).modelState, { timeout: 30000 }).toBe('ready');
  let before = 0;
  await key(page, 'l'); // The short fixture must outlast slow software context recovery.
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  if (gpu) {
    await page.waitForTimeout(1000);
    before = await brightness(page);
    expect(before).toBeGreaterThan(0);
  }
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
  const after = await diagnostic(page);
  expect(after.drawCalls).toBeGreaterThan(0);
  if (gpu) {
    expect(after.modelState).toBe('ready');
    expect(after.triangles).toBeGreaterThan(1e6); // the full forest and Titania, drawn again
    // The restored image is the scene again, as bright as before the loss.
    expect(await brightness(page)).toBeGreaterThan(0.5 * before);
  }
});

test('record local playback frame timing without a hardware-independent performance claim', async ({ page }, testInfo) => {
  test.setTimeout(120000); // 120 frames at ~3 fps on SwiftShader; it records, it asserts no rate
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

test('click track fires onsets and flashes at most 3 per second @gpu', async ({ page }, testInfo) => {
  // The analyser only sees the audio at each frame; 8 bursts/s need ~60 fps, which software
  // WebGL reaches only on a small canvas with the fixture models.
  await page.setViewportSize({ width: 480, height: 640 });
  await ready(page);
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
  // flashTimes keeps the last 32 bright releases (flashes and breath launches): any 4 span more than 1 s.
  for (let i = 3; i < flashTimes.length; i++) expect(flashTimes[i] - flashTimes[i - 3]).toBeGreaterThan(1);
});

test('lightning at the storm peak respects the 3-per-second cap', async ({ page }) => {
  test.setTimeout(90000);
  // Kicks twice a second over a loud low drone and a mid tone; ?storm=1.5 (the old slider's
  // top) builds tension; the song scan puts lightning at this song's own peak tension.
  const storm = wav('storm.wav', 36, (t) => {
    const into = (t - 0.25) % 0.5;
    const kick = t >= 0.25 && into < 0.15 ? 0.6 * Math.sin(2 * Math.PI * 60 * into) * Math.exp(-into / 0.08) : 0;
    return 0.8 * (kick + 0.25 * Math.sin(2 * Math.PI * 110 * t) + 0.12 * Math.sin(2 * Math.PI * 600 * t));
  });
  await page.setViewportSize({ width: 480, height: 640 });
  await ready(page, '&storm=1.5');
  await page.locator('#file').setInputFiles(storm);
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(36);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).state, { timeout: 60000 }).toBe('ended');
  const { lightningTimes, flashTimes } = await diagnostic(page);
  expect(lightningTimes.length).toBeGreaterThan(0);
  // Every bolt is one of the releases (a flash or a breath launch), at least 3 s apart, and releases stay within 3 per second.
  // Both logs keep the last 32 entries: check the bolts the flash log still covers.
  for (const bolt of lightningTimes.filter((t) => t >= flashTimes[0])) expect(flashTimes).toContain(bolt);
  for (let i = 1; i < lightningTimes.length; i++) expect(lightningTimes[i] - lightningTimes[i - 1]).toBeGreaterThanOrEqual(3 - 1e-6); // LIGHTNING_GAP
  for (let i = 3; i < flashTimes.length; i++) expect(flashTimes[i] - flashTimes[i - 3]).toBeGreaterThan(1);
});

test("kicks brighten Titania's body light and the ground ripple, and the wind; pause holds, a seek puts them out, reduced motion launches none", async ({ page }) => {
  test.setTimeout(90000);
  // Kicks twice a second over a low drone: the song scan turns them into the accents.
  const kicks = wav('kicks.wav', 12, (t) => {
    const into = (t - 0.25) % 0.5;
    const kick = t >= 0.25 && into < 0.15 ? 0.6 * Math.sin(2 * Math.PI * 60 * into) * Math.exp(-into / 0.08) : 0;
    return 0.8 * (kick + 0.25 * Math.sin(2 * Math.PI * 110 * t));
  });
  const pulse = (v) => Math.max(...[0, 1, 2, 3].map((i) => v?.[`pulseOpacity${i}`] ?? 0));
  await page.setViewportSize({ width: 480, height: 640 });
  await ready(page);
  await page.locator('#file').setInputFiles(kicks);
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(12);
  await expect.poll(async () => (await diagnostic(page)).scan, { timeout: 20000 }).toBe('done');
  await page.locator('#play').click();
  await expect.poll(async () => pulse((await diagnostic(page)).values), { timeout: 15000 }).toBeGreaterThan(0.02);
  await expect.poll(async () => (await diagnostic(page)).values.windStrength, { timeout: 15000 }).toBeGreaterThan(0.05);
  expect((await diagnostic(page)).values.auraOpacity).toBeGreaterThan(0);
  // Pause while a pulse is in flight: it holds where it is.
  await page.waitForFunction(() => {
    const v = window.orreryTest().values;
    if (!(Math.max(v.pulseOpacity0, v.pulseOpacity1, v.pulseOpacity2, v.pulseOpacity3) > 0.02)) return false;
    document.getElementById('play').click();
    return true;
  }, null, { timeout: 15000, polling: 'raf' });
  const held = (await diagnostic(page)).values;
  await page.waitForTimeout(800);
  expect((await diagnostic(page)).values).toEqual(held);
  expect(pulse(held)).toBeGreaterThan(0);
  // A seek resets the signal: every pulse goes out (the scene steps one frame while paused).
  await seek(page, 6);
  await expect.poll(async () => (await diagnostic(page)).values?.onsets).toBe(0);
  expect(pulse((await diagnostic(page)).values)).toBe(0);
  // Reduced motion: no ripple travels.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seek(page, 0);
  await page.locator('#play').click();
  for (let i = 0; i < 12; i++) {
    const { values } = await diagnostic(page);
    expect(pulse(values)).toBe(0);
    expect(values.flare).toBe(0);
    await page.waitForTimeout(250);
  }
  expect((await diagnostic(page)).time).toBeGreaterThan(1);
});

// Task 12f Task 2: Titania's light is in her own shader (cloth.js), not a shell around her.
test("Titania's program compiles with the body light, and no shell surrounds her @gpu", async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await ready(page, '', { models: false });
  await expect.poll(async () => (await diagnostic(page)).modelState, { timeout: 90000 }).toBe('ready');
  await expect.poll(async () => (await diagnostic(page)).reveal, { timeout: 30000 }).toBe(1);
  const fragments = await page.evaluate(() => window.orreryFragments());
  expect(fragments.some((source) => source?.includes('uAnchors') && source.includes('totalEmissiveRadiance += uGold'))).toBe(true);
  expect(errors.filter((e) => /Shader Error|WebGLProgram|program not valid/i.test(e))).toEqual([]);
  expect((await diagnostic(page)).values?.auraScale).toBeUndefined();
});

// Task 12f F20: the foliage visibly moves. The GPU's bend of three real glowing plants (read
// back after the vertex stage) equals rust/src/foliage.rs `bend`, computed here by a separate
// copy of the kernel; each plant moves between probes; the tallest bent plant fits the culling
// bound; and with the camera held, the foreground plants' pixels change while playing and not
// while paused. (Those pixels also change with the light and fog: the readback, not the
// pixels, is the proof that the plants move.)
test('the foliage bends on the GPU exactly as Rust computes, and holds while paused @gpu', async ({ page }) => {
  test.setTimeout(120000);
  const kernel = (await WebAssembly.instantiate(await readFile(resolve('public/wasm/visualizer_kernel.wasm')))).instance.exports;
  // rust/src/foliage.rs bend + push + the four kicks + open, from the uniforms the probe drew with.
  const rust = (probe, plant) => [0, 1, 2].map((axis) => {
    const [x, z] = plant.root;
    let v = kernel.foliage_bend(axis, x, z, plant.tall, plant.h, probe.windPhase, probe.windStrength, probe.flutterPhase)
      + kernel.foliage_push(axis, x, z, plant.tall, plant.h, probe.breath[1], probe.breath[2], probe.breath[3])
      + kernel.foliage_open(axis, plant.rest[0] - x, plant.rest[2] - z, plant.tall, plant.h, probe.unfurl);
    for (let i = 0; i < 4; i++) v += kernel.foliage_kick(axis, x, z, plant.tall, plant.h, probe.pulseAge[i], probe.pulseStrength[i]);
    return v;
  });
  const { TALLEST } = await import('../../src/visualizers/night/foliage.js');
  await ready(page, '&camera=fixed', { models: false });
  await expect.poll(async () => (await diagnostic(page)).modelState, { timeout: 90000 }).toBe('ready');
  await page.locator('#play').click();
  const bends = []; // [probe][plant] = Rust's bend
  for (let n = 0; n < 3; n++) {
    bends.push([]);
    await page.waitForTimeout(1200);
    const probe = await page.evaluate(() => window.orreryFoliageProbe());
    expect(probe.tallest).toBeLessThanOrEqual(TALLEST);
    for (const plant of probe.plants) {
      expect(plant.written).toBe(1);
      const bend = rust(probe, plant);
      for (let axis = 0; axis < 3; axis++) expect(Math.abs(plant.gpu[axis] - plant.rest[axis] - bend[axis])).toBeLessThan(0.001);
      bends.at(-1).push(bend);
    }
  }
  // Each plant moved between successive probes (by more than 1 mm at some step).
  for (let i = 0; i < 3; i++) {
    const steps = [1, 2].map((n) => Math.hypot(...[0, 2].map((a) => bends[n][i][a] - bends[n - 1][i][a])));
    expect(Math.max(...steps), `plant ${i}`).toBeGreaterThan(0.001);
  }
  // The foreground plants left of the player (fixed camera): the share of their pixels that
  // changed by more than 6/255 in 2 s of play, and in 1 s of pause.
  const changed = (a, b) => {
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c] - b[i + c]))) > 6) n++;
    return n / (a.length / 4);
  };
  const first = await plants(page);
  await page.waitForTimeout(2000);
  expect(changed(first, await plants(page))).toBeGreaterThan(0.02);
  await page.locator('#play').click();
  await page.waitForTimeout(800); // the pause lands
  const held = await plants(page);
  await page.waitForTimeout(1000);
  expect(changed(held, await plants(page))).toBe(0);
  // A breath and four pulses set for one readback (paused, so the wind holds): the GPU still
  // matches Rust, and they move the plants nearest the rock beyond the wind alone.
  const still = await page.evaluate(() => window.orreryFoliageProbe());
  let moved = 0;
  for (const [age, strength] of [[0.4, 0.8], [0.9, 1], [1.6, 0.6], [2.4, 0.9]]) {
    const motion = { breath: [0, 6.5, age, strength], pulseAge: [0.15, 0.3, 0.5, 0.8], pulseStrength: [0.9, 0.6, 0.7, 0.5], unfurl: strength };
    const probe = await page.evaluate((m) => window.orreryFoliageProbe(m), motion);
    expect(probe.breath).toEqual(motion.breath);
    expect(probe.unfurl).toBe(motion.unfurl);
    expect(probe.plants.some((plant) => plant.tall < 1.5), 'a small plant: the unfurl is checked').toBe(true);
    probe.plants.forEach((plant, i) => {
      const want = rust(probe, plant);
      for (let axis = 0; axis < 3; axis++) expect(Math.abs(plant.gpu[axis] - plant.rest[axis] - want[axis])).toBeLessThan(0.001);
      moved = Math.max(moved, Math.hypot(plant.gpu[0] - still.plants[i].gpu[0], plant.gpu[2] - still.plants[i].gpu[2]));
    });
  }
  expect(moved).toBeGreaterThan(0.002);
  // The probe put the scene's uniforms back.
  expect((await page.evaluate(() => window.orreryFoliageProbe())).breath).toEqual(still.breath);
});

test('silence after sound settles the forest @gpu', async ({ page }) => {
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
  // The loading reveal animates on wall-clock time (it plays before the music): let it end.
  await expect.poll(async () => (await diagnostic(page)).reveal, { timeout: 30000 }).toBe(1);
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.bass).toBeGreaterThan(0.1);
  await page.locator('#play').click();
  expect((await diagnostic(page)).playing).toBe(false);
  await page.waitForTimeout(1500); // the frame after the pause lands and the camera settles
  const before = await diagnostic(page);
  await page.waitForTimeout(5000); // Task 12d Step 6: the GPU rests through a 5 s pause
  const after = await diagnostic(page);
  expect(after.renderedFrames).toBe(before.renderedFrames); // nothing moved: no redraws
  expect(after.sceneHash).toBe(before.sceneHash);
  expect(after.camera).toEqual(before.camera); // the drift follows media time
  // Looking around while paused draws again.
  await key(page, 'Shift+ArrowLeft');
  await expect.poll(async () => (await diagnostic(page)).renderedFrames).toBeGreaterThan(after.renderedFrames);
  expect((await diagnostic(page)).camera).not.toEqual(after.camera);
  // So does switching reduced motion (it freezes the fog and cloth shaders' time).
  await page.waitForTimeout(1500);
  const settled = (await diagnostic(page)).renderedFrames;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => (await diagnostic(page)).renderedFrames).toBeGreaterThan(settled);
});

test('pausing freezes the fireflies and motes, even on frames redrawn to look around', async ({ page }) => {
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  const playing = (await diagnostic(page)).sceneHash;
  await expect.poll(async () => (await diagnostic(page)).sceneHash).not.toBe(playing); // they fly while it plays
  await page.locator('#play').click();
  await page.waitForTimeout(500);
  const held = (await diagnostic(page)).sceneHash;
  // Each look redraws (the visualizer updates with the last values, forward still set): nothing flies.
  for (const turn of ['Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowUp']) {
    const frames = (await diagnostic(page)).renderedFrames;
    await key(page, turn);
    await expect.poll(async () => (await diagnostic(page)).renderedFrames).toBeGreaterThan(frames);
  }
  await page.waitForTimeout(1000);
  expect((await diagnostic(page)).sceneHash).toBe(held);
});

test('seek resets the history and reads the song at the new position', async ({ page }) => {
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).values.tension).toBeGreaterThan(0.01);
  await page.locator('#play').click();
  expect((await diagnostic(page)).values.onsets).toBeGreaterThan(0);
  await seek(page, 1);
  // The history starts over (one frame is drawn while paused): no accents carried over, and
  // the storm restarts from calm toward the song's level at the new position.
  await expect.poll(async () => (await diagnostic(page)).values?.onsets).toBe(0);
  expect((await diagnostic(page)).values.tension).toBeLessThan(0.1);
});

test('production build offers WALT only as load-your-own-copy', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#track option[value=walt]')).toContainText('load your own copy');
});

// The song scan fetches the file itself (resourceType 'fetch'); the audio element's own
// request is 'media' and passes untouched.
const onScanFetch = (page, handle) => page.route('**/fixture-tone.wav', (route) =>
  route.request().resourceType() === 'fetch' ? handle(route) : route.continue());

test('Play waits for the song scan, whose grid locks the beat clock from the start', async ({ page }) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await onScanFetch(page, async (route) => { await held; await route.continue(); });
  await ready(page);
  expect((await diagnostic(page)).scan).toBe('scanning');
  await page.locator('#play').click();
  await expect(page.locator('#status')).toContainText('Scanning the song');
  expect((await diagnostic(page)).playing).toBe(false);
  release();
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 20000 }).toBe(true);
  expect((await diagnostic(page)).scan).toBe('done');
  await page.locator('#play').click();
  // A beat file: Rust's grid has its tempo before Play, so the clock is locked within a second.
  await page.locator('#file').setInputFiles(clickFile(16, 0.5));
  await expect.poll(async () => (await diagnostic(page)).scan).toBe('done');
  expect((await diagnostic(page)).song.period).toBeCloseTo(0.5, 2);
  await page.locator('#play').click();
  // Poll often: the default back-off (up to 1 s between polls) alone can pass 1.5 s.
  await expect.poll(async () => (await diagnostic(page)).time, { intervals: [50] }).toBeGreaterThan(0.05);
  const { values, time } = await diagnostic(page);
  expect(time).toBeLessThan(1.5);
  expect(values.beatPeriod).toBeCloseTo(0.5, 2);
  expect(values.tempoConfidence).toBeGreaterThanOrEqual(0.4);
});

// 5.1 WAV (WAVE_FORMAT_EXTENSIBLE, L R C LFE SL SR) with 80 Hz kicks twice a second in one channel.
function surround(name, channel) {
  const rate = 48000, count = rate * 10, channels = 6, block = channels * 2;
  const buffer = Buffer.alloc(68 + count * block);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(40, 16); buffer.writeUInt16LE(0xfffe, 20); buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * block, 28); buffer.writeUInt16LE(block, 32); buffer.writeUInt16LE(16, 34);
  buffer.writeUInt16LE(22, 36); buffer.writeUInt16LE(16, 38); buffer.writeUInt32LE(0x3f, 40);
  Buffer.from('0100000000001000800000aa00389b71', 'hex').copy(buffer, 44); // KSDATAFORMAT_SUBTYPE_PCM
  buffer.write('data', 60); buffer.writeUInt32LE(count * block, 64);
  for (let i = 0; i < count; i++) {
    const into = (i / rate) % 0.5;
    const kick = into < 0.06 ? 0.8 * Math.exp(-into / 0.02) * Math.sin(2 * Math.PI * 80 * into) : 0;
    buffer.writeInt16LE(Math.round(kick * 32767), 68 + i * block + channel * 2);
  }
  return { name, mimeType: 'audio/wav', buffer };
}

test('a surround file is scanned as the analyser hears it (the LFE is not in its mix)', async ({ page }) => {
  await ready(page);
  const scanned = async (file) => {
    await page.locator('#file').setInputFiles(file);
    await expect.poll(async () => (await diagnostic(page)).scan, { timeout: 30000 }).toBe('done');
    return (await diagnostic(page)).song.onsets;
  };
  expect(await scanned(surround('centre.wav', 2))).toBeGreaterThanOrEqual(15); // the centre is heard
  expect(await scanned(surround('lfe.wav', 3))).toBe(0); // Web Audio's mono mix drops the LFE
});

test('a failed song scan falls back to live tracking', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await onScanFetch(page, (route) => route.abort());
  await ready(page);
  await expect(page.locator('#status')).toContainText('Song scan failed');
  expect((await diagnostic(page)).scan).toBe('failed');
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 20000 }).toBe(true);
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeGreaterThan(0.01);
  expect(errors).toEqual([]);
});

test('a song over the scan budget is not decoded and plays with live tracking', async ({ page }) => {
  await ready(page);
  // 15 min 1 s of silence, 8 kHz mono 16-bit (14 MB): over MAX_SCAN_SECONDS.
  const rate = 8000, count = rate * 901, buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  let fetched = false;
  page.on('request', (request) => { if (request.resourceType() === 'fetch' && request.url().startsWith('blob:')) fetched = true; });
  await page.locator('#file').setInputFiles({ name: 'long.wav', mimeType: 'audio/wav', buffer });
  await expect(page.locator('#status')).toContainText('Song too long to scan');
  expect((await diagnostic(page)).scan).toBe('failed');
  expect(fetched).toBe(false);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing, { timeout: 20000 }).toBe(true);
});

test('loop, mute and volume have visible controls that show their state', async ({ page }) => {
  await ready(page);
  await page.locator('#loop').click();
  await expect(page.locator('#loop')).toHaveAttribute('aria-pressed', 'true');
  expect((await diagnostic(page)).loop).toBe(true);
  await key(page, 'l'); // the shortcut and the button share one state
  await expect(page.locator('#loop')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#volume').fill('0.3');
  await expect(page.locator('#volume-output')).toHaveText('30%');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.3);
  await key(page, 'ArrowUp');
  await expect(page.locator('#volume-output')).toHaveText('35%');
  await page.locator('#mute').click();
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mute')).toHaveText('Muted');
  await expect(page.locator('#volume')).toHaveAttribute('aria-valuetext', '35%, muted');
  expect((await diagnostic(page)).muted).toBe(true);
});

test('the readings panel never covers the player, even on short screens with large text', async ({ page }) => {
  const clear = async () => {
    const readings = await page.locator('#readings').boundingBox();
    const hud = await page.locator('#hud').boundingBox();
    expect(readings.y + readings.height).toBeLessThanOrEqual(hud.y);
    await page.locator('#play').click({ trial: true }); // nothing on top of Play
  };
  await page.setViewportSize({ width: 667, height: 375 });
  await ready(page);
  await key(page, 'b');
  await expect(page.locator('#readings')).toBeVisible();
  await clear();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addStyleTag({ content: 'body { font-size: 24px; }' });
  await clear();
});

test('the camera can be moved from the keyboard', async ({ page }) => {
  await ready(page);
  await page.waitForTimeout(500);
  const start = (await diagnostic(page)).camera;
  const distance = (c) => Math.hypot(c[0], c[1], c[2]);
  await key(page, '+', 3);
  await expect.poll(async () => distance((await diagnostic(page)).camera)).toBeLessThan(distance(start) - 0.2);
  await key(page, 'Shift+ArrowUp', 3);
  await expect.poll(async () => (await diagnostic(page)).camera[1]).not.toBeCloseTo(start[1], 1);
});

test('every control stays reachable and unobscured on narrow, landscape and large-text screens', async ({ page }) => {
  const controls = ['#play', '#track', '#readings-toggle', '#info-toggle', '#loop', '#mute', '#volume', '#progress'];
  const reachable = async (label) => {
    await page.mouse.move(40, 40); // show the HUD
    for (const id of controls) {
      const control = page.locator(id);
      await expect(control, `${id} ${label}`).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true, timeout: 2000 }); // fails if anything covers it
    }
    // The song name gets a useful row, not a few letters.
    expect((await page.locator('#track').boundingBox()).width, `song selector ${label}`).toBeGreaterThan(150);
    await expect(page.locator('#time')).toBeInViewport({ ratio: 1 });
  };
  await ready(page);
  await page.locator('#file').setInputFiles(wav(`${'a-very-long-local-recording-name-'.repeat(4)}.wav`, 2, () => 0));
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(2);
  await expect(page.locator('#time')).toHaveText('0:00 / 0:02');
  for (const [width, height] of [[320, 568], [390, 844], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await reachable(`${width}x${height}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll ${width}`).toBe(true);
    await key(page, 'b');
    await expect(page.locator('#readings')).toBeVisible();
    await reachable(`${width}x${height} with readings`);
    await key(page, 'b');
    await page.locator('#info-toggle').click();
    await expect(page.locator('#info-heading')).toBeFocused();
    await page.locator('#info-close').scrollIntoViewIfNeeded(); // the help scrolls inside itself
    await expect(page.locator('#info-close')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
  }
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  for (const [width, height] of [[320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await reachable(`${width}x${height} at 200% text`);
  }
});
