import { test, expect } from '@playwright/test';

// Synthetic deterministic WAV: 0..5s low bass (100 Hz), 5..9s mid vocals/melody (900 Hz), 9..13s high treble (4500 Hz), 13..15s silence.
function waveFile() {
  const rate = 48000;
  const seconds = 15;
  const count = rate * seconds;
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const time = i / rate;
    const hz = time < 5 ? 100 : time < 9 ? 900 : 4500;
    const value = time < 13 ? Math.sin(2 * Math.PI * hz * time) * 0.45 : 0;
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return { name: 'bass-mid-high-silence.wav', mimeType: 'audio/wav', buffer };
}

const diagnostic = (page) => page.evaluate(() => window.courtPulseTest());

async function ready(page) {
  await page.goto('?test');
  await expect(page.locator('#play')).toBeEnabled();
  await expect.poll(async () => (await diagnostic(page)).duration).toBeGreaterThan(0);
}

async function setRange(page, id, value) {
  await page.locator(`#${id}`).fill(String(value));
  await page.locator(`#${id}`).dispatchEvent('input');
}

test('loads GLB, drives Rust dribble physics from bass/highs, responds to damping/cadence, transport and shortcuts', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await ready(page);
  await expect.poll(async () => (await diagnostic(page)).modelSource).toBe('glb');
  expect((await diagnostic(page)).fallbackActive).toBe(false);
  expect((await diagnostic(page)).playing).toBe(false);

  await page.locator('#file').setInputFiles(waveFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(15);

  // Start playback via Space shortcut on canvas
  await page.locator('#scene').focus();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await diagnostic(page)).features.lowEnergy).toBeGreaterThan(0.12);
  await expect.poll(async () => (await diagnostic(page)).values.courtGlow).toBeGreaterThan(0.12);
  await expect.poll(async () => (await diagnostic(page)).values.ballHeight).toBeGreaterThan(0.15);

  // Broadcast camera presets (1 / 2 / 3 buttons & aria-pressed) + A/B onset-sync toggle
  const wideCam = (await diagnostic(page)).camera;
  await page.locator('#cam-court').click();
  expect((await diagnostic(page)).cameraPreset).toBe('court');
  await expect(page.locator('#cam-court')).toHaveAttribute('aria-pressed', 'true');
  expect((await diagnostic(page)).camera).not.toEqual(wideCam);
  await page.locator('#cam-bleachers').click();
  expect((await diagnostic(page)).cameraPreset).toBe('bleachers');
  await page.locator('#cam-wide').click();
  expect((await diagnostic(page)).cameraPreset).toBe('wide');

  await page.locator('#onset-sync').uncheck();
  expect((await diagnostic(page)).onsetSync).toBe(false);
  await page.locator('#onset-sync').check();
  expect((await diagnostic(page)).onsetSync).toBe(true);

  // Adjust Rust physics controls (damping & cadence) inside active bass region
  await setRange(page, 'seek', 1.0);
  await setRange(page, 'damping', 0.15);
  await setRange(page, 'cadence', 0.85);
  expect((await diagnostic(page)).damping).toBeCloseTo(0.15);
  expect((await diagnostic(page)).cadence).toBeCloseTo(0.85);
  await expect.poll(async () => (await diagnostic(page)).values.playerCrouch).toBeGreaterThan(0.08);

  // Gain & Mute
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeGreaterThan(0.2);
  const loud = (await diagnostic(page)).features.rms;
  await setRange(page, 'gain', 0.2);
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(loud * 0.65);

  await page.locator('#scene').focus();
  await page.keyboard.press('ArrowUp');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.25);
  await page.keyboard.press('ArrowDown');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.2);

  await page.keyboard.press('m');
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeLessThan(0.005);
  await page.keyboard.press('m');
  await expect(page.locator('#mute')).toHaveAttribute('aria-pressed', 'false');
  await setRange(page, 'gain', 0.7);
  if (!(await diagnostic(page)).playing) await page.locator('#play').click();

  // Seek into mid-frequency section (5.4s, 900 Hz) -> crowdCheer responds while low/high stay low
  await setRange(page, 'seek', 5.4);
  await expect.poll(async () => (await diagnostic(page)).features.midEnergy).toBeGreaterThan(0.10);
  await expect.poll(async () => (await diagnostic(page)).values.crowdCheer).toBeGreaterThan(0.08);
  expect((await diagnostic(page)).features.lowEnergy).toBeLessThan(0.03);

  // Seek into high-frequency section (9.3s, 4500 Hz) -> rimGlow responds while lowEnergy drops
  await setRange(page, 'seek', 9.3);
  await expect.poll(async () => (await diagnostic(page)).features.highEnergy).toBeGreaterThan(0.1);
  await expect.poll(async () => (await diagnostic(page)).values.rimGlow).toBeGreaterThan(0.08);
  expect((await diagnostic(page)).features.lowEnergy).toBeLessThan(0.03);

  // Pause & arrow seek
  await page.locator('#scene').focus();
  await page.keyboard.press('Space');
  expect((await diagnostic(page)).playing).toBe(false);
  const pausedTime = (await diagnostic(page)).time;
  await page.keyboard.press('ArrowLeft');
  expect((await diagnostic(page)).time).toBeCloseTo(Math.max(0, pausedTime - 5), 1);
  await page.keyboard.press('ArrowRight');
  expect((await diagnostic(page)).time).toBeCloseTo(pausedTime, 1);

  // Loop wraparound
  await page.keyboard.press('l');
  expect((await diagnostic(page)).loop).toBe(true);
  await setRange(page, 'seek', 14.6);
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).time).toBeLessThan(3);

  // Help panel focus management
  await page.locator('#scene').focus();
  await page.keyboard.press('?');
  await expect(page.locator('#help')).toBeVisible();
  await expect(page.locator('#help-heading')).toBeFocused();
  await page.keyboard.press('?');
  await expect(page.locator('#help')).toBeHidden();
  await expect(page.locator('#scene')).toBeFocused();

  // Deterministic Reset (R) clears Rust state & restores defaults
  await page.keyboard.press('r');
  const afterReset = await diagnostic(page);
  expect(afterReset.playing).toBe(false);
  expect(afterReset.time).toBe(0);
  expect(afterReset.gain).toBe(0.7);
  expect(afterReset.damping).toBe(0.35);
  expect(afterReset.cadence).toBe(0.55);
  expect(afterReset.onsetSync).toBe(true);
  expect(afterReset.cameraPreset).toBe('wide');
  expect(afterReset.values.ballHeight).toBe(0);
  expect(afterReset.values.crowdCheer).toBe(0);
  expect(afterReset.values.courtGlow).toBe(0);
  expect(afterReset.drawCalls).toBeLessThan(120);
  expect(errors).toEqual([]);
});

