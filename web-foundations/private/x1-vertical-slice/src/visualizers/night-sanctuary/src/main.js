// Startup, kernel loading and the single frame loop. Web Audio measures (audio.js), Rust
// decides (signal.js and the swarm inside the visualizer), Three.js draws (visualizers/).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { AudioTransport } from './audio.js';
import { trackLoads } from './util.js';
import { createSignal, released, SIGNAL_EXPORTS } from './signal.js';
import { METADATA_MS, PRESCAN_EXPORTS, scanSong, songObject } from './prescan.js';
import { createQuality, createRenderer, isSoftwareRenderer, QUALITY_EXPORTS } from './render.js';
import { createVisualizer } from './visualizers/night-sanctuary.js';
import { SWARM_EXPORTS } from './visualizers/night/swarm.js';
import { CAMERA_EXPORTS, createCameraRig } from './camera.js';
import { $, renderReadings, renderTransport, settings, THAIS_URL, wireControls } from './controls.js';
import './style.css';

const BASE = import.meta.env.BASE_URL;
const KERNEL_EXPORTS = [...SIGNAL_EXPORTS, ...PRESCAN_EXPORTS, ...QUALITY_EXPORTS, ...CAMERA_EXPORTS, ...SWARM_EXPORTS, 'foliage_bend'];
const FLASH_LOG = 32;
// The scan hears the song at the default volume; the live analyser hears the recording before
// the volume control (full scale), and Rust rescales it to the scan's level.
const SCAN_GAIN = 0.7, ANALYSER_GAIN = 1;
const canvas = $('scene');
const events = new AbortController();
const listen = (target, type, callback, options) => target.addEventListener(type, callback, { ...options, signal: events.signal });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const params = new URLSearchParams(location.search);
// Test-only (?test&trace=1): one timing record per stepped frame for the sync measurement
// (tools/browser/av-sync.mjs). Bounded; never on without ?test.
const trace = params.has('test') && params.get('trace') === '1' ? [] : null;
const TRACE_MAX = 60 * 60 * 5;

let kernel, kernelModule, signal, quality, renderer, rig, visualizer, fatalError, frameId, tier;
// Test-only (?test&allowSoftware=1): let a software-only test runner draw the full scene. Never
// set by a control, by plain ?test or by a hardware failure.
const allowSoftware = params.has('test') && params.get('allowSoftware') === '1';
const SETUP = 'Night Sanctuary needs hardware-accelerated graphics (WebGL2). Turn on hardware acceleration in your browser settings, or choose the dedicated graphics card for this browser in your system settings, then reload.';
// Test-only (?test&camera=fixed): the camera holds its first composed shot, so frames differ
// only by what moves in the scene (the foliage capture in test/e2e).
const fixedCamera = params.has('test') && params.get('camera') === 'fixed';
let cameraPlaced = false;
// Test-only (?test&storm=1.5): the removed Storm intensity slider, so e2e can reach the peak.
const testStorm = params.has('test') ? Number(params.get('storm') ?? NaN) : NaN;
// The song the menu shows; ?track=fixture keeps the test tone (tests and the A1 protocol).
let track = params.get('track') === 'fixture' ? 'fixture' : 'thais';
let revealReady = false; // the models settled (loaded or failed): the fog may lift
let gpu = '', software = false;
let modelState = 'waiting for kernel', modelError = '';
let sceneReady = null; // the essential models: Play waits for them
let disposed = false, contextLost = false, lastLightning = 0;
let values = null; // null = step once even while paused (after load or reset)
// Paused frames are drawn only when what they show changed (this key): the GPU rests.
let steps = 0, restores = 0, drawnKey = '';
// The current song's scan: { url, promise, values and cues (null until done), error, ms, stop }.
let scan = null, scanNote = '';
const flashTimes = [], lightningTimes = [];
let lastFrame = performance.now(), frameCount = 0, fpsStart = lastFrame, fps = 0, lastReadout = 0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);

