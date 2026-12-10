import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AudioTransport } from './audio.js';
import { clamp, formatTime, silence } from './features.js';
import { BeatTracker } from './rhythm.js';
import { createVisualizer } from './visualizers/traffic-light.js';
import { VIEW_TARGET as VIEW_TARGET_POINT, cameraOffset } from './camera.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const events = new AbortController();
const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: events.signal });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
$('motion').checked = motionPreference.matches;
let kernel, renderer, orbit, visualizer, fatalError;
let disposed = false;
let contextLost = false;
let smoothed = silence();
const features = silence();
const rhythm = new BeatTracker();
let values = { lamps: 0, walk: false, levels: [0, 0, 0] };
/** Previous lamp bitmask (1 red, 2 amber, 4 green), fed back into Rust select_lamps (explicit state). */
let lamps = 0;
/** Recent peak per band (bass, mid, high), fed back into Rust follow_peak (explicit state). */
let peaks = [0, 0, 0];
/** Pedestrian signal: false = wait, true = cross. Flips on detected beats; lastCross is track seconds. */
let walk = false, lastCross = -Infinity;
/** Minimum seconds between flips: skips half-beats and keeps flashing under 3/s (WCAG 2.3.1). */
const CROSS_MIN_INTERVAL = 0.34;
let lastFrame = performance.now();
/** Last display delta (seconds) — feeds clockSnapshot and Rust smooth. */
let lastDisplayDelta = 0;
let motionTime = 0;
let frameCount = 0, fpsStart = lastFrame, lastReadout = 0, fps = 0, frameId;
let cameraAngle = -8 * Math.PI / 180; // centerCamera() sets DEFAULT_ANGLE on start
const scene = new THREE.Scene();
scene.background = new THREE.Color('#22303d'); // misty night blue; must match the fog colour
scene.fog = new THREE.Fog('#22303d', 30, 70); // pushed back so the street backdrop stays grey from any orbit
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80); // far enough for the whole intersection

function clearHistory() { smoothed = silence(); lamps = 0; peaks = [0, 0, 0]; walk = false; lastCross = -Infinity; rhythm.reset(); Object.assign(features, silence(), { bpm: 0, beatPulse: 0 }); }
const transport = new AudioTransport({
  fixtureUrl: `${import.meta.env.BASE_URL}audio/fixture-tone.wav`,
  onChange: renderTransport,
  onDiscontinuity: clearHistory,
});