test('recovers cleanly from invalid files, corrupt audio decode errors and missing GLB fallback', async ({
  page,
}) => {
  await page.route('**/models/pulso_cancha.glb', (route) => route.fulfill({ status: 404, body: '' }));
  await ready(page);

  // Procedural fallback activates with readable notice
  await expect(page.locator('#model-warning')).toBeVisible();
  await expect(page.locator('#model-warning')).toContainText('respaldo');
  expect((await diagnostic(page)).modelSource).toBe('fallback');

  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);
  const geometryCount = (await diagnostic(page)).geometries;

  // Non-audio file preserves current playback and announces readable error
  await page.locator('#file').setInputFiles({
    name: 'notas.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('no es audio'),
  });
  await expect(page.locator('#status')).toContainText('Archivo no válido');
  expect((await diagnostic(page)).playing).toBe(true);

  // Corrupt WAV triggers decode error and recovers without page reload
  await page.locator('#file').setInputFiles({
    name: 'roto.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from('cabecera corrupta'),
  });
  await expect(page.locator('#status')).toContainText('decodificar');
  await page.locator('#fixture').click();
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).playing).toBe(true);

  // Rapid start/reset leaves no leaked geometries
  for (let i = 0; i < 4; i++) {
    await page.locator('#file').setInputFiles(waveFile());
    await page.locator('#play').click();
    await page.locator('#reset').click();
  }
  await page.waitForTimeout(200);
  expect((await diagnostic(page)).playing).toBe(false);
  expect((await diagnostic(page)).geometries).toBe(geometryCount);
});

test('reduced motion, native range keys and mobile layout remain accessible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  await expect(page.locator('#motion')).toBeChecked();

  await page.locator('#file').setInputFiles(waveFile());
  await page.locator('#play').click();
  await expect.poll(async () => (await diagnostic(page)).features.rms).toBeGreaterThan(0.1);

  const cameraBefore = (await diagnostic(page)).camera;
  await page.waitForTimeout(300);
  expect((await diagnostic(page)).camera).toEqual(cameraBefore);

  // Native range arrow keys adjust slider instead of global seek
  await page.locator('#gain').focus();
  await page.keyboard.press('ArrowRight');
  expect((await diagnostic(page)).gain).toBeCloseTo(0.75);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#stage-play').scrollIntoViewIfNeeded();
  await expect(page.locator('#stage-play')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('#scene').evaluate((node) => node.width > 0 && node.height > 0)).toBe(true);
});

