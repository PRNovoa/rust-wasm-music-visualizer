// e2e de The Eternal: la interacción más importante (transporte) y los estados de fallo, en Chromium real.
// Patrón de test/e2e/instrument.spec.js del host (archivo de audio sintético y diagnóstico ?test=1).
// Uso: npx playwright test --config src/visualizers/the-eternal/playwright.config.js
import { test, expect } from '@playwright/test';

/** Audio sintético y determinista: golpes de graves (80 Hz) a 120 BPM durante 8 s y luego 4 s de silencio. */
function beatFile() {
  const rate = 48000, seconds = 12, count = rate * seconds;
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const time = i / rate;
    const inBeat = time < 8 && time % 0.5 < 0.15;
    const value = inBeat ? Math.sin(2 * Math.PI * 80 * time) * 0.8 : 0;
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return { name: 'bass-beats-120bpm.wav', mimeType: 'audio/wav', buffer };
}

const state = (page) => page.evaluate(() => window.eternalTest());

/** Abre la página, recoge errores de consola y espera kernel, modelo y pista cargados. */
async function open(page, { blockModel = false, quality = 'high' } = {}) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  if (blockModel) await page.route('**/*.glb', (route) => route.fulfill({ status: 404, body: 'not found' }));
  await page.goto('?test=1');
  await expect(page.locator('#play')).toBeEnabled();
  // Chromium sin GPU va a pocos FPS: en Auto la calidad bajaría sola y cambiaría lo que miden los tests.
  // Se fija High (decisión 64: forzable); el test de calidad prueba Auto y Low aparte.
  if (quality) await page.evaluate((value) => { const select = document.getElementById('quality'); select.value = value; select.dispatchEvent(new Event('change')); }, quality);
  return errors;
}
async function loadBeats(page) {
  await page.locator('#file').setInputFiles(beatFile());
  await expect.poll(async () => (await state(page)).duration).toBeGreaterThan(11);
}

test('carga: kernel, modelo, preset Pulse + Arms y HUD Fighter por defecto, sin errores', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#model-status')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#preset')).toHaveValue('pulse-arms');
  await expect(page.locator('body')).toHaveClass(/hud-fighter/);
  await expect(page.locator('.model-credit')).toContainText('Meleagors');
  expect(errors).toEqual([]);
});

test('transporte: play, la criatura reacciona; pausa, vuelve al reposo; seek; reinicio', async ({ page }) => {
  const errors = await open(page);
  await loadBeats(page);
  await page.locator('#play').click();
  await expect.poll(async () => (await state(page)).playing).toBe(true);
  // Con golpes de graves: palmadas (onsets) y pulsos (energía).
  await expect.poll(async () => (await state(page)).values.channels.clap ?? 0, { timeout: 8000 }).toBeGreaterThan(0.3);
  await expect.poll(async () => (await state(page)).values.channels.pulse ?? 0).toBeGreaterThan(0.1);

  await page.keyboard.press('Space');
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  // En pausa la criatura se relaja: sin palmada ni pulso, y el brillo vuelve al suelo de glow().
  await expect.poll(async () => { const v = (await state(page)).values; return v.channels.clap + v.channels.pulse; }, { timeout: 5000 }).toBeLessThan(0.02);
  await expect.poll(async () => (await state(page)).values.glow, { timeout: 5000 }).toBeLessThan(0.21);

  const before = (await state(page)).time;
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(before + 4);

  await page.keyboard.press('r');
  await expect.poll(async () => (await state(page)).time).toBeLessThan(0.1);
  expect((await state(page)).playing).toBe(false);
  expect(errors).toEqual([]);
});

