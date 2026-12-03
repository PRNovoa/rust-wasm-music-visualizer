// Startup, kernel loading and the single frame loop. Web Audio measures (audio.js), Rust
// decides (signal.js and the swarm inside the visualizer), Three.js draws (visualizers/).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { AudioTransport } from './audio.js';
import { createSignal, SIGNAL_EXPORTS } from './signal.js';
import { createVisualizer } from './visualizers/night-sanctuary.js';
import { createCameraRig } from './camera.js';
import { $, renderTransport, resetSliders, settings, wireControls } from './controls.js';
import { clamp } from './util.js';
import './style.css';

const BASE = import.meta.env.BASE_URL;
const KERNEL_EXPORTS = [...SIGNAL_EXPORTS, 'swarm_new', 'swarm_step', 'swarm_free'];
const FLASH_LOG = 32;
const canvas = $('scene');
const events = new AbortController();
const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: events.signal });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
$('motion').checked = motionPreference.matches;

let kernel, signal, renderer, rig, visualizer, fatalError, frameId;
let gpu = '', software = false;
let modelState = 'waiting for kernel', modelError = '';
let disposed = false, contextLost = false;
let values = null; // null = step once even while paused (after load or reset)
let previousTime = 0;
const flashTimes = [];
let lastFrame = performance.now(), frameCount = 0, fpsStart = lastFrame, lastReadout = 0, fps = 0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);

// Forget every envelope and the strike lockout: seek, file change, loop wrap, reset.
function clearHistory() {
  signal?.reset();
  values = null;
  flashTimes.length = 0;
}
const transport = new AudioTransport({ fixtureUrl: `${BASE}audio/fixture-tone.wav`, onChange: showTransport, onDiscontinuity: clearHistory });

function showTransport() {
  const status = fatalError || (!kernel ? 'Loading Rust/Wasm…' : [transport.message, modelError].filter(Boolean).join(' · '));
  renderTransport(transport, {
    status,
    error: Boolean(fatalError) || transport.state === 'error',
    playable: Boolean(kernel && renderer && !contextLost && !fatalError),
  });
}

function resize() {
  if (!renderer || disposed) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  const narrowChanged = (camera.aspect < 0.9) !== (width / height < 0.9);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if (narrowChanged) rig?.center();
  visualizer?.resize({ width, height, pixelRatio });
}

try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  $('fps-readout').textContent = 'WebGL2 ready';
  gpu = gpuName(renderer.getContext());
  software = /swiftshader|llvmpipe|softpipe|software/i.test(gpu);
  rig = createCameraRig(THREE, OrbitControls, camera, canvas);
  rig.center();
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

function motionChanged() {
  $('motion-note').textContent = $('motion').checked ? 'Still scene. Sound changes the light.' : 'Drag to look around. Scroll to move closer.';
  if ($('motion').checked) rig?.center();
}
function reset() {
  transport.reset();
  resetSliders();
  $('motion').checked = motionPreference.matches;
  clearHistory();
  motionChanged();
  rig?.center();
}
wireControls({ listen, transport, onReset: reset, onCenter: () => rig?.center(), onMotionChange: motionChanged, motionPreference });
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
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(`${BASE}draco/`));
  visualizer = createVisualizer({
    scene, THREE, features: null,
    options: { kernel, models: !software, loadModel: (url) => loader.loadAsync(url), quality: 'high', modelBase: `${BASE}models/` },
  });
  modelState = software ? 'skipped' : 'loading';
  if (software) modelError = 'No graphics card in use: showing a lighter scene without the forest and Titania.';
  visualizer.ready.then(
    () => { if (!software) modelState = 'ready'; },
    (error) => { modelState = 'error'; modelError = error.message; showTransport(); },
  );
}

function animate(now) {
  if (disposed) return;
  frameId = requestAnimationFrame(animate);
  const delta = clamp((now - lastFrame) / 1000, 0, 0.1);
  lastFrame = now;
  if (document.hidden || contextLost || !signal) return;
  const time = transport.audio.currentTime || 0;
  if (time < previousTime - 0.5) clearHistory(); // the loop wrapped: media time jumped back
  previousTime = time;
  const { storm, release, reducedMotion } = settings();
  // Paused means frozen: the signal only advances while audio plays (or once after a reset).
  if (transport.playing || !values) {
    transport.read(signal.waveform, signal.spectrum);
    values = signal.step({
      sampleRate: transport.context?.sampleRate ?? 48000, fftSize: transport.analyser?.fftSize ?? 2048,
      time, delta, storm, release, reducedMotion,
    });
    if (values.flash) { flashTimes.push(time); if (flashTimes.length > FLASH_LOG) flashTimes.shift(); }
  }
  visualizer?.update({ values, time, delta, reducedMotion });
  if (renderer) renderer.render(scene, camera);
  frameCount++;
  if (now - fpsStart >= 1000) {
    fps = Math.round(frameCount * 1000 / (now - fpsStart));
    $('fps-readout').textContent = `${fps} FPS · WebGL2`;
    frameCount = 0; fpsStart = now;
  }
  if (now - lastReadout > 100) {
    for (const name of ['rms', 'bass', 'mid', 'high']) {
      $(`${name}-meter`).value = values.features[name];
      $(`${name}-output`).textContent = `${Math.round(values.features[name] * 100)}%`;
    }
    $('strikes-output').textContent = String(values.onsets);
    lastReadout = now;
  }
}

function dispose() {
  if (disposed) return;
  disposed = true;
  cancelAnimationFrame(frameId);
  events.abort();
  observer.disconnect();
  rig?.dispose();
  visualizer?.dispose();
  signal?.dispose();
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
if (new URLSearchParams(location.search).has('test')) {
  window.orreryTest = () => ({
    ready: Boolean(kernel && renderer), state: transport.state, playing: transport.playing,
    time: transport.audio.currentTime, duration: transport.duration, gain: transport.gain,
    loop: transport.audio.loop, muted: transport.muted,
    features: { ...(values?.features ?? { rms: 0, bass: 0, mid: 0, high: 0 }) },
    values: values && Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'features')),
    onsets: values?.onsets ?? 0, events: signal?.events.map((e) => e.mediaTime) ?? [], flashTimes: [...flashTimes],
    quality: 'high', modelState, sceneHash: sceneHash(), gpu, software,
    outputLatency: transport.context?.outputLatency ?? null, baseLatency: transport.context?.baseLatency ?? null,
    reducedMotion: $('motion').checked, camera: camera.position.toArray(),
    drawCalls: renderer?.info.render.calls, geometries: renderer?.info.memory.geometries, fps,
    contextState: transport.context?.state, graphGain: transport.volume?.gain.value,
  });
}
resize();
resetSliders();
motionChanged();
showTransport();
void loadKernel();
frameId = requestAnimationFrame(animate);