function renderTransport() {
  $('track-name').textContent = transport.name;
  $('status').textContent = fatalError || (!kernel ? 'Loading Rust/Wasm…' : transport.message);
  $('status').classList.toggle('error', Boolean(fatalError) || transport.state === 'error');
  $('play').disabled = !kernel || !renderer || contextLost || Boolean(fatalError);
  $('play').textContent = transport.pending ? 'Cancel' : transport.playing ? 'Pause' : 'Play';
  $('stage-play').textContent = $('play').textContent;
  $('stage-play').disabled = $('play').disabled;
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

// Intersection framing: camera back down the side street (between buildings D and E), aimed
// at the middle of the crossing so all four corner lights and crosswalks are in view.
const DEFAULT_ANGLE = -8;
const DEFAULT_ELEVATION = 22; // degrees above the horizontal (≈ the former 6.5 up, 16 back)
const MAX_ELEVATION = 70; // degrees, both above and below the light (slider and drag)
const CAMERA_SPIN_FROM = 0.06; // rms below which the audio-driven camera does not turn
const CAMERA_SPIN_FULL = 0.35; // rms at which it turns at full speed (0.4 rad/s)
const VIEW_TARGET = new THREE.Vector3(...VIEW_TARGET_POINT);
let cameraElevation = DEFAULT_ELEVATION * Math.PI / 180;
let cameraDistance = null; // straight-line distance to the target; null = the default framing
let dragging = false; // the audio-driven camera pauses while the viewer drags
let wantedDistance = 17.3; // during a drag: the distance the viewer wants, before the limits pull it in
let shownDistance = 0; // the distance the camera was last placed at, to spot a scroll or pinch zoom
// Writes both camera angles to their sliders.
function showCameraAngles() {
  const angle = Math.round(cameraAngle * 180 / Math.PI), elevation = Math.round(cameraElevation * 180 / Math.PI);
  $('angle').value = String(angle);
  $('angle-output').textContent = `${angle}°`;
  $('elevation').value = String(elevation);
  $('elevation-output').textContent = `${elevation}°`;
}
const defaultDistance = () => (camera.aspect < 0.9 ? 20 : 17.3);
// Reads the camera's turn and height angle (after a drag, so the sliders and the audio-driven
// camera continue from that view).
function readCameraAngles() {
  const offset = camera.position.clone().sub(orbit.target);
  cameraAngle = Math.atan2(offset.x, offset.z);
  cameraElevation = Math.atan2(offset.y, Math.hypot(offset.x, offset.z));
  showCameraAngles();
}
// On every drag or zoom step: the same limits as the sliders (cameraOffset), so a drag that dips
// to the street or into building A comes in, and goes back out once the view is clear. Only a
// scroll or pinch changes the distance the viewer wants: zooming in takes the new distance,
// zooming out never asks for less than before (a pulled-in camera cannot go further out anyway).
function keepInView() {
  const length = camera.position.distanceTo(orbit.target);
  if (length < shownDistance - 1e-3) wantedDistance = length;
  else if (length > shownDistance + 1e-3) wantedDistance = Math.max(wantedDistance, length);
  readCameraAngles();
  camera.position.set(...cameraOffset(cameraAngle, cameraElevation, wantedDistance)).add(orbit.target);
  shownDistance = camera.position.distanceTo(orbit.target);
}
function centerCamera() {
  cameraAngle = DEFAULT_ANGLE * Math.PI / 180;
  cameraElevation = DEFAULT_ELEVATION * Math.PI / 180;
  cameraDistance = null;
  showCameraAngles();
  if (orbit) orbit.target.copy(VIEW_TARGET);
  placeCamera(0);
  orbit?.update();
}
function placeCamera(offset) {
  // Pulled back to frame the whole intersection (17.3 straight-line, 20 on narrow screens, or
  // the viewer's own zoom); cameraOffset keeps it out of building A and above the street.
  const distance = cameraDistance ?? defaultDistance();
  camera.position.set(...cameraOffset(cameraAngle + offset, cameraElevation, distance)).add(VIEW_TARGET);
  camera.lookAt(VIEW_TARGET);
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
  renderer.shadowMap.type = THREE.VSMShadowMap; // blurred, soft-edged shadows (the sun sets the radius)
  $('fps-readout').textContent = 'WebGL2 ready';
  orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.enableDamping = false; // Deliberate input stops immediately; no frame-based inertia.
  orbit.minDistance = 4; // under the light the street limit brings it in to ~5.3 (cameraOffset)
  orbit.maxDistance = 20;
  orbit.minPolarAngle = Math.PI / 2 - MAX_ELEVATION * Math.PI / 180; // 70° above …
  orbit.maxPolarAngle = Math.PI / 2 + MAX_ELEVATION * Math.PI / 180; // … to 70° below the light
  // Dragging pauses the audio-driven camera (it stays on) and it carries on from the new view.
  orbit.addEventListener('start', () => {
    dragging = true;
    wantedDistance = cameraDistance ?? defaultDistance();
    shownDistance = camera.position.distanceTo(orbit.target);
  });
  orbit.addEventListener('change', keepInView);
  orbit.addEventListener('end', () => {
    dragging = false;
    if (wantedDistance !== (cameraDistance ?? defaultDistance())) cameraDistance = wantedDistance; // the viewer zoomed
  });
  visualizer = createVisualizer({ scene, THREE, features, options: { decalUrl: `${import.meta.env.BASE_URL}decals/stickers.svg` } });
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
listen($('stage-play'), 'click', () => void transport.toggle());
listen($('file'), 'change', () => { transport.loadFile($('file').files?.[0]); $('file').value = ''; });
listen($('fixture'), 'click', () => transport.useFixture());
listen($('thais'), 'click', () => transport.useThaisTheme(`${import.meta.env.BASE_URL}audio/thais_theme_owls_v2.mp3`));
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
listen($('elevation'), 'input', () => {
  // Tilts the view up or down; the audio-driven camera keeps turning around at the new height.
  cameraElevation = Number($('elevation').value) * Math.PI / 180;
  $('elevation-output').textContent = `${$('elevation').value}°`;
  placeCamera(0);
  orbit?.update();
});
// Keyboard camera: turn and tilt in degrees, zoom as a distance factor. Like dragging, it keeps
// the audio-driven camera on, stays within the slider and zoom limits, and works under Reduce motion.
function nudgeCamera(turn, tilt, zoom = 1) {
  const angle = cameraAngle + turn * Math.PI / 180;
  cameraAngle = Math.atan2(Math.sin(angle), Math.cos(angle)); // back into −180…180° for the slider
  const limit = MAX_ELEVATION * Math.PI / 180;
  cameraElevation = clamp(cameraElevation + tilt * Math.PI / 180, -limit, limit);
  if (zoom !== 1) {
    // Zooming in starts from the distance on screen, as a drag does (keepInView): when the street
    // or building A has pulled the camera in, the saved distance is larger and would hide the zoom.
    const from = cameraDistance ?? defaultDistance();
    cameraDistance = clamp((zoom < 1 ? Math.min(from, camera.position.distanceTo(VIEW_TARGET)) : from) * zoom, 4, 20); // orbit min/max distance
  }
  showCameraAngles();
  placeCamera(0);
  orbit?.update();
}
// Held camera keys move the camera every frame (see animate), not per key repeat. Each key adds
// to [turn, tilt, zoom]; the velocity eases towards that over 0.12 s so starts and stops are soft.
const CAMERA_KEYS = { a: [-1, 0, 0], d: [1, 0, 0], w: [0, 1, 0], s: [0, -1, 0], q: [0, 0, -1], e: [0, 0, 1] };
const KEY_TURN = 60, KEY_TILT = 40, KEY_ZOOM = 0.9; // °/s, °/s, and distance ×e^0.9 per second
const heldKeys = new Set();
let keyVelocity = [0, 0, 0];
function moveCameraByKeys(delta) {
  const target = [0, 0, 0];
  for (const key of heldKeys) CAMERA_KEYS[key].forEach((value, i) => { target[i] += value; });
  const ease = 1 - Math.exp(-delta / 0.12);
  keyVelocity = keyVelocity.map((value, i) => value + (target[i] - value) * ease);
  if (keyVelocity.every((value) => Math.abs(value) < 1e-3)) { keyVelocity = [0, 0, 0]; return; }
  const [turn, tilt, zoom] = keyVelocity;
  nudgeCamera(turn * KEY_TURN * delta, tilt * KEY_TILT * delta, Math.exp(zoom * KEY_ZOOM * delta));
}
function motionChanged() {
  $('motion-note').textContent = $('motion').checked ? 'Still form. Sound changes the light.' : 'Drag to orbit. Scroll to explore.';
  if ($('motion').checked) centerCamera();
}
listen($('motion'), 'change', motionChanged);
listen(motionPreference, 'change', () => { $('motion').checked = motionPreference.matches; motionChanged(); });
function reset() {
  transport.reset();
  $('smoothing').value = '0.08';
  $('smoothing-output').textContent = '0.08 s';
  $('motion').checked = motionPreference.matches;
  $('drift').checked = false; // the camera holds still unless the viewer opts in
  clearHistory();
  motionChanged();
  centerCamera();
}
listen($('reset'), 'click', reset);
let helpReturnFocus;
function toggleHelp() {
  const opening = $('help').hidden;
  if (opening) helpReturnFocus = document.activeElement;
  $('help').hidden = !opening;
  $('help-toggle').setAttribute('aria-expanded', String(opening));
  if (opening) {
    $('help-heading').focus({ preventScroll: true });
    $('help-heading').scrollIntoView({ block: 'start', behavior: 'instant' });
  } else {
    helpReturnFocus?.focus();
  }
}
listen($('help-toggle'), 'click', toggleHelp);
listen(document, 'keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const element = event.target;
  if (element.closest('input, select, textarea, [contenteditable="true"]')) return;
  if ((event.code === 'Space' || event.key === ' ') && element.closest('button, summary, a')) return;
  const key = event.key.toLowerCase();
  const actions = {
    ' ': () => { if (!$('play').disabled) void transport.toggle(); },
    l: () => transport.setLoop(!transport.audio.loop),
    m: () => transport.setMuted(!transport.muted),
    arrowleft: () => transport.seek(transport.audio.currentTime - 5),
    arrowright: () => transport.seek(transport.audio.currentTime + 5),
    arrowup: () => transport.setGain(transport.gain + 0.05),
    arrowdown: () => transport.setGain(transport.gain - 0.05),
    r: reset,
    '?': toggleHelp,
  };
  if (CAMERA_KEYS[key]) { event.preventDefault(); heldKeys.add(key); return; }
  if (!actions[key]) return;
  event.preventDefault();
  if (event.repeat && !key.startsWith('arrow')) return;
  actions[key]();
});
listen(document, 'keyup', (event) => heldKeys.delete(event.key.toLowerCase()));
listen(window, 'blur', () => heldKeys.clear()); // a key released in another window never sends keyup here
listen(document, 'visibilitychange', () => { lastFrame = performance.now(); clearHistory(); heldKeys.clear(); });

async function loadKernel() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}wasm/visualizer_kernel.wasm`);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    // ArrayBuffer also works on simple static hosts with an incorrect Wasm MIME type.
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    if (disposed) return;
    for (const name of ['smooth', 'select_lamps', 'follow_peak', 'relative_level']) {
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
  moveCameraByKeys(delta);
  const time = transport.audio.currentTime || 0;
  const raw = transport.features();
  Object.assign(features, raw, rhythm.update({ ...raw, time, delta }));
  // rhythm.js reports an onset as beatPulse === 1 for exactly one frame.
  if (features.beatPulse === 1 && time - lastCross >= CROSS_MIN_INTERVAL) { walk = !walk; lastCross = time; }
  if (kernel) {
    const tau = Math.max(Number($('smoothing').value), $('motion').checked ? 0.6 : 0.08);
    for (const name of ['rms', 'bass', 'mid', 'high']) smoothed[name] = kernel.smooth(smoothed[name], features[name], delta, tau);
    // The module receives only smoothed normalized features and bounded visual values.
    Object.assign(features, smoothed);
    lamps = kernel.select_lamps(lamps, features.bass, features.mid, features.high);
    // Lamp brightness: each band against its own recent peak, so tones grow brighter and dimmer.
    const bands = [features.bass, features.mid, features.high];
    peaks = peaks.map((peak, i) => kernel.follow_peak(peak, bands[i], delta));
    const levels = bands.map((band, i) => kernel.relative_level(band, peaks[i]));
    values = { lamps, walk, levels };
  }
  visualizer?.update({ values, time, motionTime, delta, reducedMotion: $('motion').checked });
  if ($('drift').checked && !$('motion').checked && !dragging) {
    // Loudness sets the turning speed, in proportion: still below rms 0.06 (typical music ~0.04),
    // then linear up to 0.4 rad/s at 0.35, so louder sound turns it visibly faster (music peaks
    // ~0.13 ≈ 5°/s, the test tone's 0.19 / 0.33 sections ≈ 10 / 21°/s). When it quietens the
    // camera stops wherever it is (no return to the default view).
    const loud = Math.min(1, Math.max(0, (features.rms - CAMERA_SPIN_FROM) / (CAMERA_SPIN_FULL - CAMERA_SPIN_FROM)));
    cameraAngle += delta * 0.4 * loud;
    cameraAngle = Math.atan2(Math.sin(cameraAngle), Math.cos(cameraAngle)); // keep it in -π..π
    showCameraAngles();
    placeCamera(0);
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
  delete window.orreryTest;
}
listen(window, 'pagehide', (event) => { if (!event.persisted) dispose(); });
if (import.meta.hot) import.meta.hot.dispose(dispose);
// Opt-in read-only diagnostics. No file contents or recording, inspired by First Light.
if (new URLSearchParams(location.search).has('test')) {
  window.orreryTest = () => ({
    ready: Boolean(kernel && renderer), state: transport.state, playing: transport.playing,
    time: transport.audio.currentTime, motionTime, duration: transport.duration, gain: transport.gain,
    loop: transport.audio.loop, muted: transport.muted, features: { ...features }, values: { ...values },
    reducedMotion: $('motion').checked, camera: camera.position.toArray(),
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