test('atajos del host y propios: M, L, ↑, U, ? y Esc', async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press('m');
  expect((await state(page)).muted).toBe(true);
  await page.keyboard.press('l');
  expect((await state(page)).loop).toBe(true);
  const gain = (await state(page)).gain;
  await page.keyboard.press('ArrowUp');
  expect((await state(page)).gain).toBeCloseTo(gain + 0.05, 5);
  await page.keyboard.press('u');
  await expect(page.locator('#universe')).toHaveAttribute('aria-pressed', 'false');
  expect((await state(page)).values.universeStill ?? true).toBe(true);
  await page.keyboard.press('?');
  await expect(page.locator('#help')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#help')).toBeHidden();
  await expect(page.locator('#help-toggle')).toBeFocused();
  await page.keyboard.press('r');
  await expect(page.locator('#universe')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('presets: con Pulse no hay palmadas; con movimiento reducido todo queda al 15 %', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#tab-settings').click();
  await page.locator('#preset').selectOption('pulse');
  await page.keyboard.press('Escape');
  await loadBeats(page);
  await page.locator('#play').click();
  await expect.poll(async () => (await state(page)).values.channels.pulse ?? 0, { timeout: 8000 }).toBeGreaterThan(0.1);
  // < 0,01 y no 0 exacto: la página abre en Pulse + Arms y su palmada se apaga con el fundido (resto ~1e-4).
  expect((await state(page)).values.channels.clap).toBeLessThan(0.01);

  await page.locator('#tab-settings').click();
  await page.locator('#motion').check();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  for (let i = 0; i < 10; i++) {
    const { channels } = (await state(page)).values;
    for (const name of ['wave', 'pulse', 'clap', 'stretch']) expect(channels[name]).toBeLessThanOrEqual(0.15 + 1e-6);
    await page.waitForTimeout(100);
  }
  expect(errors).toEqual([]);
});

test('si el GLB no carga, el error es legible y la música sigue funcionando', async ({ page }) => {
  await open(page, { blockModel: true });
  await expect(page.locator('#model-status')).toBeVisible();
  await expect(page.locator('#model-status')).toContainText(/could not load/i);
  await expect(page.locator('#model-status')).toHaveClass(/error/);
  await page.locator('#play').click();
  await expect.poll(async () => (await state(page)).playing).toBe(true);
});

test('modo nave (A2): N entra y sale; dentro, Space no pausa y P sí; la cabina carga', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#ship')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('n');
  await expect(page.locator('#ship')).toHaveAttribute('aria-pressed', 'true');
  expect((await state(page)).shipMode).toBe(true);
  await expect(page.locator('#ship-status')).toBeHidden({ timeout: 30000 }); // "Ship ready." se oculta al cargar

  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  expect((await state(page)).playing).toBe(false); // en la nave Space es "subir", no Play
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).playing).toBe(true);
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).playing).toBe(false);

  await page.locator('#ship').click(); // también con el botón
  expect((await state(page)).shipMode).toBe(false);
  // El foco se queda en el botón Ship y, como en el host, Space activaría ese botón (accesible).
  // Se mueve el foco al lienzo para comprobar el atajo global.
  await page.locator('#scene').focus();
  await page.keyboard.press('Space'); // fuera de la nave, Space vuelve a ser Play como en el host
  await expect.poll(async () => (await state(page)).playing).toBe(true);
  expect(errors).toEqual([]);
});

test('modo nave: si la cabina no carga, el error es legible y la música sigue', async ({ page }) => {
  await page.route('**/spacefighter_cockpit_*.glb', (route) => route.fulfill({ status: 404, body: 'not found' }));
  await open(page);
  await page.keyboard.press('n');
  await expect(page.locator('#ship-status')).toContainText(/cockpit could not load/i);
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).playing).toBe(true);
});

test('vuelo (A2): D rodea a la criatura, Space sube, W acerca sin pasar del límite de 5', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#ship').click(); // entrar con el botón: el foco pasa al lienzo
  await expect(page.locator('#scene')).toBeFocused();
  const start = (await state(page)).flight;
  await page.keyboard.down('d'); await page.waitForTimeout(800); await page.keyboard.up('d');
  await expect.poll(async () => (await state(page)).flight.azimuth).toBeGreaterThan(start.azimuth + 0.2);
  await page.keyboard.down(' '); await page.waitForTimeout(600); await page.keyboard.up(' ');
  expect((await state(page)).shipMode).toBe(true); // Space subió, no pulsó el botón Ship
  await expect.poll(async () => (await state(page)).flight.height).toBeGreaterThan(start.height + 0.5);
  await page.keyboard.down('w'); await page.waitForTimeout(3000); await page.keyboard.up('w');
  await expect.poll(async () => (await state(page)).flight.distance).toBe(5);
  const [x, y, z] = (await state(page)).camera;
  expect(Math.hypot(x, y - 0.1, z)).toBeGreaterThanOrEqual(5 - 1e-6); // nunca dentro de la criatura
  expect(errors).toEqual([]);
});

