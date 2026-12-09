/// Punto de entrada de The Eternal. Copia adaptada de src/main.js del host.
// Cambios respecto al host (ver README.md):
//  - carga MI kernel (wasm/the_eternal_kernel.wasm con ?url) y comprueba MIS exports;
//  - suaviza las 4 características con envelope (ataque rápido, caída lenta) en vez de smooth;
//  - fondo de espacio profundo y CSS propio;
//  - audios del host importados con ?url (no uso public/).
// Lo que no cambia se importa del host sin copiarlo.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioTransport } from '../../audio.js';
import { clamp, formatTime, silence } from '../../features.js';
import { BeatTracker } from '../../rhythm.js';
import { createVisualizer } from './the-eternal.js';
import { DEFAULT_PRESET, PRESETS, createPresetDriver } from './presets.js';
import { createShip } from './ship.js';
import { createFlight, createHeadLook } from './flight.js';
import { createFiring } from './firing.js';
import { createWeapons } from './weapons.js';
import { createCombat } from './combat.js';
import { createExplosion } from './explosion.js';
import { createCounterAttack, stunWobble } from './counterattack.js';
import { createQuality } from './quality.js';
import { dockPlanet, homeWorld, releasePlanet } from './planets.js';
import cockpitUrl from './assets/spacefighter_cockpit_wasp_interdictor.glb?url';
import modelUrl from './assets/modelo3d.glb?url';
import kernelUrl from './wasm/the_eternal_kernel.wasm?url';
import fixtureUrl from '../../../public/audio/fixture-tone.wav?url';
import thaisUrl from '../../../public/audio/thais_theme_owls_v2.mp3?url';
import '../../style.css';
import './the-eternal.css';

/** Exports que main.js necesita de mi kernel; se comprueban por nombre al cargar. */
const KERNEL_EXPORTS = ['envelope', 'shape', 'tentacle_wave', 'glow', 'spring_pos', 'spring_vel'];
/** Ataque de la envolvente en segundos (Designed): reacciona enseguida al sonido. */
const ATTACK_S = 0.05;
/** Caída mínima con movimiento reducido (Designed): todo se relaja más despacio. */
const REDUCED_MOTION_RELEASE_S = 1.2;
/**
 * Ganancia de entrada antes de las curvas de Rust (Designed, calibrada con "Thais Theme" al 70 % de volumen):
 * la música real llega baja (energía máx. ≈0,17, media ≈0,09; agudos máx. ≈0,05) y sin esto los umbrales
 * de shape() no se superaban. El analizador del host lee DESPUÉS del volumen, así que el volumen también cuenta.
 */
const INPUT_GAIN = { rms: 4, high: 12 };
const boosted = (name, source = features) => clamp(source[name] * INPUT_GAIN[name]);
/** Pulso del universo en cada onset (Designed): llega en 0,02 s y se relaja en 0,3 s. */
const ONSET_ATTACK_S = 0.02;
const ONSET_RELEASE_S = 0.3;

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const events = new AbortController();
const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: events.signal });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
$('motion').checked = motionPreference.matches;
let kernel, renderer, orbit, visualizer, ship, weapons, explosion, shipEnvironment, fatalError;
const shakeOffset = new THREE.Vector3();
/** Recuento de explosiones para el diagnóstico ?test=1. */
let explosions = 0;
const firing = createFiring();
/** Recuento de disparos para el diagnóstico ?test=1 (los e2e comprueban el límite de destellos con él). */
const shots = { lasers: 0, flashes: 0, tracers: 0, lastPart: null };
const guns = [new THREE.Vector3(), new THREE.Vector3()];
const hitPoint = new THREE.Vector3();
let disposed = false;
let contextLost = false;
let smoothed = silence();
const features = silence();
const rhythm = new BeatTracker();
let values = restValues();
let lastFrame = performance.now();
/** Last display delta (seconds) — feeds clockSnapshot and Rust smooth. */
let lastDisplayDelta = 0;
let motionTime = 0;
let frameCount = 0, fpsStart = lastFrame, lastReadout = 0, fps = 0, frameId;
let cameraAngle = 24 * Math.PI / 180;
const scene = new THREE.Scene();
// Espacio profundo violeta-negro; la niebla del mismo color funde la lejanía (profundidad).
scene.background = new THREE.Color('#05030d');
scene.fog = new THREE.Fog('#05030d', 12, 30);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
// La cámara entra en la escena para que se dibuje lo que cuelga de ella (la cabina del modo nave, A2).
scene.add(camera);

