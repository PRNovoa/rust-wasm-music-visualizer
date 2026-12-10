import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AudioTransport } from './audio.js';
import { clamp, formatTime, silence } from './features.js';
import { createVisualizer } from './visualizers/pulso-cancha.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const events = new AbortController();
const listen = (target, type, callback) =>
  target.addEventListener(type, callback, { signal: events.signal });

const DEFAULT_DAMPING = 0.35;
const DEFAULT_CADENCE = 0.55;
const DEFAULT_CAMERA_DEG = 22;

const CAMERA_PRESETS = {
  wide: {
    id: 'wide',
    buttonId: 'cam-wide',
    angleDeg: 22,
    distanceWide: 7.35,
    distancePortrait: 9.6,
    height: 2.48,
    target: [0, 1.48, -1.15],
  },
  court: {
    id: 'court',
    buttonId: 'cam-court',
    angleDeg: -26,
    distanceWide: 3.35,
    distancePortrait: 4.35,
    height: 1.02,
    target: [0, 0.92, 0.32],
  },
  bleachers: {
    id: 'bleachers',
    buttonId: 'cam-bleachers',
    angleDeg: 14,
    distanceWide: 6.45,
    distancePortrait: 8.2,
    height: 2.15,
    target: [0, 1.92, -3.95],
  },
};
const PRESET_ORDER = ['wide', 'court', 'bleachers'];

const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
$('motion').checked = motionPreference.matches;

let kernel;
let renderer;
let orbit;
let visualizer;
let fatalError = '';
let modelStatus = { source: 'fallback', fallback: false, message: '' };
let disposed = false;
let contextLost = false;
let activeCameraPreset = 'wide';
let lastAutoCutMotionTime = -10;
let prevOnsetCount = 0;

const features = silence();
const zeroValues = () => ({
  ballHeight: 0,
  floorImpact: 0,
  playerCrouch: 0,
  armDrive: 0,
  crossover: 0,
  crowdCheer: 0,
  rimGlow: 0,
  courtGlow: 0,
  onsetPulse: 0,
});
let values = zeroValues();

let lastFrame = performance.now();
let motionTime = 0;
let frameCount = 0;
let fpsStart = lastFrame;
let lastReadout = 0;
let fps = 0;
let frameId;
let cameraAngle = (DEFAULT_CAMERA_DEG * Math.PI) / 180;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#050811');
scene.fog = new THREE.Fog('#060b18', 16, 42);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 75);

function clearSimulationState() {
  Object.assign(features, silence());
  values = zeroValues();
  prevOnsetCount = 0;
  kernel?.sim_reset();
}

const transport = new AudioTransport({
  fixtureUrl: `${import.meta.env.BASE_URL}audio/fixture-tone.wav`,
  demoTrackUrl: `${import.meta.env.BASE_URL}audio/thais_theme_owls_v2.mp3`,
  onChange: renderTransport,
  onDiscontinuity: clearSimulationState,
});

function renderTransport() {
  $('track-name').textContent = transport.name;
  $('status').textContent = fatalError || (!kernel ? 'Cargando motor Rust/Wasm…' : transport.message);
  $('status').classList.toggle('error', Boolean(fatalError) || transport.state === 'error');
  const blocked = !kernel || !renderer || contextLost || Boolean(fatalError);
  $('play').disabled = blocked;
  $('stage-play').disabled = blocked;
  const playLabel = transport.pending ? 'Cancelar' : transport.playing ? 'Pausar' : 'Reproducir';
  $('play').textContent = playLabel;
  $('stage-play').textContent = playLabel;
  $('mute').setAttribute('aria-pressed', String(transport.muted));
  $('mute').textContent = transport.muted ? 'Activar sonido' : 'Silenciar';
  $('gain').value = String(transport.gain);
  $('gain-output').textContent = `${Math.round(transport.gain * 100)}%`;
  $('loop').checked = transport.audio.loop;
  $('seek').max = String(transport.duration || 1);
  $('seek').disabled = !transport.duration;
  $('seek').value = String(transport.audio.currentTime);
  $('seek-output').textContent = `${formatTime(transport.audio.currentTime)} / ${formatTime(transport.duration)}`;
  $('seek').setAttribute(
    'aria-valuetext',
    `${formatTime(transport.audio.currentTime)} de ${formatTime(transport.duration)}`
  );
}

function syncCameraPresetButtons() {
  for (const preset of Object.values(CAMERA_PRESETS)) {
    $(preset.buttonId)?.setAttribute('aria-pressed', String(preset.id === activeCameraPreset));
  }
}