test('cabina (A2): arrastrar mira a un lado sin mover la nave, al soltar vuelve al frente; la palanca sigue al vuelo', async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press('n');
  await page.waitForTimeout(300);
  const before = await state(page);
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(900, 300, { steps: 10 });
  await page.waitForTimeout(400);
  const looking = await state(page);
  expect(looking.flight).toEqual(before.flight); // la nave no se mueve: solo la cabeza
  await page.mouse.up();
  await page.waitForTimeout(2000);
  const after = await state(page);
  for (let k = 0; k < 3; k++) expect(Math.abs(after.camera[k] - before.camera[k])).toBeLessThan(1e-3);
  await page.keyboard.down('d');
  await expect.poll(async () => (await state(page)).stick.azimuth).toBeGreaterThan(0.5);
  await page.keyboard.up('d');
  await expect.poll(async () => Math.abs((await state(page)).stick.azimuth)).toBeLessThan(0.01);
  expect(errors).toEqual([]);
});

test('disparos (A2): solo en la nave y con música; un láser por onset; nunca más de 3 destellos por segundo', async ({ page }) => {
  const errors = await open(page);
  await loadBeats(page); // 120 BPM de graves durante 8 s
  await page.locator('#play').click();
  await page.waitForTimeout(1500);
  expect((await state(page)).shots.lasers).toBe(0); // fuera de la nave no se dispara
  await page.keyboard.press('n');
  const start = (await state(page)).shots;
  await page.waitForTimeout(3000);
  const after = (await state(page)).shots;
  const lasers = after.lasers - start.lasers;
  expect(lasers).toBeGreaterThanOrEqual(3); // ~6 onsets en 3 s (la detección del host no los coge todos)
  expect(lasers).toBeLessThanOrEqual(7);
  expect(after.flashes - start.flashes).toBeLessThanOrEqual(3 * 3 + 1);
  expect(after.tracers).toBeGreaterThan(start.tracers);
  await page.keyboard.press('p'); // pausa: deja de disparar
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  const paused = (await state(page)).shots;
  await page.waitForTimeout(1500);
  expect((await state(page)).shots).toEqual(paused);
  expect(errors).toEqual([]);
});

test('disparos con movimiento reducido: el láser dispara pero sin destellos', async ({ page }) => {
  await open(page);
  await page.locator('#tab-settings').click();
  await page.locator('#motion').check();
  await page.keyboard.press('Escape');
  await loadBeats(page);
  await page.keyboard.press('n');
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).shots.lasers, { timeout: 8000 }).toBeGreaterThan(1);
  expect((await state(page)).shots.flashes).toBe(0);
});

test('combate (A2): los láseres quitan vida; en pausa se regenera; R y salir de la nave la reinician', async ({ page }) => {
  const errors = await open(page);
  await loadBeats(page);
  await page.keyboard.press('n');
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).combat.health, { timeout: 10000 }).toBeLessThan(0.95);
  await page.keyboard.press('p'); // pausa: deja de recibir y se regenera más rápido
  const low = (await state(page)).combat.health;
  // La vida no pasa de 1: se exige que suba hasta min(low + 0,03, 1).
  await expect.poll(async () => (await state(page)).combat.health, { timeout: 5000 }).toBeGreaterThanOrEqual(Math.min(low + 0.03, 1));
  await page.keyboard.press('n'); // salir de la nave: vida llena
  expect((await state(page)).combat.health).toBe(1);
  expect(errors).toEqual([]);
});

