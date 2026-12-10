import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AudioTransport } from './audio.js';
import { clamp, formatTime, silence } from './features.js';
import { BeatTracker } from './rhythm.js';
import { createVisualizer } from './visualizers/campo-de-trigo.js';
import { clockText, sunAt } from './visualizers/cielo.js';
import { FieldSounds } from './field-sounds.js';
import { Microphone } from './microphone.js';
import { PRESETS, DEFAULT_PRESET, preset, matchesPreset } from './presets.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const events = new AbortController();
const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: events.signal });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
$('motion').checked = motionPreference.matches;
let kernel, renderer, orbit, visualizer, fatalError;
let signSide = 'front'; // which face of the town sign the camera was sent to
let flight = null; // the camera's trip round the sign, while it lasts
let disposed = false;
let contextLost = false;
let smoothed = silence();
const features = silence();
const rhythm = new BeatTracker();
// Stalk spring state lives here between frames; Rust only computes the next step.
let lean = 0, leanVelocity = 0;
let values = { lean: 0, ripple: 0, glow: 0.25, assemblyTwist: 0, ripe: 1, cut: false };
// ---- The field as an instrument -------------------------------------------
// The four winds of Tierra de Campos, as the direction each one blows TO (x north, z east).
const WINDS = {
  cierzo: { to: [-1, 0], name: 'Cierzo', from: 'north' },
  solano: { to: [0, -1], name: 'Solano', from: 'east' },
  abrego: { to: [0.71, 0.71], name: 'Ábrego', from: 'south-west' },
  gallego: { to: [-0.71, 0.71], name: 'Gallego', from: 'north-west' },
};
const DEFAULT_HOUR = 20.5; // the golden evening the field was first drawn in
let hour = DEFAULT_HOUR;
let ripeness = 1; // Rust grow() state while the field is "just sown"
let handPressure = 0, handSpeed = 0, handAt = null, handMovedAt = 0;
let lastGustAt = -Infinity, lastPigeonsAt = -Infinity;
const sounds = new FieldSounds();
const microphone = new Microphone();
const SOURCE_NAMES = { bass: 'Bass band', mid: 'Mid band', high: 'High band', rms: 'RMS energy' };
const mapping = () => ({ wind: $('map-wind').value, waves: $('map-waves').value, light: $('map-light').value, growth: $('map-growth').value });
let lastFrame = performance.now();
/** Last display delta (seconds) — feeds clockSnapshot and Rust smooth. */
let lastDisplayDelta = 0;
let motionTime = 0;
let frameCount = 0, fpsStart = lastFrame, lastReadout = 0, fps = 0, frameId;
let cameraAngle = 6 * Math.PI / 180; // looking down the road, both towns in view
const scene = new THREE.Scene();
scene.background = new THREE.Color('#090f10');
scene.fog = new THREE.Fog('#090f10', 12, 28);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 250); // far enough for a horizon with no edge

function clearHistory() { smoothed = silence(); lean = 0; leanVelocity = 0; rhythm.reset(); Object.assign(features, silence(), { bpm: 0, beatPulse: 0 }); }
function startSounds() { sounds.start(); sounds.resume(); sounds.setLevel(transport.gain, transport.muted); }
const transport = new AudioTransport({
  fixtureUrl: `${import.meta.env.BASE_URL}audio/fixture-tone.wav`,
  onChange: renderTransport,
  onDiscontinuity: clearHistory,
});

