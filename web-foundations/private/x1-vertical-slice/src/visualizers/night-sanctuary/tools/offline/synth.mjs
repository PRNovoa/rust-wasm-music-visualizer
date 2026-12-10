// Synthetic test songs with known strike times. A "strike" is a low, heavy hit (kick or
// boom); sustained bass, choir-like pads, snares and hi-hats are deliberately not strikes.
// Everything is seeded, so every run builds identical audio.
const RATE = 44100;

function rng(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
}

function track(seconds) {
  return new Float32Array(Math.round(seconds * RATE));
}

// Kick: 120 → 45 Hz pitch sweep with a 0.15 s decay.
export function kick(out, at, gain) {
  let phase = 0;
  const start = Math.round(at * RATE);
  for (let i = 0; i < 0.4 * RATE && start + i < out.length; i++) {
    const t = i / RATE;
    phase += 2 * Math.PI * (45 + 75 * Math.exp(-t / 0.04)) / RATE;
    out[start + i] += gain * Math.sin(phase) * Math.exp(-t / 0.15);
  }
}

// Snare: noise plus a 190 Hz body, 0.12 s decay. High-passed noise keeps its bass low.
function snare(out, at, gain, noise) {
  const start = Math.round(at * RATE);
  let previous = 0;
  for (let i = 0; i < 0.3 * RATE && start + i < out.length; i++) {
    const t = i / RATE;
    const white = noise();
    const bright = white - previous;
    previous = white;
    out[start + i] += gain * (0.7 * bright + 0.3 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t / 0.12);
  }
}

// Hi-hat: differentiated noise, 0.03 s decay.
export function hat(out, at, gain, noise) {
  const start = Math.round(at * RATE);
  let previous = 0;
  for (let i = 0; i < 0.1 * RATE && start + i < out.length; i++) {
    const white = noise();
    out[start + i] += gain * (white - previous) * Math.exp(-(i / RATE) / 0.03);
    previous = white;
  }
}

// Sustained bass drone that changes note every 2 s with 0.3 s crossfades, plus a choir-like
// mid pad (three detuned voices). Pads swell in over 0.5 s, as real pads do; a sound that
// appears within ~0.2 s is an attack and does count as an onset. Neither pad is a strike.
export function pads(out, { bass = 0.25, choir = 0.12, from = 0, to = out.length / RATE } = {}) {
  const notes = [55, 65.4, 73.4, 49];
  for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) {
    const t = i / RATE;
    const slot = Math.floor(t / 2);
    const into = t - slot * 2;
    // The first note has no predecessor to crossfade from.
    const fade = t - into < from ? 1 : Math.min(1, into / 0.3);
    const current = notes[slot % notes.length], previous = notes[(slot + 3) % notes.length];
    const drone = fade * Math.sin(2 * Math.PI * current * t) + (1 - fade) * Math.sin(2 * Math.PI * previous * t);
    const voices = Math.sin(2 * Math.PI * 330 * t) + Math.sin(2 * Math.PI * 415.3 * t) + Math.sin(2 * Math.PI * 494 * t + Math.sin(2 * Math.PI * 5 * t));
    const swell = Math.min(1, (t - from) / 0.5);
    out[i] += swell * (bass * drone + choir * voices / 3);
  }
}

// Drum kit at `bpm`: kicks on beats 1 and 3, snares on 2 and 4, hats on every eighth.
function kit(out, { bpm, from, to, gain = 1, noise }) {
  const beat = 60 / bpm;
  const strikes = [];
  for (let n = 0, at = from; at < to - 0.4; n++, at = from + n * beat) {
    if (n % 2 === 0) { kick(out, at, 0.7 * gain); strikes.push(at); } else snare(out, at, 0.35 * gain, noise);
    hat(out, at, 0.12 * gain, noise);
    hat(out, at + beat / 2, 0.1 * gain, noise);
  }
  return strikes;
}

// Plucked bass note: a sudden low sound like a kick, but pitched and longer (5 ms attack,
// 0.3 s decay, with its octave). It is not a strike, which makes it the hardest decoy.
function pluck(out, at, hz, gain) {
  const start = Math.round(at * RATE);
  for (let i = 0; i < 0.6 * RATE && start + i < out.length; i++) {
    const t = i / RATE;
    const envelope = Math.min(1, t / 0.005) * Math.exp(-t / 0.3);
    out[start + i] += gain * envelope * (Math.sin(2 * Math.PI * hz * t) + 0.4 * Math.sin(4 * Math.PI * hz * t));
  }
}

const done = (samples, strikes) => ({ samples, sampleRate: RATE, strikes });

