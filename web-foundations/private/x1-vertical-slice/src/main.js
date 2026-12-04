// Startup, kernel loading and the single frame loop. Web Audio measures (audio.js), Rust
// decides (signal.js and the swarm inside the visualizer), Three.js draws (visualizers/).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { AudioTransport } from './audio.js';
import { createSignal, SIGNAL_EXPORTS } from './signal.js';
import { createQuality, createRenderer, QUALITY_EXPORTS } from './render.js';
import { createVisualizer } from './visualizers/night-sanctuary.js';
import { CAMERA_EXPORTS, createCameraRig } from './camera.js';
import { $, renderReadings, renderTransport, settings, THAIS_URL, wireControls } from './controls.js';
import './style.css';

const BASE = import.meta.env.BASE_URL;
const KERNEL_EXPORTS = [...SIGNAL_EXPORTS, ...QUALITY_EXPORTS, ...CAMERA_EXPORTS, 'swarm_new', 'swarm_step', 'swarm_free'];
const FLASH_LOG = 32;
const canvas = $('scene');
const events = new AbortController();
const listen = (target, type, callback, options) => target.addEventListener(type, callback, { ...options, signal: events.signal });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const params = new URLSearchParams(location.search);

let kernel, signal, quality, renderer, rig, visualizer, fatalError, frameId, tier;
// Test-only (?quality=low|high): force a tier, as the removed Low quality checkbox did.
const manualQuality = { low: 1, high: 0 }[params.get('quality')] ?? -1;
let qualityNote = '';
// Test-only (?test&storm=1.5): the removed Storm intensity slider, so e2e can reach the peak.
const testStorm = params.has('test') ? Number(params.get('storm') ?? NaN) : NaN;
// The song the menu shows; ?track=fixture keeps the test tone (tests and the A1 protocol).
let track = params.get('track') === 'fixture' ? 'fixture' : 'thais';
let revealReady = false; // the models settled (loaded or failed): the fog may lift
let gpu = '', software = false;
let modelState = 'waiting for kernel', modelError = '';
let disposed = false, contextLost = false, lastLightning = 0;
let values = null; // null = step once even while paused (after load or reset)
const flashTimes = [], lightningTimes = [];
let lastFrame = performance.now(), frameCount = 0, fpsStart = lastFrame, fps = 0, lastReadout = 0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);

// Forget every envelope and the strike lockout: seek event, file change, reset. Rust also
// resets itself when media time jumps (loop wrap) and reports it as values.jumped.
function clearHistory() {
  signal?.reset();
  values = null;
  flashTimes.length = 0;
  lightningTimes.length = 0;
}
const transport = new AudioTransport({ fixtureUrl: `${BASE}audio/fixture-tone.wav`, onChange: showTransport, onDiscontinuity: clearHistory });

function showTransport() {
  const status = fatalError || (!kernel ? 'Loading Rust/Wasm…' : [transport.message, modelError, qualityNote].filter(Boolean).join(' · '));
  renderTransport(transport, {
    status,
    error: Boolean(fatalError) || transport.state === 'error' || Boolean(modelError && modelState === 'error'),
    playable: Boolean(kernel && renderer && !contextLost && !fatalError),
    track,
  });
}

function resize() {
  if (!renderer || disposed) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height);
  camera.aspect = renderer.aspect; // the band between the letterbox bars
  camera.updateProjectionMatrix();
  visualizer?.resize({ width, height, pixelRatio: renderer.renderer.getPixelRatio() });
}

try {
  renderer = createRenderer({ canvas, scene, camera, THREE });
  gpu = gpuName(renderer.renderer.getContext());
  // ?test&models forces the models on a software renderer (e2e only: the missing-model test).
  software = !params.has('models') && /swiftshader|llvmpipe|softpipe|software/i.test(gpu);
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
  showTransport();
});
listen(canvas, 'webglcontextrestored', () => {
  contextLost = false;
  $('render-error').hidden = true;
  lastFrame = performance.now();
  resize();
  showTransport();
});