function renderTransport() {
  $('track-name').textContent = transport.name;
  $('status').textContent = fatalError || (!kernel ? 'Loading Rust/Wasm…' : microphone.active ? microphone.message : transport.message);
  $('status').classList.toggle('error', Boolean(fatalError) || transport.state === 'error');
  $('play').disabled = !kernel || !renderer || contextLost || Boolean(fatalError);
  $('play').textContent = transport.pending ? 'Cancel' : transport.playing ? 'Pause' : 'Play';
  $('mute').setAttribute('aria-pressed', String(transport.muted));
  sounds.setLevel(transport.gain, transport.muted);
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
  flight = null;
  if (orbit) orbit.minDistance = 5.5;
  cameraAngle = 6 * Math.PI / 180;
  $('angle').value = '6';
  $('angle-output').textContent = '6°';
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
  const pixelRatio = Math.min(devicePixelRatio, 1.5);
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
  orbit.addEventListener('start', () => { $('drift').checked = false; flight = null; }); // a drag takes the camera back
  visualizer = createVisualizer({ scene, THREE, features, options: {} });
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

function togglePlay() { if (microphone.active) stopMicrophone(); startSounds(); void transport.toggle(); }
listen($('play'), 'click', togglePlay);
listen($('file'), 'change', () => { transport.loadFile($('file').files?.[0]); $('file').value = ''; });
listen($('fixture'), 'click', () => transport.useFixture());
listen($('thais'), 'click', () => transport.useThaisTheme(`${import.meta.env.BASE_URL}audio/thais_theme_owls_v2.mp3`));
listen($('field-track'), 'click', () => transport.useFieldTrack(`${import.meta.env.BASE_URL}audio/tierra-de-campos.mp3`));
listen($('seek'), 'input', () => transport.seek(Number($('seek').value)));
listen($('gain'), 'input', () => transport.setGain(Number($('gain').value)));
listen($('loop'), 'change', () => transport.setLoop($('loop').checked));
listen($('mute'), 'click', () => transport.setMuted(!transport.muted));
listen($('smoothing'), 'input', () => { $('smoothing-output').textContent = `${Number($('smoothing').value).toFixed(2)} s`; });
listen($('strength'), 'input', () => { $('strength-output').textContent = `${Number($('strength').value).toFixed(1)}×`; });
listen($('view-reset'), 'click', centerCamera);
// The town has a sign on each shoulder: the entry sign on the right and, across the
// road, the end-of-town sign with the name crossed out, facing those who leave.
// The signs stay still: the camera flies from one to the other, on the road side,
// and stops in front of the face that has to be read.
const SIGN_VIEW = { distance: 3.3, rise: 0.45, front: -0.35, back: Math.PI - 0.35, seconds: 1.8 };
function flyToSign(side) {
  const focus = side === 'back' ? (visualizer.exitFocus ?? visualizer.signFocus) : visualizer.signFocus;
  flyTo(focus, SIGN_VIEW[side], SIGN_VIEW.distance, SIGN_VIEW.rise);
}
// Fly to a point and stop `distance` away from it, at angle `end` around it (null:
// keep the side the camera is already on, so it comes straight towards it).
function flyTo(focus, end, distance, rise) {
  const from = camera.position.clone().sub(focus);
  const start = Math.atan2(from.x, from.z);
  if (end === null) end = start;
  while (end - start > Math.PI) end -= Math.PI * 2;
  while (start - end > Math.PI) end += Math.PI * 2;
  flight = {
    t: 0, start, end, focus,
    radius: [Math.hypot(from.x, from.z), distance],
    height: [from.y, rise],
    target: (orbit ? orbit.target.clone() : new THREE.Vector3(0, 0.1, 0)),
  };
  $('drift').checked = false;
  if (orbit) orbit.minDistance = 1.5;
  if ($('motion').checked) stepFlight(Infinity); // reduced motion: cut straight to the sign
}
function stepFlight(delta) {
  if (!flight) return;
  flight.t = Math.min(1, flight.t + delta / SIGN_VIEW.seconds);
  const k = flight.t * flight.t * (3 - 2 * flight.t);
  const mix = (a, b) => a + (b - a) * k;
  const angle = mix(flight.start, flight.end);
  const radius = mix(...flight.radius);
  camera.position.set(flight.focus.x + Math.sin(angle) * radius, flight.focus.y + mix(...flight.height), flight.focus.z + Math.cos(angle) * radius);
  const target = flight.target.clone().lerp(flight.focus, k);
  if (orbit) orbit.target.copy(target);
  camera.lookAt(target);
  if (flight.t === 1) flight = null;
}
function flipSign() {
  if (!visualizer?.signFocus) return;
  const side = signSide = signSide === 'front' ? 'back' : 'front';
  flyToSign(side);
  $('flip-sign').setAttribute('aria-pressed', String(side === 'back'));
  $('flip-sign').textContent = side === 'back' ? 'Front of the sign' : 'Round the sign';
  $('sign-status').textContent = side === 'back' ? 'Leaving Villalpando: the name is crossed out.' : 'Entering Villalpando.';
}
listen($('flip-sign'), 'click', flipSign);
// Full screen: the whole page (scene and the HUD over it), not just the canvas.
// Hidden where the browser cannot do it (iPhone Safari only allows video).
const stage = document.documentElement;
const canFullscreen = Boolean(document.fullscreenEnabled && stage?.requestFullscreen);
$('fullscreen').hidden = !canFullscreen;
function toggleFullscreen() {
  if (!canFullscreen) return;
  if (document.fullscreenElement) void document.exitFullscreen();
  else stage.requestFullscreen().catch((error) => { $('status').textContent = `Full screen was refused: ${error.message}`; });
}
listen($('fullscreen'), 'click', toggleFullscreen);
listen(document, 'fullscreenchange', () => {
  const on = document.fullscreenElement === stage;
  $('fullscreen').setAttribute('aria-pressed', String(on));
  $('fullscreen').textContent = on ? 'Exit full screen' : 'Full screen';
  canvas.focus();
});
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pressedAt;
listen(canvas, 'pointerdown', (event) => { pressedAt = [event.clientX, event.clientY]; });
listen(canvas, 'pointerup', (event) => {
  // A click, not the end of an orbit drag, on the sign turns it round.
  if (!pressedAt || Math.hypot(event.clientX - pressedAt[0], event.clientY - pressedAt[1]) > 6 || !visualizer?.pickables) return;
  const rect = canvas.getBoundingClientRect();
  pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  // The nearest thing under the pointer wins: a town sign turns round, anything
  // else with a card (traffic signs, towers, dovecotes) opens it.
  const [hit] = raycaster.intersectObjects([...visualizer.pickables, ...(visualizer.infoTargets ?? [])], false);
  if (!hit) return;
  if (hit.object.userData.info) showInfo(hit.object.userData.info);
  else { hideInfo(); flipSign(); }
});
function showInfo(info) {
  $('info-title').textContent = info.title;
  $('info-text').textContent = info.text;
  $('info-card').hidden = false;
  flyTo(info.focus, null, info.distance, Math.max(0.6, info.distance * 0.18));
}
function hideInfo() { $('info-card').hidden = true; }
listen($('info-close'), 'click', () => { hideInfo(); canvas.focus(); });
listen($('angle'), 'input', () => {
  cameraAngle = Number($('angle').value) * Math.PI / 180;
  $('angle-output').textContent = `${$('angle').value}°`;
  $('drift').checked = false;
  placeCamera(0);
  orbit?.update();
});
function motionChanged() {
  $('motion-note').textContent = $('motion').checked ? 'The wheat stays still and time stops. The music changes the light.' : handMode ? 'Drag over the wheat to part it. Press H to turn the view again.' : 'Brush the wheat with the pointer. Double-click to send a gust.';
  if ($('motion').checked) centerCamera();
}
listen($('motion'), 'change', motionChanged);
listen(motionPreference, 'change', () => { $('motion').checked = motionPreference.matches; motionChanged(); });
function reset() {
  transport.reset();
  $('motion').checked = motionPreference.matches;
  $('drift').checked = true;
  $('season').value = 'july';
  applyPreset(DEFAULT_PRESET);
  for (const [id, value] of [['map-wind', 'bass'], ['map-waves', 'rms'], ['map-light', 'high'], ['map-growth', 'rms']]) $(id).value = value;
  mappingChanged();
  seasonChanged();
  $('time-passes').checked = true;
  $('day-length').value = '12';
  setHour(DEFAULT_HOUR);
  if (handMode) toggleHand();
  clearHistory();
  motionChanged();
  centerCamera();
}
listen($('reset'), 'click', reset);
// ---- The HUD: one panel open at a time, opened from the dock ----------------------
const TABS = [...document.querySelectorAll('.hud-dock [aria-controls]')];
let panelReturnFocus;
function openPanel() { return TABS.map((tab) => $(tab.getAttribute('aria-controls'))).find((panel) => !panel.hidden); }
function togglePanel(id) {
  const opening = $(id).hidden;
  // Closing returns focus to where you were before the panels, not inside another panel.
  if (opening && !document.activeElement?.closest('.panel')) panelReturnFocus = document.activeElement;
  for (const tab of TABS) {
    const panel = $(tab.getAttribute('aria-controls'));
    const show = opening && panel.id === id;
    panel.hidden = !show;
    tab.setAttribute('aria-expanded', String(show));
  }
  if (opening) $(id).querySelector('h2')?.focus({ preventScroll: true });
  else (panelReturnFocus?.isConnected ? panelReturnFocus : canvas).focus();
}
function closePanels() { const current = openPanel(); if (current) togglePanel(current.id); }
const toggleHelp = () => togglePanel('help');
for (const tab of TABS) listen(tab, 'click', () => togglePanel(tab.getAttribute('aria-controls')));
// The panels stop just above the dock, whatever its height on this screen.
const dock = document.querySelector('.hud-dock');
const footer = document.querySelector('.seekbar');
function placePanels() {
  document.documentElement.style.setProperty('--foot', `${footer.offsetHeight}px`);
  document.documentElement.style.setProperty('--dock-top', `${dock.getBoundingClientRect().top}px`);
  document.documentElement.style.setProperty('--panel-top', `${Math.round(document.querySelector('.masthead').getBoundingClientRect().bottom + 12)}px`);
}
const hudObserver = new ResizeObserver(placePanels);
hudObserver.observe(dock); hudObserver.observe(footer); hudObserver.observe(document.querySelector('.masthead'));
listen(window, 'resize', placePanels);
placePanels();

// ---- Moods of the field ------------------------------------------------------------
for (const [name, p] of Object.entries(PRESETS)) $('preset').add(new Option(p.label, name));
$('preset').add(new Option('Your own mix', 'custom'));
$('preset').value = DEFAULT_PRESET;
function presetControls() {
  return { strength: Number($('strength').value), smoothing: Number($('smoothing').value), gusts: $('beat-gusts').checked, pigeons: $('beat-pigeons').checked, wind: $('wind-from').value, season: $('season').value };
}
function applyPreset(name) {
  const p = preset(name);
  $('strength').value = String(p.strength);
  $('strength-output').textContent = `${p.strength.toFixed(1)}×`;
  $('smoothing').value = String(p.smoothing);
  $('smoothing-output').textContent = `${p.smoothing.toFixed(2)} s`;
  $('beat-gusts').checked = p.gusts;
  $('beat-pigeons').checked = p.pigeons;
  $('wind-from').value = p.wind;
  if ($('season').value !== p.season) { $('season').value = p.season; seasonChanged(); }
  $('preset').value = Object.hasOwn(PRESETS, name) ? name : DEFAULT_PRESET;
  $('preset-note').textContent = p.note;
  showWind();
}
listen($('preset'), 'change', () => { if ($('preset').value !== 'custom') applyPreset($('preset').value); });
// Moving one of the mood's controls by hand makes the mix your own.
for (const id of ['strength', 'smoothing', 'beat-gusts', 'beat-pigeons', 'wind-from', 'season']) {
  listen($(id), id === 'strength' || id === 'smoothing' ? 'input' : 'change', () => {
    const name = $('preset').value;
    if (name !== 'custom' && !matchesPreset(name, presetControls())) {
      $('preset').value = 'custom';
      $('preset-note').textContent = 'Your own mix: pick a mood again to go back to it.';
    }
  });
}
// The compass in the HUD points where the wind of the music blows to.
function showWind() {
  const name = $('wind-from').value;
  const wind = WINDS[name];
  if (!wind) return;
  const degrees = Math.atan2(wind.to[1], wind.to[0]) * 180 / Math.PI; // x north, z east
  $('wind-arrow').setAttribute('transform', `rotate(${degrees.toFixed(1)})`);
  $('wind-name').textContent = `${wind.name} blows from the ${wind.from}`;
}
listen($('wind-from'), 'change', showWind);

// ---- Playing the field --------------------------------------------------------
function callWind(name) {
  const wind = WINDS[name];
  if (!wind || !visualizer || $('motion').checked) return;
  startSounds();
  visualizer.gust({ strength: 0.85, direction: wind.to });
  sounds.gust(0.85);
  $('sign-status').textContent = `${wind.name} crosses the field.`;
}
document.querySelectorAll('[data-wind]').forEach((button) => listen(button, 'click', () => callWind(button.dataset.wind)));
function scarePigeons() {
  if (!visualizer || $('motion').checked) return;
  startSounds();
  if (visualizer.releasePigeons()) { sounds.wings(); $('sign-status').textContent = 'The pigeons leave the dovecote.'; }
  else $('sign-status').textContent = visualizer.sky.night >= 0.5 ? 'At night the pigeons sleep in the dovecotes.' : 'The pigeons are already flying.';
}
listen($('pigeons'), 'click', scarePigeons);
let handMode = false;
function toggleHand() {
  handMode = !handMode;
  if (orbit) orbit.enableRotate = !handMode;
  $('hand-mode').setAttribute('aria-pressed', String(handMode));
  $('hand-mode').textContent = handMode ? 'Hand on' : 'Hand';
  $('motion-note').textContent = handMode ? 'Drag over the wheat to part it. Press H to turn the view again.' : 'Brush the wheat with the pointer. Double-click to send a gust.';
}
listen($('hand-mode'), 'click', toggleHand);
// The point of the field under the pointer, at the height of the ears.
const fieldPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
function fieldPoint(event) {
  if (!visualizer) return null;
  const rect = canvas.getBoundingClientRect();
  pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  fieldPlane.constant = -(visualizer.ground + 0.55);
  if (!raycaster.ray.intersectPlane(fieldPlane, hit) || Math.hypot(hit.x, hit.z) > 60) return null;
  return [hit.x, hit.z];
}
let buttonsDown = 0;
listen(canvas, 'pointermove', (event) => {
  buttonsDown = event.buttons;
  // A drag that turns the camera is not a hand on the wheat (the world slides under it).
  if (event.buttons && !handMode) { handAt = null; return; }
  const at = fieldPoint(event);
  const now = performance.now();
  if (at && handAt) {
    const seconds = Math.max(0.008, (now - handMovedAt) / 1000);
    handSpeed = Math.hypot(at[0] - handAt[0], at[1] - handAt[1]) / seconds;
  }
  handAt = at;
  handMovedAt = now;
});
listen(canvas, 'pointerleave', () => { handAt = null; handSpeed = 0; });
listen(canvas, 'pointerdown', startSounds);
listen(canvas, 'dblclick', (event) => {
  const at = fieldPoint(event);
  if (!at || $('motion').checked) return;
  startSounds();
  visualizer.gust({ strength: 0.8, at });
  sounds.gust(0.7);
});
function setHour(value) {
  hour = ((Number(value) % 24) + 24) % 24;
  showHour();
}
function dayPart() {
  const { elevation } = sunAt(hour);
  const evening = hour > 12;
  if (elevation < -12) return 'night';
  if (elevation < -4) return evening ? 'blue hour' : 'first light';
  if (elevation < 1) return evening ? 'sunset' : 'sunrise';
  if (elevation < 10) return evening ? 'golden hour' : 'early morning';
  if (elevation > 60) return 'midday';
  return evening ? 'afternoon' : 'morning';
}
let shownHour = -1;
function showHour() {
  const text = clockText(hour);
  if (document.activeElement !== $('hour')) $('hour').value = String(hour);
  $('hour-output').textContent = text;
  $('hour').setAttribute('aria-valuetext', `${text}, ${dayPart()}`);
  $('clock-pill').textContent = `${text} · ${dayPart()}`;
  shownHour = hour;
}
listen($('hour'), 'input', () => setHour($('hour').value));
function seasonChanged() {
  const season = $('season').value;
  ripeness = { sown: 0.02, may: 0.4, july: 1, stubble: 1 }[season] ?? 1;
  values.cut = season === 'stubble';
  showRipeness();
}
function showRipeness() {
  const season = $('season').value;
  $('ripe-status').textContent = season === 'stubble' ? 'Harvested: only the stubble is left.'
    : season === 'sown' ? `Ripeness ${Math.round(ripeness * 100)}%: play music to make it grow.`
    : season === 'may' ? 'Green wheat, still growing.' : 'Ripe wheat, ready for the harvest.';
}
listen($('season'), 'change', seasonChanged);
function mappingChanged() {
  const map = mapping();
  for (const target of ['wind', 'waves', 'light', 'growth']) $(`src-${target}`).textContent = SOURCE_NAMES[map[target]];
}
document.querySelectorAll('[data-map]').forEach((select) => listen(select, 'change', mappingChanged));
async function startMicrophone() {
  if (transport.playing || transport.pending) await transport.toggle();
  const ok = await microphone.start();
  $('mic').setAttribute('aria-pressed', String(ok));
  $('mic').textContent = ok ? 'Stop the microphone' : 'Listen to the microphone';
  $('track-name').textContent = ok ? 'Microphone (live)' : transport.name;
  clearHistory();
  renderTransport();
}
function stopMicrophone() {
  microphone.stop();
  $('mic').setAttribute('aria-pressed', 'false');
  $('mic').textContent = 'Listen to the microphone';
  clearHistory();
  renderTransport();
}
listen($('mic'), 'click', () => { startSounds(); if (microphone.active) stopMicrophone(); else void startMicrophone(); });
listen(document, 'keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const element = event.target;
  if (element.closest('input, select, textarea, [contenteditable="true"]')) return;
  if ((event.code === 'Space' || event.key === ' ') && element.closest('button, summary, a')) return;
  const key = event.key.toLowerCase();
  const actions = {
    ' ': () => { if (!$('play').disabled) togglePlay(); },
    1: () => callWind('cierzo'),
    2: () => callWind('solano'),
    3: () => callWind('abrego'),
    4: () => callWind('gallego'),
    p: scarePigeons,
    h: toggleHand,
    '[': () => setHour(hour - 1),
    ']': () => setHour(hour + 1),
    t: () => { $('time-passes').checked = !$('time-passes').checked; },
    l: () => transport.setLoop(!transport.audio.loop),
    m: () => transport.setMuted(!transport.muted),
    arrowleft: () => transport.seek(transport.audio.currentTime - 5),
    arrowright: () => transport.seek(transport.audio.currentTime + 5),
    arrowup: () => transport.setGain(transport.gain + 0.05),
    arrowdown: () => transport.setGain(transport.gain - 0.05),
    r: () => { hideInfo(); reset(); },
    escape: () => { hideInfo(); closePanels(); },
    '?': toggleHelp,
    v: flipSign,
    f: toggleFullscreen,
  };
  if (!actions[key]) return;
  event.preventDefault();
  if (event.repeat && !key.startsWith('arrow')) return;
  actions[key]();
});
listen(document, 'visibilitychange', () => { lastFrame = performance.now(); clearHistory(); });