/** Valores en silencio: lo que verá el visualizador antes de cargar el kernel o tras un seek. */
function restValues() {
  return { glow: 0.2, onsetPulse: 0, starGlow: 0, twinkle: 0, channels: {} };
}
/** Estado de carga del GLB, visible en el escenario. Un error no bloquea la música. */
/** Estado de carga de la cabina (modo nave). Un error no bloquea ni la música ni el modo. */
function showShipStatus(state, message) {
  const element = $('ship-status');
  element.textContent = message;
  element.classList.toggle('error', state === 'error');
  element.hidden = state === 'ready';
}
/** Teclas de vuelo pulsadas ahora mismo (solo cuentan en modo nave). */
const FLIGHT_KEYS = { w: 'forward', s: 'back', a: 'left', d: 'right', ' ': 'up', shift: 'down' };
const flightKeys = { forward: false, back: false, left: false, right: false, up: false, down: false };
const releaseFlightKeys = () => { for (const key of Object.keys(flightKeys)) flightKeys[key] = false; };
let flight, head, combat;
/** Estado del combate del frame anterior: lo recibe la criatura (1 frame de retraso, ~16 ms). */
let combatState = { health: 1, fury: 0, furies: 0, recoil: {} };
/** Contraataque de A3 (counterattack.js): se crea cuando el modelo ya tiene sus planetas separados. */
let counter = null;
let counterState = { hearts: 3, hit: false, stunned: 0, defeated: false, planets: [] };
let planetHits = 0;
/** Respaldo de rendimiento (A3, decisión 64): quality.js decide el nivel; applyQuality lo aplica. */
const quality = createQuality();
let appliedQuality = null;
function applyQuality() {
  const settings = quality.settings;
  appliedQuality = quality.level;
  visualizer?.setQuality({ stars: settings.stars });
  explosion?.setQuality(settings.sparks);
  const name = quality.level[0].toUpperCase() + quality.level.slice(1);
  $('quality-note').textContent = quality.mode === 'auto' ? `${name} (auto)` : `${name} (forced)`;
  resize(); // pixel ratio del nivel
}
/** Furias al empezar esta partida (para "Furies" en la derrota). */
let furiesAtStart = 0;
const homeScratch = new THREE.Vector3();
/** Seek, R, entrar o salir de la nave: 3 corazones y cada planeta de vuelta a su hueso, al instante. */
function resetCounter() {
  counter?.reset();
  for (const planet of visualizer?.planets ?? []) dockPlanet(planet);
  counterState = { hearts: 3, hit: false, stunned: 0, defeated: false, survived: 0, planets: [] };
  furiesAtStart = combatState.furies;
  if ($('defeated').open) $('defeated').close();
}
/** Sin corazones (decisión 62): "Defeated" encima; la escena se congela (ver animate) y la música sigue. */
function showDefeat() {
  const seconds = Math.floor(counterState.survived);
  $('defeated-time').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  $('defeated-furies').textContent = String(combatState.furies - furiesAtStart);
  releaseFlightKeys();
  $('defeated').showModal(); // el foco va a Try again (autofocus)
}
/** Try again: 3 corazones y la criatura con la vida llena; la canción sigue donde iba. */
function tryAgain() {
  combat?.reset();
  resetCounter();
  canvas.focus({ preventScroll: true });
}
/** Corazones en el HUD: relleno de cada ♥ y el texto accesible ("Hearts 2.5 of 3"). */
function renderHearts(hearts) {
  const icons = $('hearts').children;
  for (let i = 0; i < icons.length; i++) icons[i].style.setProperty('--fill', `${Math.min(1, Math.max(0, hearts - i)) * 100}%`);
  $('hearts').classList.toggle('low', hearts <= 1);
  $('hearts').setAttribute('aria-label', `Hearts ${hearts} of 3`);
}
const aimPoint = new THREE.Vector3();
/** Modo nave (decisiones 20, 37 y 40): botón Ship o N. En la nave, el ratón no orbita, WASD + Space/Shift
 * vuelan (flight.js) y Play/Pausa pasa a P. Fuera, todo vuelve a ser como en el host. */