// Copy Rust's tier, letterbox and reveal into the renderer and the visualizer.
function applyQuality(next) {
  tier = next;
  if (renderer.setQuality(tier)) visualizer?.setQuality(tier);
  if (renderer.setLetterbox(tier.letterbox)) resize();
  const note = tier.announce ? 'Low-quality mode for smoother playback' : '';
  if (note !== qualityNote) { qualityNote = note; showTransport(); }
}
const stepQuality = (interval) => {
  const { width, height } = canvas.getBoundingClientRect();
  return quality.step({
    interval, playing: transport.playing, width, height, pixelRatio: devicePixelRatio, manual: manualQuality,
    ready: revealReady, reducedMotion: motionPreference.matches,
  });
};

function reset() {
  transport.reset();
  clearHistory();
}
const hud = wireControls({ listen, transport, onReset: reset, onTrack: (next) => { if (next) track = next; showTransport(); } });
if (track === 'thais') transport.useThaisTheme(THAIS_URL);
listen(document, 'visibilitychange', () => { lastFrame = performance.now(); });

async function loadKernel() {
  try {
    const response = await fetch(`${BASE}wasm/visualizer_kernel.wasm`);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    // ArrayBuffer also works on simple static hosts with an incorrect Wasm MIME type.
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    if (disposed) return;
    for (const name of KERNEL_EXPORTS) if (!(name in instance.exports)) throw Error(`Missing kernel export: ${name}`);
    kernel = instance.exports;
    signal = createSignal(kernel);
    quality = createQuality(kernel);
    if (renderer) rig = createCameraRig(kernel, camera, canvas, listen);
    if (renderer) startScene();
  } catch (error) {
    fatalError = `Rust/Wasm could not load (${error.message}). Run npm run build, serve over HTTP, and reload.`;
  }
  showTransport();
}

