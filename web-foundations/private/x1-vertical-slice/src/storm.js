// Storm stepper: holds the explicit per-frame state the Rust kernel asks for and calls
// only kernel exports for the maths. Time is media time in seconds.
const ATTACK = 0.05;
const EVENT_LIMIT = 64;

export function createStorm(kernel) {
  let state;
  const events = [];

  function reset() {
    state = {
      bassEnv: 0, mid: 0, high: 0, baseline: 0, prevBass: 0,
      lastOnset: -Infinity, lastFlash: -Infinity, pulse: 0, swell: 0, tension: 0, onsets: 0,
    };
    events.length = 0;
  }
  reset();

  function step({ features, time, delta, storm, release, reducedMotion }) {
    const t = Number.isFinite(time) ? time : 0;
    const { rms, bass, mid, high } = features;
    const fired = kernel.onset(bass, state.prevBass, state.baseline, t - state.lastOnset, rms);
    let flash = 0;
    if (fired) {
      state.lastOnset = t;
      state.onsets += 1;
      events.push({ mediaTime: t });
      if (events.length > EVENT_LIMIT) events.shift();
      if (!reducedMotion && kernel.flash_allowed(t - state.lastFlash)) {
        flash = 1;
        state.lastFlash = t;
      }
    }
    state.baseline = kernel.onset_baseline(state.baseline, bass, delta);
    state.prevBass = Number.isFinite(bass) ? bass : 0;
    state.bassEnv = kernel.envelope(state.bassEnv, bass, delta, ATTACK, release);
    state.mid = kernel.smooth(state.mid, mid, delta, release);
    state.high = kernel.smooth(state.high, high, delta, release);
    state.pulse = kernel.strike(state.pulse, fired, delta);
    // Reduced motion: the strike becomes a slow swell following the pulse.
    state.swell = kernel.envelope(state.swell, state.pulse, delta, 0.4, 1.5);
    const strike = reducedMotion ? state.swell : state.pulse;
    const drive = kernel.intensity(0.6 * state.bassEnv + 0.4 * state.mid, storm);
    state.tension = kernel.tension(state.tension, drive, delta);
    return {
      cloth: kernel.cloth(state.bassEnv, strike, state.tension),
      lift: kernel.lift(state.bassEnv),
      glow: kernel.glow(state.mid),
      fireflies: kernel.fireflies(state.high),
      fogDensity: kernel.fog_density(state.tension),
      strike,
      tension: state.tension,
      flash,
      onsets: state.onsets,
    };
  }

  return { step, reset, events };
}