test('barra de vida (A2): solo en modo nave; el <meter> accesible refleja la vida real', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#health-panel')).toBeHidden();
  await loadBeats(page);
  await page.keyboard.press('n');
  await expect(page.locator('#health-panel')).toBeVisible();
  await expect(page.getByRole('meter', { name: 'Creature' })).toBeVisible();
  await page.keyboard.press('p');
  await expect.poll(async () => page.locator('#health-meter').evaluate((m) => m.value), { timeout: 10000 }).toBeLessThan(0.97);
  // Barra y estado leídos en el mismo instante (en dos llamadas separadas, a pocos FPS, caían impactos entre medias).
  const { shown, health } = await page.evaluate(() => ({ shown: document.getElementById('health-meter').value, health: window.eternalTest().combat.health }));
  expect(Math.abs(shown - health)).toBeLessThan(0.07); // la barra se refresca cada 100 ms: como mucho un impacto de retraso
  await expect(page.locator('#health-output')).toHaveText(/\d+%/);
  await page.keyboard.press('n');
  await expect(page.locator('#health-panel')).toBeHidden();
  expect(errors).toEqual([]);
});

test('derrota (A3): corazones accesibles; "Defeated" con foco en Try again, la música sigue; reintentar = 3 corazones', async ({ page }) => {
  const errors = await open(page);
  await loadBeats(page);
  await page.keyboard.press('n');
  await expect(page.getByRole('img', { name: 'Hearts 3 of 3' })).toBeVisible();
  await page.keyboard.press('p');
  await expect.poll(async () => (await state(page)).playing).toBe(true);
  await page.evaluate(() => window.eternalDefeat()); // solo con ?test=1: perder los 3 corazones al instante
  const dialog = page.getByRole('dialog', { name: 'Defeated' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#try-again')).toBeFocused();
  await expect(dialog).toContainText(/Time survived/);
  await expect(dialog).toContainText(/Furies/);
  await expect(page.getByRole('img', { name: 'Hearts 0 of 3' })).toBeAttached();
  // La música sigue sonando detrás (decisión 62).
  const before = (await state(page)).time;
  await page.waitForTimeout(800);
  const during = await state(page);
  expect(during.playing).toBe(true);
  expect(during.time).toBeGreaterThan(before);
  // Escape no la cierra, y las teclas del juego no actúan detrás (N no saca de la nave).
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await expect(dialog).toBeVisible();
  expect((await state(page)).shipMode).toBe(true);
  await page.keyboard.press('Enter'); // el foco está en Try again
  await expect(dialog).toBeHidden();
  const after = await state(page);
  expect(after.counter.hearts).toBe(3);
  // Vida llena al reintentar; la nave vuelve a disparar enseguida, así que puede haber caído algún impacto (0,06).
  expect(after.combat.health).toBeGreaterThan(0.8);
  expect(after.playing).toBe(true);
  expect(after.time).toBeGreaterThan(during.time); // la canción sigue donde iba, no vuelve al principio
  expect(errors).toEqual([]);
});

test('calidad (A3): Auto muestra su nivel; forzar Low baja el pixel ratio y las estrellas; High las devuelve', async ({ page }) => {
  const errors = await open(page, { quality: null });
  await expect(page.locator('#quality')).toHaveValue('auto');
  await expect(page.locator('#quality-note')).toHaveText(/\((auto)\)/);
  const all = (await state(page)).quality.stars;
  await page.locator('#tab-settings').click();
  await page.getByLabel('Quality').selectOption('low');
  await expect(page.locator('#quality-note')).toHaveText('Low (forced)');
  const low = (await state(page)).quality;
  expect(low.level).toBe('low');
  expect(low.pixelRatio).toBeLessThanOrEqual(0.75);
  expect(low.stars).toBeLessThan(all);
  await page.getByLabel('Quality').selectOption('high');
  await expect(page.locator('#quality-note')).toHaveText('High (forced)');
  expect((await state(page)).quality.stars).toBe(1400);
  expect(errors).toEqual([]);
});