// Which device draws. A software renderer (no graphics card in use) cannot draw the forest at
// a usable frame rate (1 fps measured), so it gets the light scene only.
function gpuName(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

function startScene() {
  const decoder = new DRACOLoader().setDecoderPath(`${BASE}draco/`);
  const loader = new GLTFLoader().setDRACOLoader(decoder);
  const tier = stepQuality(0); // decides the starting tier (narrow screens start low)
  visualizer = createVisualizer({
    scene, THREE, features: null,
    options: { kernel, models: !software, loadModel: (url) => loader.loadAsync(url), quality: tier.high ? 'high' : 'low', modelBase: `${BASE}models/` },
  });
  applyQuality(tier);
  modelState = software ? 'skipped' : 'loading';
  if (software) modelError = 'No graphics card in use: showing a lighter scene without the forest and Titania.';
  visualizer.ready.then(
    () => { if (!software) modelState = 'ready'; },
    (error) => { modelState = 'error'; modelError = error.message; showTransport(); },
  ).finally(() => { decoder.dispose(); revealReady = true; }); // both model loads have settled
}

function animate(now) {
  if (disposed) return;
  frameId = requestAnimationFrame(animate);
  const delta = (now - lastFrame) / 1000; // raw: Rust caps it at 0.1 s
  lastFrame = now;
  if (document.hidden || contextLost || !signal) return;
  if (renderer) applyQuality(stepQuality(delta));
  const time = transport.audio.currentTime || 0;
  const { storm: defaultStorm, release, reducedMotion } = settings(motionPreference);
  const storm = Number.isFinite(testStorm) ? testStorm : defaultStorm;
  hud.update();
  // Paused means frozen: the signal only advances while audio plays (or once after a reset).
  if (transport.playing || !values) {
    transport.read(signal.waveform, signal.spectrum);
    values = signal.step({
      sampleRate: transport.context?.sampleRate ?? 48000, fftSize: transport.analyser?.fftSize ?? 2048,
      time, delta, storm, release, reducedMotion,
    });
    if (values.jumped) { flashTimes.length = 0; lightningTimes.length = 0; }
    if (values.flash) { flashTimes.push(time); if (flashTimes.length > FLASH_LOG) flashTimes.shift(); }
    // A bolt starts the frame after its flash (the rise begins at 0): log the flash's time.
    if (values.lightning > 0 && lastLightning < 0.05 && values.lightning > lastLightning) {
      lightningTimes.push(flashTimes.at(-1) ?? time);
      if (lightningTimes.length > FLASH_LOG) lightningTimes.shift();
    }
    lastLightning = values.lightning;
  }
  // The camera eases on wall-clock delta even while paused; media time drives its drift.
  rig?.step({ time, delta, reducedMotion, aspect: renderer?.aspect ?? 1 });
  visualizer?.update({ values, time, delta, reducedMotion, fogScale: tier?.fogScale ?? 1 });
  renderer?.render();
  frameCount++;
  if (now - fpsStart >= 1000) {
    fps = Math.round(frameCount * 1000 / (now - fpsStart));
    frameCount = 0; fpsStart = now;
  }
  if (now - lastReadout > 100) { renderReadings(values); lastReadout = now; } // 10 Hz is readable
}

function dispose() {
  if (disposed) return;
  disposed = true;
  cancelAnimationFrame(frameId);
  events.abort();
  observer.disconnect();
  rig?.dispose();
  hud.dispose();
  visualizer?.dispose();
  signal?.dispose();
  quality?.dispose();
  renderer?.dispose();
  transport.dispose();
  delete window.orreryTest;
}
listen(window, 'pagehide', (event) => { if (!event.persisted) dispose(); });
if (import.meta.hot) import.meta.hot.dispose(dispose);

// Rounded fingerprint of what moves: Titania, the cloth uniforms, the first 8 fireflies.
function sceneHash() {
  const titania = scene.getObjectByName('Titania');
  const cloth = titania?.material?.userData?.cloth ?? {};
  const flies = scene.getObjectByName('Fireflies')?.instanceMatrix.array.slice(0, 8 * 16) ?? [];
  const numbers = [...(titania?.position.toArray() ?? []), ...Object.values(cloth).map((u) => u.value), ...flies];
  let hash = 2166136261; // FNV-1a over the rounded numbers
  for (const char of numbers.map((n) => Math.round(n * 1e4)).join(',')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash;
}
// Opt-in read-only diagnostics (?test). No file contents or recording.
if (params.has('test')) {
  window.orreryTest = () => ({
    ready: Boolean(kernel && renderer), state: transport.state, playing: transport.playing,
    time: transport.audio.currentTime, duration: transport.duration, gain: transport.gain,
    loop: transport.audio.loop, muted: transport.muted,
    features: { ...(values?.features ?? { rms: 0, bass: 0, mid: 0, high: 0 }) },
    values: values && Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'features')),
    onsets: values?.onsets ?? 0, events: signal?.events.map((e) => e.mediaTime) ?? [], flashTimes: [...flashTimes], lightningTimes: [...lightningTimes],
    quality: renderer?.quality, composer: renderer?.composer, renderedFrames: renderer?.info.frames, modelState, sceneHash: sceneHash(), gpu, software,
    outputLatency: transport.context?.outputLatency ?? null, baseLatency: transport.context?.baseLatency ?? null,
    reducedMotion: motionPreference.matches, camera: camera.position.toArray(), hud: hud.shown, track,
    letterbox: tier?.letterbox ?? 0, reveal: tier?.reveal ?? 0, exposure: renderer?.renderer.toneMappingExposure ?? 0,
    drawCalls: renderer?.info.drawCalls, geometries: renderer?.info.geometries, fps,
    contextState: transport.context?.state, graphGain: transport.volume?.gain.value,
  });
}
resize();
showTransport();
void loadKernel();
frameId = requestAnimationFrame(animate);