export const SCENARIOS = [
  {
    name: 'kicks over sustained bass and choir',
    proves: 'Held notes and note changes in the bass do not fire; the kicks on top do.',
    allow: { falseTriggers: 1, why: 'the pad swells in from total silence at 0 s; 0.15 s in, while the analyser window is still filling, its bass grows ~1.5x per frame like an attack' },
    build() {
      const out = track(20);
      pads(out);
      const strikes = [];
      for (let at = 0.5; at < 19.5; at += 0.5) { kick(out, at, 0.6); strikes.push(at); }
      return done(out, strikes);
    },
  },
  {
    name: 'full kit: kick, snare, hi-hat',
    proves: 'Only the kicks fire; snares and hats belong to the mids and highs.',
    build() {
      const out = track(20);
      return done(out, kit(out, { bpm: 110, from: 0.5, to: 20, noise: rng(427) }));
    },
  },
  {
    name: 'tempo ramp 60 to 180 BPM',
    proves: 'Keeps up as kicks speed up and never double-fires.',
    build() {
      const out = track(20);
      const strikes = [];
      for (let at = 0.5; at < 19.5;) {
        kick(out, at, 0.7);
        strikes.push(at);
        const bpm = 60 + 120 * (at / 19.5);
        at += 60 / bpm;
      }
      return done(out, strikes);
    },
  },
  {
    name: 'loud section then quiet section (-20 dB)',
    proves: 'The adaptive threshold follows the song level instead of a fixed number.',
    allow: {
      falseTriggers: 1, why: 'the pad swells in from total silence at 0 s; 0.15 s in, while the analyser window is still filling, its bass grows ~1.5x per frame like an attack',
      misses: 1, whyMisses: 'known limit (final audit N3): the quiet kick at 13.5 s sits on a drone of similar level and its attack spreads over three frames (bass 0.013, 0.020, 0.027); no frame beats the one before by 1.3x + 0.004, so neither live nor the scan fires',
    },
    build() {
      const out = track(24);
      const noise = rng(7);
      pads(out, { from: 0, to: 12 });
      pads(out, { bass: 0.025, choir: 0.012, from: 12, to: 24 });
      const strikes = [
        ...kit(out, { bpm: 120, from: 0.5, to: 12, noise }),
        ...kit(out, { bpm: 120, from: 12.5, to: 24, gain: 0.1, noise }),
      ];
      return done(out, strikes);
    },
  },
  {
    name: 'full song: kick, plucked bass line, snare, hats, choir',
    proves: 'Kicks fire; plucked bass notes on the off-beats (also sudden and low) should not.',
    knownLimit: 'Both detectors read one bass band (35-250 Hz), where a plucked bass note looks like a kick, so plucks also fire. Telling them apart needs more than one band.',
    build() {
      const out = track(24);
      const noise = rng(2077);
      pads(out, { bass: 0, choir: 0.12 });
      const strikes = kit(out, { bpm: 124, from: 0.5, to: 24, noise });
      const beat = 60 / 124, line = [55, 55, 82.4, 73.4, 65.4, 65.4, 98, 73.4];
      for (let n = 0, at = 0.5 + beat / 2; at < 23.5; n++, at += beat) pluck(out, at, line[n % line.length], 0.3);
      return done(out, strikes);
    },
  },
  {
    name: 'silence, music, silence',
    proves: 'Nothing fires in silence, before or after the music.',
    build() {
      const out = track(20);
      pads(out, { from: 5, to: 15 });
      return done(out, kit(out, { bpm: 100, from: 5.5, to: 15, noise: rng(99) }));
    },
  },
];

// Songs with a known tempo and downbeat, for the beat float (tools/offline/float-sync.mjs).
// Kicks on every beat, the first of each bar louder; a choir pad underneath. `beats` and
// `downbeats` are the true times.
function beats(out, { bpm, from, to, accent = 0.9, other = 0.55, pattern = [0, 1, 2, 3] }) {
  const beat = 60 / bpm;
  const all = [], downbeats = [];
  for (let bar = 0; from + bar * 4 * beat < to - 0.4; bar++) {
    const start = from + bar * 4 * beat;
    downbeats.push(start);
    for (let n = 0; n < 4; n++) all.push(start + n * beat);
    for (const position of pattern) {
      const at = start + position * beat;
      if (at < to - 0.4) kick(out, at, position === 0 ? accent : other);
    }
  }
  return { beats: all.filter((t) => t < to - 0.4), downbeats };
}

const tempoSong = (samples, { beats: all, downbeats }) => ({ samples, sampleRate: RATE, beats: all, downbeats });

export const TEMPO_SONGS = [
  ...[70, 96, 120, 140, 174].map((bpm) => ({
    name: `${bpm} BPM, accented downbeats`,
    bpm,
    build() {
      const out = track(60);
      pads(out, { bass: 0, choir: 0.1 });
      return tempoSong(out, beats(out, { bpm, from: 0.5, to: 60 }));
    },
  })),
  {
    name: 'tempo change 120 to 96 BPM at 20 s',
    bpm: 96,
    build() {
      const out = track(64);
      pads(out, { bass: 0, choir: 0.1 });
      const a = beats(out, { bpm: 120, from: 0.5, to: 20 });
      const b = beats(out, { bpm: 96, from: 20, to: 64 });
      return tempoSong(out, { beats: [...a.beats, ...b.beats], downbeats: [...a.downbeats, ...b.downbeats] });
    },
  },
  {
    name: 'syncopated 100 BPM (kicks on 1, 2.5, 3, 4)',
    bpm: 100,
    build() {
      const out = track(60);
      pads(out, { bass: 0, choir: 0.1 });
      return tempoSong(out, beats(out, { bpm: 100, from: 0.5, to: 60, pattern: [0, 1.5, 2, 3] }));
    },
  },
  {
    name: 'beatless 10 s intro, then 110 BPM',
    bpm: 110,
    build() {
      const out = track(60);
      pads(out, { bass: 0.2, choir: 0.12 });
      return tempoSong(out, beats(out, { bpm: 110, from: 10, to: 60 }));
    },
  },
];
