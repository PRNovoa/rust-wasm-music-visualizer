// DOM wiring: the one HUD box (song menu, play, progress line, "i"), the info dialog and the
// keyboard shortcuts. main.js owns the frame loop; this file turns input into transport calls.
import { formatTime } from './util.js';

export const $ = (id) => document.getElementById(id);
// Dev only: a local copy of the professor's track, set in .env.local (never committed).
const LOCAL_TRACK = import.meta.env.DEV ? import.meta.env.VITE_LOCAL_TRACK : undefined;
const WALT = 'We All Lift Together';
export const THAIS_URL = `${import.meta.env.BASE_URL}audio/thais_theme_owls_v2.mp3`;
// The HUD fades out after this much idle time (a DOM concern: plain browser timers).
const HUD_IDLE_MS = 2500;
const TAP_SLOP = 8; // px a touch may move and still count as a tap

/** Mirror the transport (and app readiness) into the HUD. */
export function renderTransport(transport, { status, error, playable, track }) {
  $('status').textContent = status;
  $('status').classList.toggle('error', error);
  $('play').disabled = !playable;
  $('play').textContent = transport.pending ? 'Cancel' : transport.playing ? 'Pause' : 'Play';
  const own = $('track').querySelector('[value=own]');
  own.hidden = track !== 'own';
  own.textContent = `Your file: ${transport.name}`;
  $('track').querySelector('[value=fixture]').hidden = track !== 'fixture';
  $('track').value = track;
  $('progress').max = String(transport.duration || 1);
  $('progress').disabled = !transport.duration;
  $('progress').value = String(transport.audio.currentTime);
  $('progress').setAttribute('aria-valuetext', `${formatTime(transport.audio.currentTime)} of ${formatTime(transport.duration)}`);
}

/** Show the HUD on any input; hide it after HUD_IDLE_MS unless hovered, keyboard-focused, the dialog is
 *  open, or nothing has played yet. The cursor hides with it. Touch: a tap toggles it. */
function createHud({ listen, transport }) {
  const hud = $('hud');
  let timer = 0, played = false;
  // Keyboard focus keeps it; the focus a mouse click leaves on Play does not (:focus-visible).
  const keep = () => !played || hud.matches(':hover') || Boolean(hud.querySelector(':focus-visible')) || $('info').open;
  function hide() {
    if (keep()) { timer = setTimeout(hide, HUD_IDLE_MS); return; }
    hud.classList.remove('shown');
    document.body.classList.add('idle');
  }
  function show() {
    hud.classList.add('shown');
    document.body.classList.remove('idle');
    clearTimeout(timer);
    timer = setTimeout(hide, HUD_IDLE_MS);
  }
  listen(document, 'pointermove', (event) => { if (event.pointerType !== 'touch') show(); });
  listen(document, 'focusin', show);
  listen(document, 'keydown', show);
  let down = null;
  listen($('scene'), 'pointerdown', (event) => { down = event.pointerType === 'touch' ? [event.clientX, event.clientY] : null; });
  listen($('scene'), 'pointerup', (event) => {
    if (!down || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > TAP_SLOP) return;
    if (hud.classList.contains('shown') && played) { clearTimeout(timer); hide(); } else show();
  });
  show();
  return {
    get shown() { return hud.classList.contains('shown'); },
    update() { if (transport.playing && !played) { played = true; show(); } },
    dispose() { clearTimeout(timer); },
  };
}

/** Copy this frame's features and Rust values into the readings panel (when it is open). */
export function renderReadings(values) {
  if ($('readings').hidden || !values) return;
  const bars = { rms: values.features.rms, bass: values.features.bass, mid: values.features.mid, high: values.features.high, tension: values.tension };
  for (const [name, value] of Object.entries(bars)) {
    $(`${name}-meter`).value = value;
    $(`${name}-output`).textContent = `${Math.round(value * 100)}%`;
  }
  $('strikes-output').textContent = String(values.onsets);
  $('tempo-output').textContent = values.tempoConfidence >= 0.4 ? `${Math.round(60 / values.beatPeriod)} BPM` : '—';
}

/** The settings the frame loop reads: the old sliders' defaults; motion follows the OS. */
export const settings = (motionPreference) => ({ storm: 1, release: 0.22, reducedMotion: motionPreference.matches });

export function wireControls({ listen, transport, onReset, onTrack }) {
  const hud = createHud({ listen, transport });
  const toggle = () => { if (!$('play').disabled) void transport.toggle(); };
  const pick = () => $('file').click();
  listen($('play'), 'click', toggle);
  listen($('file'), 'change', () => {
    const file = $('file').files?.[0];
    $('file').value = '';
    if (file && transport.loadFile(file)) onTrack('own');
  });
  const tracks = {
    thais: () => { transport.useThaisTheme(THAIS_URL); onTrack('thais'); },
    walt: LOCAL_TRACK
      ? () => { transport.replace(encodeURI(`/@fs${LOCAL_TRACK}`), `${WALT} (local)`); onTrack('walt'); }
      : pick, // not distributed: the viewer loads their own copy
    load: pick,
  };
  if (!LOCAL_TRACK) $('track').querySelector('[value=walt]').textContent = `${WALT} — load your own copy`;
  listen($('track'), 'change', () => {
    const choice = $('track').value;
    onTrack(null); // the menu shows the playing song until a new one takes its place
    tracks[choice]?.();
  });
  listen($('progress'), 'input', () => transport.seek(Number($('progress').value)));

  const info = $('info');
  const toggleInfo = () => (info.open ? info.close() : info.showModal()); // modal: focus stays inside, Esc closes
  listen($('info-toggle'), 'click', toggleInfo);
  const toggleReadings = () => {
    $('readings').hidden = !$('readings').hidden;
    $('readings-toggle').setAttribute('aria-pressed', String(!$('readings').hidden));
  };
  listen($('readings-toggle'), 'click', toggleReadings);

  listen(document, 'keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const element = event.target;
    const key = event.key.toLowerCase();
    if (info.open && key !== '?') return; // the dialog keeps its own keys (Esc, Tab)
    if (element.closest('input:not([type=file]), select, textarea, [contenteditable="true"]')) return;
    if ((event.code === 'Space' || event.key === ' ') && element.closest('button, summary, a')) return;
    const actions = {
      ' ': toggle,
      l: () => transport.setLoop(!transport.audio.loop),
      m: () => transport.setMuted(!transport.muted),
      arrowleft: () => transport.seek(transport.audio.currentTime - 5),
      arrowright: () => transport.seek(transport.audio.currentTime + 5),
      arrowup: () => transport.setGain(transport.gain + 0.05),
      arrowdown: () => transport.setGain(transport.gain - 0.05),
      r: onReset,
      b: toggleReadings,
      '?': toggleInfo,
    };
    if (!actions[key]) return;
    event.preventDefault();
    if (event.repeat && !key.startsWith('arrow')) return;
    actions[key]();
  });
  return hud;
}