function setShipMode(on) {
  releaseFlightKeys();
  head?.reset();
  combat?.reset(); // al entrar o salir de la nave, la criatura empieza con la vida llena
  resetCounter();
  document.body.classList.toggle('ship-mode', Boolean(on));
  $('health-panel').hidden = !on;
  // Al entrar, el vuelo parte de donde está la cámara; al salir, la órbita del host retoma desde ahí.
  if (on) flight?.fromPosition(camera.position.toArray());
  else orbit?.update();
  // El foco pasa al lienzo: si se quedara en el botón Ship, Space (subir) también lo "pulsaría" y te sacaría.
  if (on) canvas.focus({ preventScroll: true });
  ship?.setActive(on);
  $('ship').setAttribute('aria-pressed', String(Boolean(on)));
  if (orbit) orbit.enabled = !on;
  $('motion-note').textContent = on ? 'Ship mode: WASD to fly, Space / Shift up and down, P plays or pauses.' : $('motion').checked ? 'Almost still. Sound changes the light.' : 'Drag to orbit. Scroll to explore.';
}
function showModelStatus(state, message) {
  const element = $('model-status');
  element.textContent = message;
  element.classList.toggle('error', state === 'error');
  element.hidden = state === 'ready';
}
let onsetEnvelope = 0;
let presetDriver;
function clearHistory() { smoothed = silence(); onsetEnvelope = 0; presetDriver?.reset(); combat?.reset(); resetCounter(); values = restValues(); rhythm.reset(); Object.assign(features, silence(), { bpm: 0, beatPulse: 0 }); }
const transport = new AudioTransport({
  fixtureUrl,
  onChange: renderTransport,
  onDiscontinuity: clearHistory,
});

function renderTransport() {
  $('track-name').textContent = transport.name;
  $('status').textContent = fatalError || (!kernel ? 'Loading Rust/Wasm…' : transport.message);
  $('status').classList.toggle('error', Boolean(fatalError) || transport.state === 'error');
  $('play').disabled = !kernel || !renderer || contextLost || Boolean(fatalError);
  $('play').textContent = transport.pending ? 'Cancel' : transport.playing ? 'Pause' : 'Play';
  $('mute').setAttribute('aria-pressed', String(transport.muted));
  $('mute').textContent = transport.muted ? 'Unmute' : 'Mute';
  $('gain').value = String(transport.gain);
  $('gain-output').textContent = `${Math.round(transport.gain * 100)}%`;
  $('loop').checked = transport.audio.loop;
  $('seek').max = String(transport.duration || 1);
  $('seek').disabled = !transport.duration;
  $('seek').value = String(transport.audio.currentTime);
  $('seek-output').textContent = `${formatTime(transport.audio.currentTime)} / ${formatTime(transport.duration)}`;
  $('seek').setAttribute('aria-valuetext', `${formatTime(transport.audio.currentTime)} of ${formatTime(transport.duration)}`);
}

function centerCamera() {
  cameraAngle = 24 * Math.PI / 180;
  $('angle').value = '24';
  $('angle-output').textContent = '24°';
  if (orbit) orbit.target.set(0, 0.1, 0);
  placeCamera(0);
  orbit?.update();
}
function placeCamera(offset) {
  const distance = camera.aspect < 0.9 ? 10.5 : 8.3;
  const angle = cameraAngle + offset;
  camera.position.set(Math.sin(angle) * distance, 3.25, Math.cos(angle) * distance);
  camera.lookAt(0, 0.1, 0);
}
function resize() {
  if (!renderer || disposed) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = Math.min(devicePixelRatio, quality.settings.pixelRatio); // 1,5 como el host; menos en Medium y Low
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if ($('drift').checked) placeCamera(0);
  visualizer?.resize({ width, height, pixelRatio });
}

try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $('fps-readout').textContent = 'WebGL2 ready';
  orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.enableDamping = false; // Deliberate input stops immediately; no frame-based inertia.
  orbit.minDistance = 5.5;
  orbit.maxDistance = 13;
  orbit.minPolarAngle = 0.35;
  orbit.maxPolarAngle = Math.PI / 2 - 0.02;
  orbit.addEventListener('start', () => { $('drift').checked = false; });
  weapons = createWeapons({ THREE, scene });
  explosion = createExplosion({ THREE, scene });
  ship = createShip({ THREE, scene, camera, options: { modelUrl: cockpitUrl, onStatus: showShipStatus } });
  // Mapa de entorno solo para la nave (decisión 53): su metal reflejaba negro. Se genera una vez.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  shipEnvironment = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  ship.setEnvironment(shipEnvironment);
  visualizer = createVisualizer({ scene, THREE, features, options: { modelUrl, onStatus: showModelStatus, tentacleWave: (...args) => kernel?.tentacle_wave(...args) ?? 0 } });
  centerCamera();
} catch {
  fatalError = 'WebGL2 is unavailable. Try a browser with hardware acceleration, then reload.';
  $('render-error').hidden = false;
  $('render-error').textContent = fatalError;
}
const observer = new ResizeObserver(resize);
observer.observe(canvas);
listen(canvas, 'webglcontextlost', (event) => {
  event.preventDefault();
  contextLost = true;
  if (transport.playing || transport.pending) void transport.toggle();
  $('render-error').hidden = false;
  $('render-error').textContent = 'Graphics were interrupted. Waiting for WebGL2 to recover…';
  renderTransport();
});
listen(canvas, 'webglcontextrestored', () => {
  contextLost = false;
  $('render-error').hidden = true;
  lastFrame = performance.now();
  resize();
  renderTransport();
});

