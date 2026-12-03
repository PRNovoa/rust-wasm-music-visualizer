// DOM wiring: transport buttons, sliders, track picker, help and keyboard shortcuts.
// main.js owns the frame loop; this file only turns user input into transport calls.
import { formatTime } from './util.js';

export const $ = (id) => document.getElementById(id);
// Dev only: a local copy of the professor's track, set in .env.local (never committed).
const LOCAL_TRACK = import.meta.env.DEV ? import.meta.env.VITE_LOCAL_TRACK : undefined;
const WALT = 'We All Lift Together';
const DEFAULTS = { smoothing: 0.22, intensity: 1 };

/** Mirror the transport (and app readiness) into the controls. */
export function renderTransport(transport, { status, error, playable }) {
  $('track-name').textContent = transport.name;
  $('status').textContent = status;
  $('status').classList.toggle('error', error);
  $('play').disabled = !playable;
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

function showSliders() {
  $('smoothing-output').textContent = `${Number($('smoothing').value).toFixed(2)} s`;
  $('intensity-output').textContent = `${Number($('intensity').value).toFixed(2)}×`;
}

export function resetSliders() {
  $('smoothing').value = String(DEFAULTS.smoothing);
  $('intensity').value = String(DEFAULTS.intensity);
  showSliders();
}

/** Current control values the frame loop reads. */
export const settings = () => ({
  storm: Number($('intensity').value),
  release: Number($('smoothing').value),
  reducedMotion: $('motion').checked,
});

export function wireControls({ listen, transport, onReset, onCenter, onMotionChange, motionPreference }) {
  const toggle = () => { if (!$('play').disabled) void transport.toggle(); };
  listen($('play'), 'click', toggle);
  listen($('stage-play'), 'click', toggle);
  listen($('file'), 'change', () => { transport.loadFile($('file').files?.[0]); $('file').value = ''; });
  listen($('fixture'), 'click', () => transport.useFixture());
  listen($('thais'), 'click', () => transport.useThaisTheme(`${import.meta.env.BASE_URL}audio/thais_theme_owls_v2.mp3`));
  if (LOCAL_TRACK) {
    $('walt').textContent = `${WALT} (local)`;
    listen($('walt'), 'click', () => transport.replace(encodeURI(`/@fs${LOCAL_TRACK}`), `${WALT} (local)`));
  } else {
    $('walt').textContent = `${WALT} — load your own copy`;
    listen($('walt'), 'click', () => $('file').click());
  }
  listen($('seek'), 'input', () => transport.seek(Number($('seek').value)));
  listen($('gain'), 'input', () => transport.setGain(Number($('gain').value)));
  listen($('loop'), 'change', () => transport.setLoop($('loop').checked));
  listen($('mute'), 'click', () => transport.setMuted(!transport.muted));
  listen($('smoothing'), 'input', showSliders);
  listen($('intensity'), 'input', showSliders);
  listen($('view-reset'), 'click', onCenter);
  listen($('motion'), 'change', onMotionChange);
  listen(motionPreference, 'change', () => { $('motion').checked = motionPreference.matches; onMotionChange(); });
  listen($('reset'), 'click', onReset);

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
      ' ': toggle,
      l: () => transport.setLoop(!transport.audio.loop),
      m: () => transport.setMuted(!transport.muted),
      arrowleft: () => transport.seek(transport.audio.currentTime - 5),
      arrowright: () => transport.seek(transport.audio.currentTime + 5),
      arrowup: () => transport.setGain(transport.gain + 0.05),
      arrowdown: () => transport.setGain(transport.gain - 0.05),
      r: onReset,
      '?': toggleHelp,
    };
    if (!actions[key]) return;
    event.preventDefault();
    if (event.repeat && !key.startsWith('arrow')) return;
    actions[key]();
  });
  showSliders();
}