function placeCamera(offset = 0) {
  const preset = CAMERA_PRESETS[activeCameraPreset] ?? CAMERA_PRESETS.wide;
  const distance = camera.aspect < 0.9 ? preset.distancePortrait : preset.distanceWide;
  const angle = cameraAngle + offset;
  const [tx, ty, tz] = preset.target;
  camera.position.set(
    tx + Math.sin(angle) * distance,
    preset.height,
    tz + Math.cos(angle) * distance
  );
  camera.lookAt(tx, ty, tz);
}

function applyCameraPreset(presetId = 'wide') {
  const preset = CAMERA_PRESETS[presetId] ?? CAMERA_PRESETS.wide;
  activeCameraPreset = preset.id;
  cameraAngle = (preset.angleDeg * Math.PI) / 180;
  $('angle').value = String(preset.angleDeg);
  $('angle-output').textContent = `${preset.angleDeg}°`;
  syncCameraPresetButtons();
  const [tx, ty, tz] = preset.target;
  if (orbit) orbit.target.set(tx, ty, tz);
  placeCamera(0);
  orbit?.update();
}

function centerCamera() {
  applyCameraPreset('wide');
}

function resize() {
  if (!renderer || disposed) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if ($('drift').checked) placeCamera(0);
  visualizer?.resize({ width, height, pixelRatio });
}