test('missing Wasm disables playback with recovery guidance, and architecture/credits links work', async ({
  page,
}) => {
  await ready(page);
  await expect(page.getByText('© 2024 Rubén Vega Balbás & Thais Vega Egido')).toBeVisible();
  await page.locator('#thais').click();
  await expect(page.locator('#track-name')).toHaveText('Thais Theme · Owls');

  await page.getByRole('link', { name: 'Cómo funciona la arquitectura' }).click();
  await expect(page.getByRole('heading', { name: 'Del sonido a El Pulso de la Cancha' })).toBeVisible();
  await page.getByRole('link', { name: 'Volver al instrumento' }).click();
  await expect(page.getByRole('heading', { name: 'El Pulso de la Cancha', exact: true })).toBeVisible();

  await page.route('**/wasm/*.wasm', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('?test');
  await expect(page.locator('#status')).toContainText('Rust/Wasm');
  await expect(page.locator('#play')).toBeDisabled();
});

test('prediction (docs/PREDICCION.md): bass drives bounce, mids drive stadium crowd, treble lights rim and crosses over', async ({
  page,
}) => {
  await ready(page);
  await page.locator('#file').setInputFiles(waveFile());
  await expect.poll(async () => (await diagnostic(page)).duration).toBe(15);
  await page.locator('#play').click();

  // Sample 1.4s window during pure 100 Hz bass phase (1.0s..2.4s)
  await expect.poll(async () => (await diagnostic(page)).time).toBeGreaterThan(0.8);
  const bassStats = await page.evaluate(async () => {
    let maxBall = 0;
    let minBall = 1;
    let maxImpact = 0;
    let maxRim = 0;
    const end = performance.now() + 1400;
    while (performance.now() < end) {
      const snap = window.courtPulseTest();
      maxBall = Math.max(maxBall, snap.values.ballHeight);
      minBall = Math.min(minBall, snap.values.ballHeight);
      maxImpact = Math.max(maxImpact, snap.values.floorImpact);
      maxRim = Math.max(maxRim, snap.values.rimGlow);
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { maxBall, minBall, maxImpact, maxRim, onsetCount: window.courtPulseTest().onsetCount };
  });

  expect(bassStats.maxBall).toBeGreaterThan(0.85);
  expect(bassStats.minBall).toBeLessThan(0.25);
  expect(bassStats.maxImpact).toBeGreaterThan(0.35);
  expect(bassStats.maxRim).toBeLessThan(0.05);
  expect(bassStats.onsetCount).toBe(1);

  // Seek to pure 900 Hz mids phase (6.0s) -> crowdCheer rises while rimGlow stays dark
  await setRange(page, 'seek', 6.0);
  const midStats = await page.evaluate(async () => {
    let maxCrowd = 0;
    let maxRim = 0;
    const end = performance.now() + 900;
    while (performance.now() < end) {
      const snap = window.courtPulseTest();
      maxCrowd = Math.max(maxCrowd, snap.values.crowdCheer);
      maxRim = Math.max(maxRim, snap.values.rimGlow);
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { maxCrowd, maxRim };
  });
  expect(midStats.maxCrowd).toBeGreaterThan(0.08);
  expect(midStats.maxRim).toBeLessThan(0.05);

  // Seek to pure 4.5 kHz treble phase (9.2s) and sample 2.8s window inside [9.2s..12.0s]
  await setRange(page, 'seek', 9.2);
  await expect.poll(async () => (await diagnostic(page)).features.highEnergy).toBeGreaterThan(0.10);
  const trebleStats = await page.evaluate(async () => {
    let maxRim = 0;
    let maxCrossover = 0;
    let maxLow = 0;
    const end = performance.now() + 2600;
    while (performance.now() < end) {
      const snap = window.courtPulseTest();
      maxRim = Math.max(maxRim, snap.values.rimGlow);
      maxCrossover = Math.max(maxCrossover, snap.values.crossover);
      maxLow = Math.max(maxLow, snap.features.lowEnergy);
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { maxRim, maxCrossover, maxLow };
  });

  expect(trebleStats.maxRim).toBeGreaterThan(0.10);
  expect(trebleStats.maxCrossover).toBeGreaterThan(0.65);
  expect(trebleStats.maxLow).toBeLessThan(0.02);
});