// Forget every envelope and the strike lockout: seek event, file change, reset. Rust also
// resets itself when media time jumps (loop wrap) and reports it as values.jumped.
function clearHistory() {
  signal?.reset();
  visualizer?.clearTransients(); // a seek: the fireflies stay, what a gesture started ends
  values = null;
  flashTimes.length = 0;
  lightningTimes.length = 0;
}
// Play waits for the essential models and the current song's scan (a failed or over-budget
// scan resolves into live tracking); the transport's generation token cancels a stale wait.
async function beforePlay() {
  await sceneReady?.catch(() => { throw Object.assign(Error(`${modelError} Reload to retry.`), { scene: true }); });
  await scan?.promise;
}
const transport = new AudioTransport({
  fixtureUrl: `${BASE}audio/fixture-tone.wav`, onChange: showTransport, onDiscontinuity: clearHistory,
  onSource: () => { startScan(); visualizer?.reseed(); }, beforePlay,
});

// Scan each new song once, before Play: Rust finds its levels, lightning rule and beat grid.
// A failed scan leaves the fixed defaults and live beat tracking.
function startScan() {
  const url = transport.audio.src;
  if (!kernel || disposed || scan?.url === url) return;
  scan?.stop.abort(); // a newer song: drop the old scan and its worker
  const mine = { url, values: null, cues: null, error: '', started: performance.now(), ms: 0, stop: new AbortController() };
  scan = mine;
  const current = () => scan === mine && !disposed;
  const { storm, release } = settings(motionPreference);
  scanNote = 'Scanning the song…';
  mine.promise = scanSong(kernelModule, url, {
    duration: transport.whenDuration(AbortSignal.any([mine.stop.signal, AbortSignal.timeout(METADATA_MS)])), gain: SCAN_GAIN, storm, release, abort: mine.stop.signal,
    onProgress: (done) => { if (current()) { scanNote = `Scanning the song… ${Math.round(done * 100)} %`; showTransport(); } },
  }).then(({ values, cues }) => {
    if (!current()) return;
    Object.assign(mine, { values, cues, ms: Math.round(performance.now() - mine.started) });
    scanNote = '';
  }, (error) => {
    if (!current()) return;
    mine.error = error.message;
    scanNote = /minutes/.test(error.message) ? 'Song too long to scan: beats are tracked live' : 'Song scan failed: beats are tracked live';
  }).finally(showTransport);
}

function showTransport() {
  const modelNote = { loading: 'Loading the forest and Titania…', error: `${modelError} Reload to retry.` }[modelState] ?? '';
  const status = fatalError || (!kernel ? 'Loading Rust/Wasm…' : [transport.message, modelNote, scanNote].filter(Boolean).join(' · '));
  renderTransport(transport, {
    status,
    error: Boolean(fatalError) || transport.state === 'error' || modelState === 'error',
    playable: Boolean(kernel && renderer && !contextLost && !fatalError && modelState !== 'error'),
    track,
  });
  // The centred notice: unsupported graphics or a failed model, each with Reload (a lost
  // context shows its own waiting notice until it is restored).
  if (!contextLost) showRenderError(fatalError || (modelState === 'error' ? modelNote : ''));
  $('render-retry').hidden = contextLost || !(fatalError || modelState === 'error');
}
function showRenderError(text) {
  $('render-error').hidden = !text;
  $('render-error-text').textContent = text;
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
  renderer = createRenderer({ canvas, scene, camera, THREE, allowSoftware });
  gpu = gpuName(renderer.renderer.getContext());
  software = isSoftwareRenderer(gpu);
  if (software && !allowSoftware) throw Error(`software renderer: ${gpu}`);
} catch {
  // No context, a major performance caveat, or a positively identified software renderer.
  renderer?.dispose();
  renderer = null;
  fatalError = SETUP;
  showRenderError(SETUP);
}
listen($('render-retry'), 'click', () => location.reload());
const observer = new ResizeObserver(resize);
observer.observe(canvas);
listen(canvas, 'webglcontextlost', (event) => {
  event.preventDefault();
  contextLost = true;
  if (transport.playing || transport.pending) void transport.toggle();
  showRenderError('Graphics were interrupted. Waiting for WebGL2 to recover…');
  showTransport();
});
listen(canvas, 'webglcontextrestored', () => {
  contextLost = false;
  restores++; // the restored canvas is blank: draw again even if paused
  lastFrame = performance.now();
  resize();
  showTransport();
});

