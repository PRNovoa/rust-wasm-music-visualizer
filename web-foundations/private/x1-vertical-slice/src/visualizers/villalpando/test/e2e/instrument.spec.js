import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

async function capture(page, name) {
  if (!process.env.CAPTURE_REVIEW) return;
  const directory = resolve('../../../.impeccable/review');
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: resolve(directory, name), fullPage: true });
}

// Synthetic, deterministic local file: bass, high tone, then silence.
function waveFile() {
  const rate = 48000, seconds = 14, count = rate * seconds;
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const time = i / rate;
    const hz = time < 6 ? 100 : 4500;
    const value = time < 12 ? Math.sin(2 * Math.PI * hz * time) * 0.45 : 0;
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return { name: 'bass-high-silence.wav', mimeType: 'audio/wav', buffer };
}
const diagnostic = (page) => page.evaluate(() => window.orreryTest());
async function ready(page) {
  await page.goto('?test');
  await expect(page.locator('#play')).toBeEnabled();
  await expect.poll(async () => (await diagnostic(page)).duration).toBeGreaterThan(0);
}
// The controls live in HUD panels: open the one that holds a control before using it.
async function reveal(page, id) {
  const tab = await page.evaluate((target) => {
    const panel = document.getElementById(target)?.closest('.panel');
    return panel && panel.hidden ? `[aria-controls="${panel.id}"]` : null;
  }, id);
  if (tab) await page.locator(tab).click();
  return page.locator(`#${id}`);
}
async function setRange(page, id, value) {
  await reveal(page, id);
  await page.locator(`#${id}`).fill(String(value));
  await page.locator(`#${id}`).dispatchEvent('input');
}

test('fresh load, local audio, mapped response, gain, mute, seek, loop and all shortcuts', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await ready(page);
  expect((await diagnostic(page)).playing).toBe(false);
  await page.locator('#file').setInputFiles(waveFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(14);
  await page.locator('#scene').focus();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await diagnostic(page)).features.bass).toBeGreaterThan(0.12);
  const loud = (await diagnostic(page)).features.rms;
  await capture(page, 'desktop-playing.png');
  // The bass is the wind: ordinary bass must visibly bend the wheat at the default strength.
  await expect.poll(async () => (await diagnostic(page)).values.lean).toBeGreaterThan(0.1);
  await setRange(page, 'gain', 0.2);
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(loud * 0.6);
  await page.locator('#scene').focus();
  await page.keyboard.press('ArrowUp');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.25);
  await page.keyboard.press('ArrowDown');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.2);
  await page.keyboard.press('m');
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(0.005);
  await expect.poll(async () => (await diagnostic(page)).graphGain).toBeLessThan(0.001);
  await page.keyboard.press('m');
  await setRange(page, 'gain', 0.7);
  await setRange(page, 'seek', 7);
  await expect.poll(async () => (await diagnostic(page)).features.high).toBeGreaterThan(0.1);
  expect((await diagnostic(page)).features.bass).toBeLessThan(0.02);
  await page.locator('#scene').focus();
  await page.keyboard.press('Space');
  expect((await diagnostic(page)).playing).toBe(false);
  const pausedTime = (await diagnostic(page)).time;
  await page.keyboard.press('ArrowLeft');
  expect((await diagnostic(page)).time).toBeCloseTo(Math.max(0, pausedTime - 5), 1);
  await page.keyboard.press('ArrowRight');
  expect((await diagnostic(page)).time).toBeCloseTo(pausedTime, 1);
  await page.keyboard.press('l');
  expect((await diagnostic(page)).loop).toBe(true);
  await setRange(page, 'seek', 13.6);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeLessThan(3);
  expect((await diagnostic(page)).playing).toBe(true);
  await page.locator('#scene').focus();
  await page.keyboard.press('?');
  await expect(page.locator('#help')).toBeVisible();
  await expect(page.locator('#help-heading')).toBeFocused();
  await expect(page.locator('#help-heading')).toBeInViewport();
  await page.keyboard.press('?');
  await expect(page.locator('#help')).toBeHidden();
  await expect(page.locator('#scene')).toBeFocused();
  await page.keyboard.press('r');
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
  await (await reveal(page, 'fixture')).click();
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  for (let i = 0; i < 4; i++) {
    await page.locator('#file').setInputFiles(waveFile());
    await page.locator('#play').click();
    await (await reveal(page, 'reset')).click();
  }
  await page.waitForTimeout(250);
  expect((await diagnostic(page)).playing).toBe(false);
  expect((await diagnostic(page)).geometries).toBe(geometryCount);
  await setRange(page, 'seek', 13.5);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).state).toBe('ended');
  expect((await diagnostic(page)).playing).toBe(false);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeLessThan(3);
});

test('reduced motion, native range keys and mobile resizing preserve a usable interface', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  await expect(page.locator('#motion')).toBeChecked();
  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeGreaterThan(0.1);
  const camera = (await diagnostic(page)).camera;
  await page.waitForTimeout(350);
  expect((await diagnostic(page)).camera).toEqual(camera);
  await (await reveal(page, 'gain')).focus();
  await page.keyboard.press('ArrowRight');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.75);
  await reveal(page, 'angle');
  await page.getByText('Camera controls', { exact: true }).click();
  await setRange(page, 'angle', -45);
  expect((await diagnostic(page)).camera).not.toEqual(camera);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#play')).toBeInViewport();
  await capture(page, 'mobile-playing.png');
  await page.locator('#help-toggle').click();
  await expect(page.locator('#help-heading')).toBeFocused();
  await expect(page.locator('#help-heading')).toBeInViewport();
  await capture(page, 'mobile-help.png');
  await page.keyboard.press('?');
  await expect(page.locator('#help')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('#scene').evaluate((node) => node.width > 0 && node.height > 0)).toBe(true);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(0.01);
});