async function loadKernel() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}wasm/visualizer_kernel.wasm`);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    // ArrayBuffer also works on simple static hosts with an incorrect Wasm MIME type.
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    if (disposed) return;
    for (const name of ['smooth', 'wind', 'lean_velocity', 'lean_step', 'ripple', 'sunlight', 'assembly_twist', 'grow', 'hand_pressure', 'gust']) {
      if (typeof instance.exports[name] !== 'function') throw Error(`Missing kernel export: ${name}`);
    }
    kernel = instance.exports;
  } catch (error) {
    fatalError = `Rust/Wasm could not load (${error.message}). Run npm run build, serve over HTTP, and reload.`;
  }
  renderTransport();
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
  const time = microphone.active ? motionTime : transport.audio.currentTime || 0;
  const raw = microphone.active ? microphone.features() : transport.features();
  const beat = rhythm.update({ ...raw, time, delta });
  const onset = beat.beatPulse === 1 && features.beatPulse !== 1;
  Object.assign(features, raw, beat);
  const still = $('motion').checked;
  // The day passes on the animation clock, never on the audio clock.
  if ($('time-passes').checked && !still) setHour(hour + delta * 24 / (Number($('day-length').value) * 60));
  else if (shownHour !== hour) showHour();
  if (kernel) {
    const tau = Math.max(Number($('smoothing').value), $('motion').checked ? 0.6 : 0.08);
    for (const name of ['rms', 'bass', 'mid', 'high']) smoothed[name] = kernel.smooth(smoothed[name], features[name], delta, tau);
    // The module receives only smoothed normalized features and bounded visual values.
    Object.assign(features, smoothed);
    // Bass is the wind: Rust turns it into a target lean and moves the stalks there like a spring.
    // What moves what: the listener chooses which band plays each part of the field.
    const map = mapping();
    leanVelocity = kernel.lean_velocity(lean, leanVelocity, kernel.wind(features[map.wind], Number($('strength').value)), delta);
    lean = kernel.lean_step(lean, leanVelocity, delta);
    // The music makes a sown field grow; silence leaves it as it is (Rust grow).
    if ($('season').value === 'sown') {
      const before = Math.round(ripeness * 100);
      ripeness = kernel.grow(ripeness, features[map.growth], delta);
      if (Math.round(ripeness * 100) !== before) showRipeness();
    }
    // Your hand: pressure rises with the speed of the pointer and lets go slowly.
    if (performance.now() - handMovedAt > 90) handSpeed = 0;
    handPressure = kernel.hand_pressure(handPressure, still ? 0 : handSpeed, delta);
    if (handAt && handPressure > 0.02 && visualizer) visualizer.touch({ x: handAt[0], z: handAt[1], pressure: handPressure });
    sounds.rustle(handAt ? handPressure : 0);
    // A strong beat sends a gust from the wind; a very loud one scares the pigeons.
    if (onset && !still && visualizer) {
      const strength = kernel.gust(raw.bass);
      if ($('beat-gusts').checked && strength > 0 && motionTime - lastGustAt > 0.45) {
        visualizer.gust({ strength, direction: WINDS[$('wind-from').value].to });
        lastGustAt = motionTime;
      }
      if ($('beat-pigeons').checked && raw.bass > 0.45 && motionTime - lastPigeonsAt > 25 && visualizer.releasePigeons()) {
        sounds.wings();
        lastPigeonsAt = motionTime;
      }
    }
    // Mids rattle the town sign on its clamps (Rubén's assembly_twist, scaled down in the scene).
    values = { lean, ripple: kernel.ripple(features[map.waves]), glow: kernel.sunlight(features[map.light]), assemblyTwist: kernel.assembly_twist(features.mid), beat: features.beatPulse ?? 0, ripe: ripeness, cut: values.cut };
  }
  visualizer?.update({ values, time, motionTime, delta, reducedMotion: still, hour, windDir: WINDS[$('wind-from').value].to });
  if (flight) { stepFlight(delta); orbit?.update(); }
  if ($('drift').checked && !$('motion').checked) {
    placeCamera(Math.sin(time * 0.07) * features.rms * 0.12);
    orbit?.update();
  }
  if (renderer) renderer.render(scene, camera);
  frameCount++;
  if (now - fpsStart >= 1000) {
    fps = Math.round(frameCount * 1000 / (now - fpsStart));
    $('fps-readout').textContent = `${fps} FPS · WebGL2`;
    frameCount = 0; fpsStart = now;
  }
  if (now - lastReadout > 100) {
    for (const name of ['rms', 'bass', 'mid', 'high']) {
      $(`${name}-meter`).value = features[name];
      $(`${name}-output`).textContent = `${Math.round(features[name] * 100)}%`;
    }
    $('bpm-output').textContent = features.bpm ? `${features.bpm} BPM` : '— BPM';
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
  renderer?.dispose();
  transport.dispose();
  sounds.dispose();
  microphone.stop();
  delete window.orreryTest;
}
listen(window, 'pagehide', (event) => { if (!event.persisted) dispose(); });
if (import.meta.hot) import.meta.hot.dispose(dispose);
// Opt-in read-only diagnostics. No file contents or recording, inspired by First Light.
if (new URLSearchParams(location.search).has('test')) {
  window.__scene = scene;
  window.__view = () => ({ camera, orbit });
  window.orreryTest = () => ({
    ready: Boolean(kernel && renderer), state: transport.state, playing: transport.playing,
    time: transport.audio.currentTime, motionTime, duration: transport.duration, gain: transport.gain,
    loop: transport.audio.loop, muted: transport.muted, features: { ...features }, values: { ...values },
    reducedMotion: $('motion').checked, camera: camera.position.toArray(), signSide, hour, ripeness, preset: $('preset').value, handPressure, sky: visualizer?.sky ? { ...visualizer.sky } : null, pigeons: visualizer?.pigeons.flying,
    drawCalls: renderer?.info.render.calls, geometries: renderer?.info.memory.geometries, fps,
    contextState: transport.context?.state, graphGain: transport.volume?.gain.value,
    clocks: transport.clocks(performance.now(), lastDisplayDelta),
  });
}
resize();
showHour();
mappingChanged();
showWind();
motionChanged();
renderTransport();
void loadKernel();
frameId = requestAnimationFrame(animate);