// Copy Rust's scene numbers, letterbox and reveal into the renderer and the visualizer.
function applyQuality(next) {
  tier = next;
  if (renderer.setQuality(tier)) visualizer?.setQuality(tier);
  if (renderer.setLetterbox(tier.letterbox)) resize();
}
const stepQuality = (interval) => {
  const { width, height } = canvas.getBoundingClientRect();
  return quality.step({ interval, width, height, pixelRatio: devicePixelRatio, ready: revealReady, reducedMotion: motionPreference.matches });
};

function reset() {
  transport.reset();
  clearHistory();
  visualizer?.reseed();
}
const hud = wireControls({
  listen, transport, onReset: reset, onTrack: (next) => { if (next) track = next; showTransport(); },
  onLook: (azimuth, polar, distance) => rig?.look(azimuth, polar, distance),
});
if (track === 'thais') transport.useThaisTheme(THAIS_URL);
listen(document, 'visibilitychange', () => { lastFrame = performance.now(); });

async function loadKernel() {
  try {
    const response = await fetch(`${BASE}wasm/visualizer_kernel.wasm`);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    // ArrayBuffer also works on simple static hosts with an incorrect Wasm MIME type.
    const { module, instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    if (disposed) return;
    for (const name of KERNEL_EXPORTS) if (!(name in instance.exports)) throw Error(`Missing kernel export: ${name}`);
    kernel = instance.exports;
    kernelModule = module; // the song scan's worker instantiates its own copy
    signal = createSignal(kernel);
    quality = createQuality(kernel);
    if (renderer) rig = createCameraRig(kernel, camera, canvas, listen);
    if (renderer) startScene();
    startScan();
  } catch (error) {
    fatalError = `Rust/Wasm could not load (${error.message}). Run npm run build, serve over HTTP, and reload.`;
  }
  showTransport();
}

// Which device the browser chose to draw with (the name can be masked; see isSoftwareRenderer).
function gpuName(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

function startScene() {
  const decoder = new DRACOLoader().setDecoderPath(`${BASE}draco/`);
  const loader = new GLTFLoader().setDRACOLoader(decoder);
  // The decoder's workers go when the scene stops waiting (a model that never answers holds
  // none), and again after any download that still decodes later and starts them anew.
  const loadModel = trackLoads((url) => loader.loadAsync(url), () => decoder.dispose());
  visualizer = createVisualizer({
    scene, THREE, features: null,
    options: { kernel, loadModel, modelBase: `${BASE}models/` },
  });
  applyQuality(stepQuality(0));
  modelState = 'loading';
  sceneReady = visualizer.ready;
  sceneReady.then(
    () => { modelState = 'ready'; },
    (error) => { modelState = 'error'; modelError = error.message; },
  ).finally(() => { decoder.dispose(); revealReady = true; showTransport(); }); // both model waits have settled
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
  // `stepped` is taken before `values` changes: the swarm moves only on a stepped frame.
  const stepped = transport.playing || !values;
  if (stepped) {
    signal.useSong(scan?.values ?? null, scan?.cues ?? null, ANALYSER_GAIN);
    transport.read(signal.waveform, signal.spectrum);
    const last = values;
    values = signal.step({
      sampleRate: transport.context?.sampleRate ?? 48000, fftSize: transport.analyser?.fftSize ?? 2048,
      time, delta, storm, release, reducedMotion, latency: transport.context?.outputLatency ?? 0,
    });
    if (values.jumped) { flashTimes.length = 0; lightningTimes.length = 0; }
    // Bright releases share one allowance: a flash or a breath's launch (a gesture). Log both.
    if (released(values, last)) { flashTimes.push(time); if (flashTimes.length > FLASH_LOG) flashTimes.shift(); }
    // A bolt starts the frame after its release (the rise begins at 0): log the release's time.
    if (values.lightning > 0 && lastLightning < 0.05 && values.lightning > lastLightning) {
      lightningTimes.push(flashTimes.at(-1) ?? time);
      if (lightningTimes.length > FLASH_LOG) lightningTimes.shift();
    }
    lastLightning = values.lightning;
    steps++;
    if (trace && trace.length < TRACE_MAX) {
      const out = transport.context?.getOutputTimestamp?.() ?? {};
      trace.push([now, time, values.onsets, values.strike, values.features.bass, transport.context?.currentTime ?? NaN,
        out.contextTime ?? NaN, out.performanceTime ?? NaN, transport.context?.outputLatency ?? NaN, transport.context?.baseLatency ?? NaN,
        performance.now()]);
    }
  }
  // The nudge eases on wall-clock delta even while paused; media time drives the composition.
  if (!(fixedCamera && cameraPlaced)) {
    rig?.step({ time, delta, reducedMotion, aspect: renderer?.aspect ?? 1, tension: values?.tension ?? 0 });
    cameraPlaced = Boolean(rig);
  }
  visualizer?.update({ values, time, delta, reducedMotion, stepped, fogScale: tier?.fogScale ?? 1 });
  if (transport.playing) {
    renderer?.render();
    drawnKey = ''; // the first paused frame draws once more
  } else {
    // Built only while paused (a string per frame otherwise, for nothing).
    const key = JSON.stringify([steps, restores, modelState, tier, reducedMotion, canvas.width, canvas.height, camera.matrixWorld.elements]);
    if (key !== drawnKey) { renderer?.render(); drawnKey = key; }
  }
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
  scan?.stop.abort();
  signal?.dispose();
  quality?.dispose();
  renderer?.dispose();
  transport.dispose();
  delete window.orreryTest;
  delete window.orreryTrace;
  delete window.orreryFoliageProbe;
  delete window.orreryFragments;
}
listen(window, 'pagehide', (event) => { if (!event.persisted) dispose(); });
if (import.meta.hot) import.meta.hot.dispose(dispose);

// Rounded fingerprint of what moves: Titania, the cloth and foliage clocks and levels, the
// first 8 fireflies and motes.
function sceneHash() {
  const titania = scene.getObjectByName('Titania');
  const cloth = titania?.material?.userData?.cloth ?? {};
  let foliage = {};
  scene.traverse((o) => { if (o.material?.userData?.foliage) foliage = o.material.userData.foliage; });
  const instances = (name) => scene.getObjectByName(name)?.instanceMatrix.array.slice(0, 8 * 16) ?? [];
  const scalars = (uniforms) => Object.values(uniforms).map((u) => u.value).filter((v) => typeof v === 'number');
  const numbers = [...(titania?.position.toArray() ?? []), ...scalars(cloth), ...scalars(foliage), ...instances('Fireflies'), ...instances('Motes')];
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
    composer: renderer?.composer, renderedFrames: renderer?.info.frames, modelState, sceneHash: sceneHash(), gpu, software,
    outputLatency: transport.context?.outputLatency ?? null, baseLatency: transport.context?.baseLatency ?? null,
    reducedMotion: motionPreference.matches, camera: camera.position.toArray(), hud: hud.shown, track,
    letterbox: tier?.letterbox ?? 0, reveal: tier?.reveal ?? 0, exposure: renderer?.renderer.toneMappingExposure ?? 0,
    drawCalls: renderer?.info.drawCalls, triangles: renderer?.info.triangles, geometries: renderer?.info.geometries, fps,
    contextState: transport.context?.state, graphGain: transport.volume?.gain.value,
    scan: !scan ? 'none' : scan.values ? 'done' : scan.error ? 'failed' : 'scanning', song: scan?.values ? songObject(scan.values) : null, scanMs: scan?.ms ?? 0,
    cueBytes: scan?.cues?.byteLength ?? 0, swarm: visualizer?.census?.() ?? null,
  });
}
if (trace) window.orreryTrace = () => trace.splice(0); // hands over and clears the records
// Test-only: where the GPU bent three glowing plants (test/e2e compares it with Rust's bend).
if (params.has('test')) {
  window.orreryFoliageProbe = async (motion) => renderer && (await import('./visualizers/night/foliage-probe.js')).probeFoliage(THREE, renderer.renderer, scene, motion);
  // The fragment source of every linked program (the body-light check in test/e2e).
  window.orreryFragments = () => renderer?.renderer.info.programs.map((p) => renderer.renderer.getContext().getShaderSource(p.fragmentShader)) ?? [];
}
resize();
showTransport();
void loadKernel();
frameId = requestAnimationFrame(animate);