listen($('play'), 'click', () => void transport.toggle());
listen($('file'), 'change', () => { transport.loadFile($('file').files?.[0]); $('file').value = ''; });
listen($('fixture'), 'click', () => transport.useFixture());
listen($('thais'), 'click', () => transport.useThaisTheme(thaisUrl));
listen($('seek'), 'input', () => transport.seek(Number($('seek').value)));
listen($('gain'), 'input', () => transport.setGain(Number($('gain').value)));
listen($('loop'), 'change', () => transport.setLoop($('loop').checked));
listen($('mute'), 'click', () => transport.setMuted(!transport.muted));
listen($('smoothing'), 'input', () => { $('smoothing-output').textContent = `${Number($('smoothing').value).toFixed(2)} s`; });
listen($('view-reset'), 'click', centerCamera);
listen($('angle'), 'input', () => {
  cameraAngle = Number($('angle').value) * Math.PI / 180;
  $('angle-output').textContent = `${$('angle').value}°`;
  $('drift').checked = false;
  placeCamera(0);
  orbit?.update();
});
function motionChanged() {
  $('motion-note').textContent = $('motion').checked ? 'Almost still. Sound changes the light.' : 'Drag to orbit. Scroll to explore.';
  if ($('motion').checked) centerCamera();
}
listen($('motion'), 'change', motionChanged);
listen(motionPreference, 'change', () => { $('motion').checked = motionPreference.matches; motionChanged(); });
function reset() {
  transport.reset();
  $('smoothing').value = '0.5';
  $('smoothing-output').textContent = '0.50 s';
  $('motion').checked = motionPreference.matches;
  $('drift').checked = true;
  setUniverse(true);
  clearHistory();
  motionChanged();
  centerCamera();
}
listen($('reset'), 'click', reset);
// Universo encendido / apagado (decisión 29). Botón con aria-pressed, atajo U.
function setUniverse(on) {
  $('universe').setAttribute('aria-pressed', String(on));
  $('universe').title = on ? 'Stars move with the music (U)' : 'Stars are still (U)';
}
listen($('ship'), 'click', () => setShipMode(!ship?.active));
listen($('universe'), 'click', () => setUniverse($('universe').getAttribute('aria-pressed') !== 'true'));
// Derrota: Try again reinicia la partida. Escape no la cierra (cancel); si el navegador la cerrara igualmente
// (Chrome lo permite tras varios Escape seguidos), cuenta como Try again: nunca se queda congelada sin diálogo.
listen($('try-again'), 'click', tryAgain);
listen($('defeated'), 'cancel', (event) => event.preventDefault());
listen($('defeated'), 'close', () => { if (counterState.defeated) tryAgain(); });
// Selector de presets (paso 6): las opciones y la tabla de Info salen de presets.js, una sola fuente.
$('preset').replaceChildren(...PRESETS.map(({ key, label }) => new Option(label, key, key === DEFAULT_PRESET, key === DEFAULT_PRESET)));
$('preset-table').replaceChildren(...PRESETS.map(({ label, drives, perception }) => {
  const row = document.createElement('tr');
  const cells = [label, drives.map((d) => d.feature).join(' + '), drives.map((d) => d.channel).join(' + '), perception];
  row.replaceChildren(...cells.map((text) => Object.assign(document.createElement('td'), { textContent: text })));
  return row;
}));
// Estilos de HUD (decisión 25): caza (por defecto), holográfico o sin HUD; se cambian en directo.
const HUD_STYLES = ['fighter', 'holo', 'none'];
/** Color de la mira 3D del cristal según el estilo (coincide con --hud de the-eternal.css). */
const RETICLE_COLORS = { fighter: '#8dff8a', holo: '#33e6ff' };
function applyHudStyle() {
  const style = $('hud-style').value;
  for (const name of HUD_STYLES) document.body.classList.toggle(`hud-${name}`, style === name);
  ship?.setReticle({ visible: style !== 'none', color: RETICLE_COLORS[style] });
}
listen($('hud-style'), 'change', applyHudStyle);
listen($('quality'), 'change', () => { quality.setMode($('quality').value); applyQuality(); });
applyHudStyle();
// Paneles del HUD: uno abierto a la vez. Se cierran con Esc, con clic fuera o con su pestaña,
// y el foco vuelve a la pestaña que lo abrió. Info es el #help del host (atajo ?).
const panelButtons = [...document.querySelectorAll('.hud-tab[aria-controls]')];
let openButton = null;
function openPanel(button) {
  if (openButton && openButton !== button) closePanel({ returnFocus: false });
  if (!button) return;
  openButton = button;
  button.setAttribute('aria-expanded', 'true');
  const panel = $(button.getAttribute('aria-controls'));
  panel.hidden = false;
  panel.querySelector('h2')?.focus({ preventScroll: true });
}
function closePanel({ returnFocus = true } = {}) {
  if (!openButton) return;
  const button = openButton;
  openButton = null;
  button.setAttribute('aria-expanded', 'false');
  $(button.getAttribute('aria-controls')).hidden = true;
  if (returnFocus) button.focus();
}
function togglePanel(button) { if (openButton === button) closePanel(); else openPanel(button); }
function toggleHelp() { togglePanel($('help-toggle')); }
for (const button of panelButtons) listen(button, 'click', () => togglePanel(button));
listen(document, 'pointerdown', (event) => {
  if (!openButton) return;
  const panel = $(openButton.getAttribute('aria-controls'));
  if (!panel.contains(event.target) && !openButton.contains(event.target)) closePanel({ returnFocus: false });
});
listen(document, 'keydown', (event) => {
  if (event.key === 'Escape' && openButton) { event.preventDefault(); closePanel(); }
});
// Vuelo: se mantiene pulsado mientras la tecla esté abajo. No cuenta escribiendo en un control ni con
// Ctrl/Cmd/Alt; al perder el foco la ventana se sueltan todas (si no, la nave seguiría sola).
function flightKey(event, down) {
  const name = FLIGHT_KEYS[event.key.toLowerCase()];
  if (!name || !ship?.active || $('defeated').open) return;
  if (down && (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, select, textarea'))) return;
  flightKeys[name] = down;
}
listen(document, 'keydown', (event) => flightKey(event, true));
listen(document, 'keyup', (event) => flightKey(event, false));
listen(window, 'blur', () => { releaseFlightKeys(); head?.release(); });
// Mirar dentro de la cabina (decisión 45): arrastrar sobre la escena gira la cabeza; al soltar vuelve al frente.
// Solo en modo nave (fuera, el arrastre es la órbita del host). setPointerCapture: el arrastre sigue fuera del lienzo.
let looking = false;
listen(canvas, 'pointerdown', (event) => {
  if (!ship?.active || event.button !== 0) return;
  looking = true;
  canvas.setPointerCapture(event.pointerId);
});
listen(canvas, 'pointermove', (event) => { if (looking) head?.drag(event.movementX, event.movementY); });
const stopLooking = () => { if (looking) { looking = false; head?.release(); } };
listen(canvas, 'pointerup', stopLooking);
listen(canvas, 'pointercancel', stopLooking);
listen(document, 'keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if ($('defeated').open) return; // en "Defeated" solo cuenta Try again (Enter o Space sobre el botón)
  const element = event.target;
  if (element.closest('input, select, textarea, [contenteditable="true"]')) return;
  if ((event.code === 'Space' || event.key === ' ') && element.closest('button, summary, a')) return;
  const key = event.key.toLowerCase();
  const actions = {
    // En modo nave Space es "subir" (decisión 20), así que Play/Pausa va con P; fuera, Space es Play como en el host.
    ' ': () => { if (!ship?.active && !$('play').disabled) void transport.toggle(); },
    p: () => { if (!$('play').disabled) void transport.toggle(); },
    n: () => setShipMode(!ship?.active),
    l: () => transport.setLoop(!transport.audio.loop),
    m: () => transport.setMuted(!transport.muted),
    arrowleft: () => transport.seek(transport.audio.currentTime - 5),
    arrowright: () => transport.seek(transport.audio.currentTime + 5),
    arrowup: () => transport.setGain(transport.gain + 0.05),
    arrowdown: () => transport.setGain(transport.gain - 0.05),
    r: reset,
    u: () => setUniverse($('universe').getAttribute('aria-pressed') !== 'true'),
    '?': toggleHelp,
  };
  if (!actions[key]) return;
  event.preventDefault();
  if (event.repeat && !key.startsWith('arrow')) return;
  actions[key]();
});
listen(document, 'visibilitychange', () => { lastFrame = performance.now(); clearHistory(); releaseFlightKeys(); });

async function loadKernel() {
  try {
    const response = await fetch(kernelUrl);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    // ArrayBuffer also works on simple static hosts with an incorrect Wasm MIME type.
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    if (disposed) return;
    for (const name of KERNEL_EXPORTS) {
      if (typeof instance.exports[name] !== 'function') throw Error(`Missing kernel export: ${name}`);
    }
    kernel = instance.exports;
    flight = createFlight(kernel);
    head = createHeadLook(kernel);
    combat = createCombat(kernel);
    presetDriver = createPresetDriver(kernel, $('preset').value);
  } catch (error) {
    fatalError = `Rust/Wasm could not load (${error.message}). Run node src/visualizers/the-eternal/scripts/build-wasm.mjs, serve over HTTP, and reload.`;
  }
  renderTransport();
}

/**
 * Contraataque (A3, paso 2): en la furia, un planeta por onset hacia donde está la nave. counterattack.js
 * decide; aquí solo se mueven las mallas (planets.js): sueltas al volar, pegadas a su hueso al volver.
 */
function updateCounter(onset, delta, shipAt) {
  const planets = visualizer?.planets ?? [];
  if (!counter && planets.length) counter = createCounterAttack({ radii: planets.map((p) => p.radius) });
  if (!counter || !ship?.active) return;
  counterState = counter.update({
    delta, fury: combatState.fury, onset, ship: shipAt, reducedMotion: $('motion').checked,
    homes: planets.map((p) => homeWorld(p, homeScratch).toArray()),
  });
  if (counterState.hit) planetHits++;
  if (counterState.defeated && !$('defeated').open) showDefeat();
  for (const state of counterState.planets) {
    const planet = planets[state.index];
    if (state.state === 'home') { if (planet.mesh.parent !== planet.bone) dockPlanet(planet); continue; }
    releasePlanet(planet, scene);
    planet.mesh.position.fromArray(state.position);
    planet.mesh.scale.setScalar(planet.baseScale * state.scale);
    planet.mesh.visible = state.visible;
  }
}

function animate(now) {
  if (disposed) return;
  frameId = requestAnimationFrame(animate);
  // rAF owns drawing cadence only — never schedule sound from this clock.
  const delta = clamp((now - lastFrame) / 1000, 0, 0.1);
  lastFrame = now;
  lastDisplayDelta = delta;
  motionTime += delta;
  if (document.hidden || contextLost) return;
  // Rendimiento: cada intervalo de frame alimenta el p95; si Auto baja de nivel, se aplica aquí.
  quality.sample(delta);
  if (visualizer && quality.level !== appliedQuality) applyQuality();
  const time = transport.audio.currentTime || 0;
  let shipAt = null; // posición de la nave en este frame (para el contraataque)
  const raw = transport.features();
  Object.assign(features, raw, rhythm.update({ ...raw, time, delta }));
  if (kernel) {
    const release = Math.max(Number($('smoothing').value), $('motion').checked ? REDUCED_MOTION_RELEASE_S : 0);
    for (const name of ['rms', 'bass', 'mid', 'high']) {
      smoothed[name] = kernel.envelope(smoothed[name], features[name], delta, ATTACK_S, release);
    }
    // El módulo solo recibe características envueltas (0..1) y valores Designed acotados.
    Object.assign(features, smoothed);
    // Onset de graves (rhythm.js del host, beatPulse = 1 en el onset) → pulso del universo, con mi envolvente.
    onsetEnvelope = kernel.envelope(onsetEnvelope, features.beatPulse, delta, ONSET_ATTACK_S, ONSET_RELEASE_S);
    values = {
      // RMS → brillo de ojos y Sun, con umbral 0,1 y curva cuadrática (Designed).
      glow: kernel.glow(boosted('rms'), 0.1, 2),
      onsetPulse: onsetEnvelope,
      // Botón Universe (decisión 29): apagado = estrellas quietas para fijarse solo en la criatura.
      universeStill: $('universe').getAttribute('aria-pressed') !== 'true',
      // RMS → brillo de las estrellas; agudos → titileo. Curvas no lineales de Rust (Designed).
      starGlow: kernel.shape(boosted('rms'), 0.1, 2),
      twinkle: kernel.shape(boosted('high'), 0.15, 2),
      // Impactos y furia (A2, paso 5): retroceso de la parte golpeada, furia al llegar a 0.
      combat: combatState,
      // Preset activo → canales de la criatura. Cada preset tiene sus propias envolventes, así que lee la
      // energía cruda (con la ganancia de entrada), no la ya suavizada por el control "Release time".
      // onset y BPM salen del BeatTracker del host: palmada en cada onset y aleteo cada 2 golpes.
      channels: presetDriver.update({
        features: { rms: boosted('rms', raw), onset: features.beatPulse },
        delta, preset: $('preset').value, reducedMotion: $('motion').checked, bpm: features.bpm,
      }),
    };
  }
  // Derrota (decisión 62): la escena se queda congelada (se sigue dibujando, pero nada se mueve) y la música sigue.
  const frozen = $('defeated').open;
  if (!frozen) visualizer?.update({ values, time, motionTime, delta, reducedMotion: $('motion').checked });
  // Modo nave: el vuelo coloca la nave apuntando a la criatura, el ratón gira la cabeza (la cámara) y la
  // palanca sigue la velocidad (decisiones 40, 45 y 46).
  if (ship?.active && flight && head && !frozen) {
    // Apunta al torso real (aimPoint), no al centro de la caja: desde la espalda caería fuera del cuerpo.
    const aim = visualizer?.aimPoint(aimPoint)?.toArray();
    // Aturdido (A3): mandos más lentos mientras dura (counterState es el del frame anterior).
    const pose = flight.update({ keys: flightKeys, delta, aim, slow: counterState.stunned });
    shipAt = pose.position;
    const { azimuth, distance } = flight.motion;
    const look = head.update(delta);
    ship.update({ pose, head: look, stick: { x: azimuth, y: distance }, delta });
    camera.rotateZ(stunWobble(counterState.stunned, motionTime, $('motion').checked)); // tambaleo (0 con movimiento reducido)
    camera.position.add(explosion.shake(shakeOffset)); // sacudida de la mega explosión (0 con movimiento reducido)
  }
  // Disparos (paso 4 de A2): solo en modo nave y con la música sonando. Láser en cada onset de graves hacia
  // una parte del cuerpo; trazadoras con la energía hacia el torso. firing.js decide, weapons.js dibuja.
  const fired = firing.update({
    onsetPulse: features.beatPulse, energy: clamp(raw.rms * INPUT_GAIN.rms), time, delta,
    // Furia = momento de defensa (decisión 67): la nave no dispara, solo se mueve para esquivar.
    active: Boolean(ship?.active && transport.playing && !(combatState.fury > 0) && !frozen), reducedMotion: $('motion').checked,
  });
  if (fired.lasers.length || fired.tracers) {
    ship.muzzles(guns);
    for (const laser of fired.lasers) {
      const target = visualizer?.partPosition(laser.part, hitPoint);
      if (!target) continue;
      weapons.fireLaser(guns, target, laser.flash);
      weapons.impact(target, laser.flash);
      combat?.hit(laser.part);
      ship.flashGuns({ flash: laser.flash, reducedMotion: $('motion').checked });
      shots.lasers++; shots.flashes += Number(laser.flash); shots.lastPart = laser.part;
    }
    const aim = visualizer?.aimPoint(hitPoint);
    if (aim && fired.tracers && quality.settings.tracers) { weapons.spawnTracers(fired.tracers, guns, aim); shots.tracers += fired.tracers; }
  }
  if (!frozen) {
    // Las trazadoras que llegan rozan a la criatura (A3, decisión 70): poco daño, sin retroceso.
    const grazes = weapons?.update(delta, $('motion').checked) ?? 0;
    if (grazes) combat?.graze(grazes);
    if (combat) combatState = combat.update({ delta, active: Boolean(ship?.active && transport.playing) });
    updateCounter(fired.onset, delta, shipAt);
  }
  $('stun-edge').style.setProperty('--stun', ship?.active ? counterState.stunned.toFixed(3) : '0');
  ship?.setDisplay({ health: combatState.health, bpm: features.bpm, fury: combatState.fury, hearts: counterState.hearts }); // pantallas de la cabina
  // Mega explosión al perder toda la vida (decisión 57), desde el torso; justo después, la furia.
  if (combatState.exploded) {
    const at = visualizer?.aimPoint(hitPoint);
    if (at) { explosion.trigger(at, $('motion').checked); explosions++; }
  }
  if (!frozen) explosion?.update(delta, $('motion').checked);
  if ($('drift').checked && !$('motion').checked && !ship?.active) {
    placeCamera(Math.sin(time * 0.07) * features.rms * 0.12);
    orbit?.update();
  }
  if (renderer) renderer.render(scene, camera);
  frameCount++;
  if (now - fpsStart >= 1000) {
    fps = Math.round(frameCount * 1000 / (now - fpsStart));
    $('fps-readout').textContent = `${fps} FPS · p95 ${quality.p95 ? Math.round(quality.p95) : '—'} ms · WebGL2`;
    frameCount = 0; fpsStart = now;
  }
  if (now - lastReadout > 100) {
    for (const name of ['rms', 'bass', 'mid', 'high']) {
      $(`${name}-meter`).value = features[name];
      // El indicador circular del HUD lee la misma lectura (variable CSS --level, 0..1).
      $(`${name}-meter`).closest('.gauge')?.style.setProperty('--level', features[name].toFixed(3));
      $(`${name}-output`).textContent = `${Math.round(features[name] * 100)}%`;
    }
    $('bpm-output').textContent = features.bpm ? `${features.bpm} BPM` : '— BPM';
    // Barra de vida (modo nave): <meter> nativo, el lector de pantalla lee su valor.
    $('health-meter').value = combatState.health;
    $('health-output').textContent = `${Math.round(combatState.health * 100)}%`;
    $('fury-label').hidden = !(combatState.fury > 0);
    renderHearts(counterState.hearts);
    const clocks = transport.clocks(now, delta);
    const clockEl = $('clock-readout');
    if (clockEl) {
      if (!clocks.ready) {
        clockEl.textContent = 'Clocks: AudioContext starts on Play';
      } else {
        clockEl.textContent = `Clocks · track ${clocks.trackTimeSeconds.toFixed(2)}s · context ${clocks.contextTimeSeconds.toFixed(2)}s · present ${clocks.presentationContextSeconds.toFixed(2)}s (${clocks.presentationMode}) · Δ ${clocks.displayDeltaSeconds.toFixed(3)}s`;
      }
    }
    lastReadout = now;
  }
}
function dispose() {
  if (disposed) return;
  disposed = true;
  cancelAnimationFrame(frameId);
  events.abort();
  observer.disconnect();
  orbit?.dispose();
  visualizer?.dispose();
  ship?.dispose();
  shipEnvironment?.dispose();
  weapons?.dispose();
  explosion?.dispose();
  renderer?.dispose();
  transport.dispose();
  delete window.eternalTest;
  delete window.eternalDefeat;
}
listen(window, 'pagehide', (event) => { if (!event.persisted) dispose(); });
if (import.meta.hot) import.meta.hot.dispose(dispose);
// Opt-in read-only diagnostics. No file contents or recording, inspired by First Light.
if (new URLSearchParams(location.search).has('test')) {
  // Atajo del e2e de la derrota: pierde los 3 corazones al instante (solo con ?test=1).
  window.eternalDefeat = () => counter?.defeat();
  window.eternalTest = () => ({
    ready: Boolean(kernel && renderer), state: transport.state, playing: transport.playing,
    time: transport.audio.currentTime, motionTime, duration: transport.duration, gain: transport.gain,
    loop: transport.audio.loop, muted: transport.muted, features: { ...features }, values: { ...values },
    reducedMotion: $('motion').checked, camera: camera.position.toArray(), shipMode: Boolean(ship?.active), flight: flight?.state, stick: flight?.motion, shots: { ...shots }, planets: visualizer?.planets.length ?? 0, planetRadii: visualizer?.planets.map((p) => +p.radius.toFixed(3)), planetDrift: visualizer?.planetDrift?.() ?? 0, combat: { health: combatState.health, fury: combatState.fury, furies: combatState.furies }, explosions,
    quality: { mode: quality.mode, level: quality.level, p95: quality.p95, pixelRatio: renderer?.getPixelRatio(), stars: scene.getObjectByName('stars')?.count },
    counter: { hearts: counterState.hearts, stunned: counterState.stunned, defeated: counterState.defeated, hits: planetHits, flying: counterState.planets.filter((p) => p.state !== 'home').length },
    openPanel: openButton?.getAttribute('aria-controls') ?? null,
    drawCalls: renderer?.info.render.calls, geometries: renderer?.info.memory.geometries, fps,
    contextState: transport.context?.state, graphGain: transport.volume?.gain.value,
    clocks: transport.clocks(performance.now(), lastDisplayDelta),
  });
}
resize();
motionChanged();
renderTransport();
void loadKernel();
frameId = requestAnimationFrame(animate);