try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $('fps-readout').textContent = 'WebGL2 listo';

  orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.enableDamping = false;
  orbit.minDistance = 3.2;
  orbit.maxDistance = 14.5;
  orbit.minPolarAngle = 0.25;
  orbit.maxPolarAngle = Math.PI / 2 - 0.04;
  orbit.addEventListener('start', () => {
    $('drift').checked = false;
  });

  visualizer = createVisualizer({
    scene,
    THREE,
    features,
    options: {
      modelUrl: `${import.meta.env.BASE_URL}models/pulso_cancha.glb`,
      onModelStatus: (info) => {
        modelStatus = info;
        $('model-warning').hidden = !info.fallback;
        $('model-warning').textContent = info.message || '';
      },
    },
  });
  centerCamera();
} catch {
  fatalError =
    'WebGL2 no está disponible en este navegador o dispositivo. Activa la aceleración por hardware y recarga.';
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
  $('render-error').textContent = 'Contexto gráfico interrumpido. Esperando recuperación de WebGL2…';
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
listen($('file'), 'change', () => {
  transport.loadFile($('file').files?.[0]);
  $('file').value = '';
});
listen($('fixture'), 'click', () => transport.useFixture());
listen($('thais'), 'click', () => transport.useDemoTrack());
listen($('seek'), 'input', () => transport.seek(Number($('seek').value)));
listen($('gain'), 'input', () => transport.setGain(Number($('gain').value)));
listen($('loop'), 'change', () => transport.setLoop($('loop').checked));
listen($('mute'), 'click', () => transport.setMuted(!transport.muted));

listen($('damping'), 'input', () => {
  $('damping-output').textContent = `${Math.round(Number($('damping').value) * 100)}%`;
});
listen($('cadence'), 'input', () => {
  $('cadence-output').textContent = `${Math.round(Number($('cadence').value) * 100)}%`;
});

listen($('view-reset'), 'click', centerCamera);
if ($('cam-wide')) listen($('cam-wide'), 'click', () => applyCameraPreset('wide'));
if ($('cam-court')) listen($('cam-court'), 'click', () => applyCameraPreset('court'));
if ($('cam-bleachers')) listen($('cam-bleachers'), 'click', () => applyCameraPreset('bleachers'));
listen($('angle'), 'input', () => {
  cameraAngle = (Number($('angle').value) * Math.PI) / 180;
  $('angle-output').textContent = `${$('angle').value}°`;
  $('drift').checked = false;
  placeCamera(0);
  orbit?.update();
});

function motionChanged() {
  $('motion-note').textContent = $('motion').checked
    ? 'Movimiento reducido activo: postura estática, solo varía la luz.'
    : 'Arrastra para orbitar · Rueda para explorar la cancha.';
  if ($('motion').checked) centerCamera();
}
listen($('motion'), 'change', motionChanged);
listen(motionPreference, 'change', () => {
  $('motion').checked = motionPreference.matches;
  motionChanged();
});

function reset() {
  transport.reset();
  $('damping').value = String(DEFAULT_DAMPING);
  $('damping-output').textContent = `${Math.round(DEFAULT_DAMPING * 100)}%`;
  $('cadence').value = String(DEFAULT_CADENCE);
  $('cadence-output').textContent = `${Math.round(DEFAULT_CADENCE * 100)}%`;
  if ($('onset-sync')) $('onset-sync').checked = true;
  if ($('cam-cut')) $('cam-cut').checked = false;
  $('motion').checked = motionPreference.matches;
  $('drift').checked = true;
  lastAutoCutMotionTime = -10;
  clearSimulationState();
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
if ($('help-close')) listen($('help-close'), 'click', toggleHelp);

function toggleTuningHud() {
  const strip = $('tuning-strip');
  if (!strip) return;
  const nextHidden = !strip.hidden;
  strip.hidden = nextHidden;
  $('hud-toggle')?.setAttribute('aria-expanded', String(!nextHidden));
}
if ($('hud-toggle')) listen($('hud-toggle'), 'click', toggleTuningHud);

listen(document, 'keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const element = event.target;
  if (element.closest('input, select, textarea, [contenteditable="true"]')) return;
  if ((event.code === 'Space' || event.key === ' ') && element.closest('button, summary, a')) return;

  const key = event.key.toLowerCase();
  const actions = {
    ' ': () => {
      if (!$('play').disabled) void transport.toggle();
    },
    l: () => transport.setLoop(!transport.audio.loop),
    m: () => transport.setMuted(!transport.muted),
    arrowleft: () => transport.seek(transport.audio.currentTime - 5),
    arrowright: () => transport.seek(transport.audio.currentTime + 5),
    arrowup: () => transport.setGain(transport.gain + 0.05),
    arrowdown: () => transport.setGain(transport.gain - 0.05),
    '1': () => applyCameraPreset('wide'),
    '2': () => applyCameraPreset('court'),
    '3': () => applyCameraPreset('bleachers'),
    r: reset,
    h: toggleTuningHud,
    '?': toggleHelp,
  };
  if (!actions[key]) return;
  event.preventDefault();
  if (event.repeat && !key.startsWith('arrow')) return;
  actions[key]();
});

listen(document, 'visibilitychange', () => {
  lastFrame = performance.now();
  clearSimulationState();
});

const REQUIRED_EXPORTS = [
  'sim_reset',
  'sim_step',
  'sim_step_full',
  'sim_ball_height',
  'sim_floor_impact',
  'sim_player_crouch',
  'sim_arm_drive',
  'sim_crossover',
  'sim_crowd_cheer',
  'sim_rim_glow',
  'sim_court_glow',
  'sim_onset_pulse',
  'sim_onset_bpm',
  'sim_onset_count',
];

async function loadKernel() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}wasm/visualizer_kernel.wasm`);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    if (disposed) return;
    for (const name of REQUIRED_EXPORTS) {
      if (typeof instance.exports[name] !== 'function') {
        throw Error(`Falta exportación Wasm: ${name}`);
      }
    }
    kernel = instance.exports;
    kernel.sim_reset();
  } catch (error) {
    fatalError = `No se pudo cargar Rust/Wasm (${error.message}). Ejecuta npm run build, sirve por HTTP y recarga.`;
  }
  renderTransport();
}

function updateDomTelemetry() {
  const meterPairs = [
    ['rms', features.rms],
    ['low', features.lowEnergy],
    ['mid', features.midEnergy],
    ['high', features.highEnergy],
    ['bounce', values.ballHeight],
    ['impact', values.floorImpact],
    ['crouch', values.playerCrouch],
    ['crowd', values.crowdCheer],
    ['rim', values.rimGlow],
  ];
  for (const [prefix, val] of meterPairs) {
    const meterEl = $(`${prefix}-meter`);
    const outEl = $(`${prefix}-output`);
    if (meterEl) meterEl.value = val;
    if (outEl) outEl.textContent = `${Math.round(val * 100)}%`;
  }

  const onsetCount = kernel?.sim_onset_count?.() ?? 0;
  const onsetBpm = Math.round(kernel?.sim_onset_bpm?.() ?? 0);
  const onsetSync = $('onset-sync') ? $('onset-sync').checked : true;
  if ($('onset-led')) {
    $('onset-led').classList.toggle('active', onsetSync && values.onsetPulse > 0.35);
  }
  if ($('onset-readout')) {
    const modeTag = onsetSync ? '' : ' · Libre';
    const bpmTag = onsetBpm >= 45 && onsetCount >= 2 ? ` · ~${onsetBpm} BPM` : '';
    $('onset-readout').textContent = `Onsets: ${onsetCount}${bpmTag}${modeTag}`;
  }
  if ($('clock-readout')) {
    const audioSec = transport.audio.currentTime || 0;
    const mins = Math.floor(audioSec / 60);
    const secs = (audioSec % 60).toFixed(1).padStart(4, '0');
    $('clock-readout').textContent = `Audio ${mins}:${secs} · Visual ${motionTime.toFixed(1)}s`;
  }
}

function animate(now) {
  if (disposed) return;
  frameId = requestAnimationFrame(animate);
  const delta = clamp((now - lastFrame) / 1000, 0, 0.1);
  lastFrame = now;
  motionTime += delta;
  if (document.hidden || contextLost) return;

  const time = transport.audio.currentTime || 0;
  const raw = transport.features();
  Object.assign(features, raw);

  const damping = Number($('damping').value);
  const cadence = Number($('cadence').value);
  const onsetSync = $('onset-sync') ? $('onset-sync').checked : true;
  const reducedMotion = $('motion').checked;

  if (kernel) {
    const courtGlow = kernel.sim_step_full(
      features.rms,
      features.lowEnergy,
      features.midEnergy,
      features.highEnergy,
      delta,
      damping,
      cadence,
      onsetSync ? 1 : 0
    );
    values = {
      ballHeight: kernel.sim_ball_height(),
      floorImpact: kernel.sim_floor_impact(),
      playerCrouch: kernel.sim_player_crouch(),
      armDrive: kernel.sim_arm_drive(),
      crossover: kernel.sim_crossover(),
      crowdCheer: kernel.sim_crowd_cheer(),
      rimGlow: kernel.sim_rim_glow(),
      courtGlow,
      onsetPulse: kernel.sim_onset_pulse(),
    };

    const currentOnsets = kernel.sim_onset_count();
    if (
      currentOnsets > prevOnsetCount &&
      $('cam-cut')?.checked &&
      !reducedMotion &&
      values.onsetPulse > 0.75 &&
      motionTime - lastAutoCutMotionTime >= 1.8
    ) {
      const nextIdx = (PRESET_ORDER.indexOf(activeCameraPreset) + 1) % PRESET_ORDER.length;
      applyCameraPreset(PRESET_ORDER[nextIdx]);
      lastAutoCutMotionTime = motionTime;
    }
    prevOnsetCount = currentOnsets;
  }

  visualizer?.update({ values, time, motionTime, delta, reducedMotion });

  if ($('drift').checked && !reducedMotion) {
    placeCamera(Math.sin(time * 0.14) * values.courtGlow * 0.14);
    orbit?.update();
  }

  if (renderer) renderer.render(scene, camera);

  frameCount++;
  if (now - fpsStart >= 1000) {
    fps = Math.round((frameCount * 1000) / (now - fpsStart));
    $('fps-readout').textContent = `${fps} FPS · WebGL2`;
    frameCount = 0;
    fpsStart = now;
  }
  if (now - lastReadout > 100) {
    updateDomTelemetry();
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
  delete window.courtPulseTest;
  delete window.orreryTest;
}

listen(window, 'pagehide', (event) => {
  if (!event.persisted) dispose();
});
if (import.meta.hot) import.meta.hot.dispose(dispose);

if (new URLSearchParams(location.search).has('test')) {
  const snapshot = () => ({
    ready: Boolean(kernel && renderer),
    state: transport.state,
    playing: transport.playing,
    time: transport.audio.currentTime,
    motionTime,
    duration: transport.duration,
    gain: transport.gain,
    loop: transport.audio.loop,
    muted: transport.muted,
    damping: Number($('damping').value),
    cadence: Number($('cadence').value),
    modelSource:
      scene.getObjectByName('El Pulso de la Cancha')?.userData?.modelSource ?? modelStatus.source,
    fallbackActive: modelStatus.fallback,
    onsetCount: kernel?.sim_onset_count?.() ?? 0,
    onsetBpm: kernel?.sim_onset_bpm?.() ?? 0,
    onsetSync: $('onset-sync') ? $('onset-sync').checked : true,
    cameraPreset: activeCameraPreset,
    features: { ...features },
    values: { ...values },
    reducedMotion: $('motion').checked,
    camera: camera.position.toArray(),
    drawCalls: renderer?.info.render.calls,
    geometries: renderer?.info.memory.geometries,
    fps,
    contextState: transport.context?.state,
    graphGain: transport.volume?.gain.value,
  });
  window.courtPulseTest = snapshot;
  window.orreryTest = snapshot;
}

resize();
motionChanged();
renderTransport();
void loadKernel();
frameId = requestAnimationFrame(animate);