test('missing Wasm has an actionable message and prevents disconnected playback', async ({ page }) => {
  await page.route('**/wasm/*.wasm', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('?test');
  await expect(page.locator('#status')).toContainText('Rust/Wasm could not load');
  await expect(page.locator('#play')).toBeDisabled();
});

test('production Pages subpath includes architecture and local assets', async ({ page }) => {
  await ready(page);
  await page.getByRole('link', { name: 'See how it works' }).click();
  await expect(page.getByRole('heading', { name: 'From sound to sculpture' })).toBeVisible();
  await page.getByRole('link', { name: 'Return to the instrument' }).click();
  await expect(page.getByRole('heading', { name: 'Campo de trigo', exact: true })).toBeVisible();
});

test('professor track is credited and selectable', async ({ page }) => {
  await ready(page);
  await expect(page.getByText('© 2024 Rubén Vega Balbás & Thais Vega Egido')).toBeVisible();
  await (await reveal(page, 'thais')).click();
  await expect(page.locator('#track-name')).toHaveText('Thais Theme · Owls');
  await expect(page.locator('#status')).toContainText('Ready: Thais Theme');
});


test('WebGL context loss pauses audio and recovers without a new graph', async ({ page }) => {
  await ready(page);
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
});

test('record local playback frame timing without a hardware-independent performance claim', async ({ page }, testInfo) => {
  await ready(page);
  await (await reveal(page, 'loop')).check();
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

test('the town sign turns round with V and announces Villalpando crossed out', async ({ page }) => {
  await ready(page);
  expect((await diagnostic(page)).signSide).toBe('front');
  await page.locator('#scene').focus();
  await page.keyboard.press('v');
  expect((await diagnostic(page)).signSide).toBe('back');
  await expect(page.locator('#sign-status')).toHaveText('Leaving Villalpando: the name is crossed out.');
  await expect(page.locator('#flip-sign')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#flip-sign').click();
  expect((await diagnostic(page)).signSide).toBe('front');
});

test('the field is the instrument: hand, winds, pigeons, growth and a slow day', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await ready(page);
  // The day: stop it, jump to night, the clock and the sky follow; [ and ] move an hour.
  await (await reveal(page, 'time-passes')).uncheck();
  await setRange(page, 'hour', 1);
  await expect(page.locator('#clock-pill')).toHaveText('01:00 · night');
  await expect.poll(async () => (await diagnostic(page)).sky.night).toBe(1);
  await page.locator('#scene').focus();
  await page.keyboard.press(']');
  await expect(page.locator('#hour-output')).toHaveText('02:00');
  await setRange(page, 'hour', 12);
  await expect.poll(async () => (await diagnostic(page)).sky.night).toBe(0);
  // Escape closes the panel so the whole field is free to brush.
  await page.locator('#scene').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel-sky')).toBeHidden();
  // Brushing the wheat raises the hand pressure computed in Rust.
  const box = await page.locator('#scene').boundingBox();
  for (let i = 0; i <= 15; i++) await page.mouse.move(box.x + box.width * (0.85 - i * 0.02), box.y + box.height * 0.8);
  await expect.poll(async () => (await diagnostic(page)).handPressure).toBeGreaterThan(0.05);
  // Keys call the winds and scare the pigeons, and say so.
  await page.locator('#scene').focus();
  await page.keyboard.press('3');
  await expect(page.locator('#sign-status')).toHaveText('Ábrego crosses the field.');
  await page.keyboard.press('p');
  await expect(page.locator('#sign-status')).toHaveText('The pigeons leave the dovecote.');
  expect((await diagnostic(page)).pigeons).toBe(true);
  // A sown field grows only with music, and Reset brings back the golden evening.
  await (await reveal(page, 'season')).selectOption('sown');
  await expect(page.locator('#ripe-status')).toContainText('Ripeness 2%');
  const sown = (await diagnostic(page)).ripeness;
  await page.waitForTimeout(500);
  expect((await diagnostic(page)).ripeness).toBeCloseTo(sown, 5); // f32 from Rust: silence does not make it grow
  await (await reveal(page, 'reset')).click();
  await expect(page.locator('#season')).toHaveValue('july');
  await expect(page.locator('#preset')).toHaveValue('tarde');
  await expect(page.locator('#hour-output')).toHaveText('20:30');
  expect(errors).toEqual([]);
});

test('moods of the field switch live, moving a control makes it your own, and the compass follows the wind', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#wind-name')).toHaveText('Ábrego blows from the south-west');
  await (await reveal(page, 'preset')).selectOption('tormenta');
  await expect(page.locator('#strength')).toHaveValue('4.6');
  await expect(page.locator('#wind-from')).toHaveValue('cierzo');
  await expect(page.locator('#wind-name')).toHaveText('Cierzo blows from the north');
  expect((await diagnostic(page)).preset).toBe('tormenta');
  await setRange(page, 'strength', 2);
  await expect(page.locator('#preset')).toHaveValue('custom');
  await page.locator('#preset').selectOption('siembra');
  await expect(page.locator('#season')).toHaveValue('sown');
  await expect(page.locator('#ripe-status')).toContainText('Ripeness 2%');
  // One panel at a time: opening the sky closes the field.
  await page.locator('#tab-sky').click();
  await expect(page.locator('#panel-field')).toBeHidden();
  await expect(page.locator('#tab-field')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#panel-sky-heading')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#panel-sky')).toBeHidden();
  await expect(page.locator('#tab-sky')).toBeFocused(); // focus goes back to the button that opened it
});
