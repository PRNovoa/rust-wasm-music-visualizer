//! `Signal`: the whole path after the FFT in one call per frame. JS writes the analyser
//! arrays into its buffers in Wasm memory; `signal_step` returns the visual values.
//!
//! With a scanned song's cue timeline (cues.rs) the music is read at the playing position:
//! overall intensity drives the storm, the mid and high curves the glow and fireflies, and the
//! scanned bass attacks the accents. Without one (no scan yet, a failed or over-long scan) the
//! live analyser drives the same responses. The live onset detector always runs: it refines
//! the beat clock.

use crate::cues::{Cues, LATE, absolute_intensity};
use crate::envelopes::{envelope, intensity, tension};
use crate::features::features;
use crate::float::Float;
use crate::mappings::{
    ACCENT_DECAY, ACCENT_RISE, ATMOSPHERE, GLOW_STORM, LIGHTNING_GAP, LIGHTNING_STRENGTH,
    LIVE_LEVEL, MIST_SPEED, MIST_STORM, cloth, emissive, fireflies, fog_cards, fog_density, glow,
    lightning, mist_opacity, moonbeam, strike_light,
};
use crate::onset::{
    GAP, GAP_ATTACK, GAP_BASS_RMS, bass_peak, flash_allowed, onset, onset_baseline,
    strike_reference,
};
use crate::prescan::{SONG_LEN, Song};
use crate::scene_effects::{
    Accent, CLOTH_LIFT, EFFECTS_HEAD, EFFECTS_LEN, FLARE, Gesture, SceneEffects,
};
use crate::tempo::Tempo;
use crate::util::{approach, frame, unit};

/// Analyser buffer sizes: fftSize 2048 gives 2048 samples and 1024 bins.
pub const WAVEFORM_LEN: usize = 2048;
pub const SPECTRUM_LEN: usize = 1024;
/// Output array order; src/signal.js mirrors it. `flash`, `fired`, `jumped` are 0 or 1;
/// `onsets` counts; `downbeat` is 0..3. Ranges: hover -0.2..0.2 m, tilt and sway radians
/// (float.rs), beatPeriod 0.3..1.5 s, the phases, confidences and lightning 0..1,
/// mistDrift metres (grows with media time), mistOpacity 0.084..0.32 (0.12..0.32 thinned by gather). `fired` is a bass accent
/// (a scanned attack reached, or the live detector without a timeline) and `strike` the
/// accent light 0..1 (the slow swell with reduced motion); `intensity` is the song's overall
/// level here 0..1 and `atmosphere` the slower storm the fog, mist and wind follow. The last
/// 14 are Titania's body light, the pulses, the wind, the cloth and flutter clocks and the
/// flare (scene_effects.rs, which documents ranges); `forward` is the seconds the shown song
/// position moved forward this step (0 while it holds or across a jump). After it, the pulses'
/// ages and strengths, the breath and the reduced-motion warmth (scene_effects.rs).
pub const OUTPUT: [&str; 64] = [
    "rms",
    "bass",
    "mid",
    "high",
    "cloth",
    "glow",
    "fireflies",
    "fogDensity",
    "strike",
    "tension",
    "flash",
    "onsets",
    "fired",
    "hover",
    "strikeLight",
    "moonbeam",
    "emissive",
    "fogCards",
    "jumped",
    "tilt",
    "sway",
    "beatPeriod",
    "tempoConfidence",
    "beatPhase",
    "downbeat",
    "downbeatConfidence",
    "floatPhase",
    "lightning",
    "mistDrift",
    "mistOpacity",
    "intensity",
    "atmosphere",
    "auraOpacity",
    "windPhase",
    "windStrength",
    "pulseRadius0",
    "pulseRadius1",
    "pulseRadius2",
    "pulseRadius3",
    "pulseOpacity0",
    "pulseOpacity1",
    "pulseOpacity2",
    "pulseOpacity3",
    "clothPhase",
    "flutterPhase",
    "flare",
    "forward",
    "pulseAge0",
    "pulseAge1",
    "pulseAge2",
    "pulseAge3",
    "pulseStrength0",
    "pulseStrength1",
    "pulseStrength2",
    "pulseStrength3",
    "breathRadius",
    "breathEnd",
    "breathAge",
    "breathStrength",
    "warmRadius",
    "warmLevel",
    "reach",
    "unfurl",
    "gather",
];
/// Live fallback (no timeline): a permitted accent at least this strong, in a storm at least
/// LIVE_GESTURE_STORM and LIVE_GESTURE_GAP real seconds after the last, is a gesture (Designed,
/// rare by construction).
const LIVE_GESTURE_STRENGTH: f32 = 0.7;
const LIVE_GESTURE_STORM: f32 = 0.4;
const LIVE_GESTURE_GAP: f64 = 8.0;
pub const OUTPUT_LEN: usize = OUTPUT.len();
const FORWARD: usize = slot("forward");
/// Task 5's outputs, after the effects.
const REACH: usize = slot("reach");
const UNFURL: usize = slot("unfurl");
const GATHER: usize = slot("gather");
const WIND_STRENGTH_OUT: usize = slot("windStrength");
const TAIL: usize = 3;
const _: () = assert!(FORWARD == OUTPUT_LEN - TAIL - EFFECTS_LEN - 1 + EFFECTS_HEAD);
const _: () = assert!(REACH == OUTPUT_LEN - TAIL && UNFURL == REACH + 1 && GATHER == REACH + 2);
/// Held Breath (Task 12f Step 6): over the GATHER_LEAD s before a gesture whose release would
/// be permitted, gather eases in 0 -> 1 and ends on it. It stills the wind by GATHER_STILL,
/// dims the glow, the emissive and the strike light by GATHER_DIM, thins the mist by
/// GATHER_MIST and stops its roll (Designed).
pub const GATHER_LEAD: f64 = 1.5;
const GATHER_STILL: f32 = 0.8;
const GATHER_DIM: f32 = 0.35;
const GATHER_MIST: f32 = 0.3;
/// Without a scan, reach follows the level over LIVE_REACH s, from LIVE_REACH_LOW (0) to
/// LIVE_REACH_HIGH (1): causal, so it lags the song (Designed).
const LIVE_REACH: f32 = 10.0;
const LIVE_REACH_LOW: f32 = 0.2;
const LIVE_REACH_HIGH: f32 = 0.7;

/// The index of output `name` (a compile error if it is not in OUTPUT): consumers that read
/// a copy of the output (swarm.rs) address it by name.
pub const fn slot(name: &str) -> usize {
    let mut i = 0;
    while i < OUTPUT.len() {
        let (a, b) = (OUTPUT[i].as_bytes(), name.as_bytes());
        if a.len() == b.len() {
            let mut k = 0;
            while k < a.len() && a[k] == b[k] {
                k += 1;
            }
            if k == a.len() {
                return i;
            }
        }
        i += 1;
    }
    panic!("no such output")
}
/// Bass envelope attack in seconds (the release is the smoothing control).
const ATTACK: f32 = 0.05;
/// The high envelope attacks this fast: the fireflies may jump with the music.
const LIGHT_ATTACK: f32 = 0.03;
/// The mids (the warm glow around Titania) swell and fade slowly: phrases, not hits. Bass
/// strikes keep the quick accents (Designed, Task 12c).
const MID_ATTACK: f32 = 0.45;
const MID_RELEASE: f32 = 1.4;
/// The cloth's slow bass envelope: attack and release in seconds.
const CLOTH_ATTACK: f32 = 0.6;
const CLOTH_RELEASE: f32 = 1.5;
/// Scene sensitivity for bass, mid and high. A real mix puts far less energy in one band than
/// a test tone: at 70% gain, WALT and Thais reach about 0.09 bass, 0.12 mid and 0.05-0.07 high
/// in their loudest 1% (tools/offline analyser). These gains bring a loud passage near 1 for
/// the scene mappings (Designed). The strike detector and the meters keep the raw values: the
/// onset rule is relative to the song's own level.
pub const SCENE_GAIN: [f32; 3] = [10.0, 8.0, 14.0];
/// The playback gain every level constant was tuned at (the default volume). The analyser
/// hears the recording before the volume control, so the volume never changes the scene: live
/// features are scaled by this (or by the scan's gain) instead.
pub const TUNED_GAIN: f32 = 0.7;
/// Media time running back more than this (seconds) is a loop wrap or a seek, not audio clock
/// jitter: the signal forgets its history.
pub const JUMP_BACK: f64 = 0.5;
/// Live strikes that can wait to be heard at once: the 0.1 s lockout and the 0.5 s latency
/// limit allow at most 6.
const HELD: usize = 8;
/// Media time running ahead more than this beyond the raw frame interval is a seek forward.
pub const JUMP_AHEAD: f64 = 1.0;
/// The largest output latency the presentation correction trusts (seconds).
pub const LATENCY_MAX: f32 = 0.5;

/// How far behind media time a frame should show the song: the audio still on its way to the
/// listener (the browser's `outputLatency` estimate), less the one frame the drawing takes to
/// appear. `Signal::step` smooths it so the position never runs backwards. Measured on the RTX 2060 with tools/browser/av-sync.mjs: uncorrected, the accent
/// was drawn about 20 ms before the browser's estimate of when the kick is heard; the rest of
/// the output path (driver, speaker, Bluetooth) is not measured. Missing or hostile latency
/// means none.
pub fn presentation(latency: f32, delta: f32) -> f64 {
    let latency = if latency.is_finite() {
        latency.clamp(0.0, LATENCY_MAX)
    } else {
        0.0
    };
    f64::from((latency - frame(delta)).max(0.0))
}

/// The beat grid drives only where the song keeps it: local rhythm (cues.rs) at least this,
/// twice the chance share of the flux on the beats (the scan's own minimum for a grid).
pub const GRID_RHYTHM: f32 = 0.5;

/// All per-frame state, plus the analyser buffers JS writes into and the output it reads.
#[repr(C)]
pub struct Signal {
    pub waveform: [f32; WAVEFORM_LEN],
    pub spectrum: [f32; SPECTRUM_LEN],
    /// Where JS copies a finished scan's SONG values (`signal_song` reads them).
    pub song_input: [f32; SONG_LEN],
    output: [f32; OUTPUT_LEN],
    /// The live level's slow follower (reach without a scan).
    live_reach: f32,
    /// The wind strength last shown: reduced motion holds it (gather included).
    shown_wind: f32,
    /// Tests: a control run with no gather (and nothing else changed).
    #[cfg(test)]
    no_gather: bool,
    bass_env: f32,
    /// Slow bass envelope for the cloth.
    slow_bass: f32,
    mid: f32,
    high: f32,
    baseline: f32,
    peak: f32,
    /// Bass of the previous frame, for the gap rule.
    last_bass: f32,
    /// Seconds left for a bass attack that began after a gap to reach its FFT peak.
    gap_left: f32,
    pulse: f32,
    swell: f32,
    tension: f32,
    onsets: u32,
    /// Media times in f64: an f32 loses milliseconds after a few minutes of song.
    last_onset: f64,
    last_flash: f64,
    /// Media time of the previous step; NaN before the first one.
    last_time: f64,
    /// Seconds of frame time since the last lightning bolt (drives its envelope).
    bolt_age: f32,
    /// Media time of the last bolt: the gap is counted like the flash cap, in media time.
    last_bolt: f64,
    /// Seconds of real frame time this signal has advanced (raw deltas), and its value at the
    /// last flash and the last bolt. Kept through resets, seeks and loop wraps: media time
    /// starts over there, so a short loop would otherwise reopen the flash cap at every wrap.
    clock: f64,
    flash_clock: f64,
    bolt_clock: f64,
    /// Real time of the last live-fallback gesture (kept like the flash clock).
    gesture_clock: f64,
    tempo: Tempo,
    /// Kept through resets and jumps: Titania must not snap to a new height.
    float: Float,
    /// The pre-scanned song (levels, lightning rule, grid), kept through resets and jumps.
    song: Song,
    /// Scan gain over analyser gain: live features times this are on the scan's scale.
    ratio: f32,
    /// The song's cue timeline; empty without a scan. Kept through resets and jumps.
    cues: Cues,
    /// Live fallback: smoothed power of the RMS, for the overall intensity.
    power: f32,
    /// Bass accent: its decaying target and the light following it.
    accent_target: f32,
    /// Presentation delay (seconds behind media time) and the media time it was set at.
    delay: f64,
    media: f64,
    /// Media time of a live frame's audio minus its presentation position: the analyser
    /// measures the window centre, before the presentation delay.
    lag: f64,
    /// Live strikes not heard yet: (presentation position they play at, strength), oldest
    /// first. A reset empties it (a seek or wrap must not replay them).
    held: [(f64, f32); HELD],
    held_len: usize,
    /// The slow storm (fog, mist, wind) following the tension.
    atmosphere: f32,
    /// Titania's aura, its pulses and the wind; a reset puts the pulses out only.
    effects: SceneEffects,
    /// Metres the ground mist has drifted; kept through resets so it never jumps.
    mist: f64,
}

impl Default for Signal {
    fn default() -> Self {
        Self::new()
    }
}

impl Signal {
    pub fn new() -> Self {
        Signal {
            waveform: [0.0; WAVEFORM_LEN],
            spectrum: [f32::NEG_INFINITY; SPECTRUM_LEN],
            song_input: [0.0; SONG_LEN],
            output: [0.0; OUTPUT_LEN],
            live_reach: 0.0,
            shown_wind: 0.0,
            #[cfg(test)]
            no_gather: false,
            bass_env: 0.0,
            slow_bass: 0.0,
            mid: 0.0,
            high: 0.0,
            baseline: 0.0,
            peak: 0.0,
            last_bass: 0.0,
            gap_left: 0.0,
            pulse: 0.0,
            swell: 0.0,
            tension: 0.0,
            onsets: 0,
            last_onset: f64::NEG_INFINITY,
            last_flash: f64::NEG_INFINITY,
            last_time: f64::NAN,
            bolt_age: f32::INFINITY,
            last_bolt: f64::NEG_INFINITY,
            clock: 0.0,
            flash_clock: f64::NEG_INFINITY,
            bolt_clock: f64::NEG_INFINITY,
            gesture_clock: f64::NEG_INFINITY,
            tempo: Tempo::new(),
            float: Float::new(),
            song: Song::DEFAULT,
            ratio: 1.0,
            cues: Cues::default(),
            power: 0.0,
            accent_target: 0.0,
            delay: f64::NAN,
            media: f64::NAN,
            lag: 0.0,
            held: [(0.0, 0.0); HELD],
            held_len: 0,
            atmosphere: 0.0,
            effects: SceneEffects::new(),
            mist: 0.0,
        }
    }

    /// Use a pre-scanned song whose analyser hears the recording at `gain` (1 in the app: the
    /// analyser sits before the volume). The grid's live fit is kept. Without a scan the
    /// features are brought to the tuned gain.
    pub fn use_song(&mut self, song: Song, gain: f32) {
        self.song = song;
        let reference = if song.scan_gain > 0.0 {
            song.scan_gain
        } else {
            TUNED_GAIN
        };
        self.ratio = if gain.is_finite() && gain > 0.0 {
            reference / gain
        } else {
            1.0
        };
        self.tempo.set_grid(song.grid);
    }

    /// Room for a song's cue timeline of `len` floats; the old one is dropped. See cues.rs.
    pub fn cues_input(&mut self, len: usize) -> Option<&mut [f32]> {
        self.cues.input(len)
    }

    /// Use the timeline written into `cues_input`; false (live analysis) if it is invalid.
    pub fn use_cues(&mut self) -> bool {
        let valid = self.cues.commit();
        self.last_time = f64::NAN; // the next step puts the cursor at the playing position
        valid
    }

    /// A band feature on the scene's 0..1 scale: the song's floor maps to 0, its loud level to 1.
    /// `x` is already on the scan's scale (`advance` applies the ratio).
    fn level(&self, band: usize, x: f32) -> f32 {
        unit((x - self.song.floor[band]) * self.song.gain[band])
    }

    /// Forget every envelope, the baseline, the peak, the lockout, the tempo and the onset
    /// count. The float keeps its phase and height so Titania glides on instead of snapping;
    /// the song, its timeline (the cursor moves at the next step) and the real-time flash and
    /// bolt limits are kept too. A visible bolt goes out: a paused scene steps once after a
    /// reset and must not freeze a lit sky.
    pub fn reset(&mut self) {
        let (waveform, spectrum, float) = (self.waveform, self.spectrum, self.float);
        let (song_input, song, ratio) = (self.song_input, self.song, self.ratio);
        let cues = core::mem::take(&mut self.cues);
        let (clock, flash_clock, bolt_clock) = (self.clock, self.flash_clock, self.bolt_clock);
        let gesture_clock = self.gesture_clock;
        // The presentation delay is the output path's, not the song's: a jump keeps it, so the
        // shown position cannot rewind on the frames after a wrap or seek.
        let (delay, media, lag) = (self.delay, self.media, self.lag);
        // The wind glides on (it is shown on the plants), as its last shown strength does.
        let (mut effects, mist, shown_wind) = (self.effects, self.mist, self.shown_wind);
        effects.clear_pulses();
        *self = Signal {
            waveform,
            spectrum,
            song_input,
            float,
            song,
            ratio,
            clock,
            flash_clock,
            bolt_clock,
            gesture_clock,
            cues,
            delay,
            media,
            lag,
            effects,
            mist,
            shown_wind,
            ..Signal::new()
        };
        self.tempo.set_grid(song.grid);
    }

    /// Read the buffers (`fft_size` samples, `fft_size / 2` bins) and advance one frame at the
    /// presentation position of media `time` (see `presentation`).
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        sample_rate: f32,
        fft_size: f32,
        time: f64,
        delta: f32,
        storm: f32,
        release: f32,
        reduced: f32,
        latency: f32,
    ) -> &[f32; OUTPUT_LEN] {
        let n = if fft_size.is_finite() && fft_size >= 1.0 {
            (fft_size as usize).min(WAVEFORM_LEN)
        } else {
            0
        };
        let input = features(
            &self.waveform[..n],
            &self.spectrum[..n / 2],
            sample_rate,
            fft_size,
        );
        // The delay may shrink at once but grows by at most half the media time that passed,
        // so the shown position never runs backwards with uneven frame intervals.
        let wanted = presentation(latency, delta);
        let passed = time - self.media;
        self.delay = if self.delay.is_nan() || !passed.is_finite() {
            wanted
        } else {
            self.delay + (wanted - self.delay).min(0.5 * passed.max(0.0))
        };
        if time.is_finite() {
            self.media = time;
        }
        let centre = if sample_rate.is_finite() && sample_rate > 0.0 {
            n as f64 / 2.0 / f64::from(sample_rate)
        } else {
            0.0
        };
        self.lag = self.delay - centre;
        self.advance(
            input,
            time - self.delay,
            delta,
            storm,
            release,
            reduced >= 0.5,
        )
    }

    /// One frame from features `[rms, bass, mid, high]`; `time` is media time in seconds and
    /// `delta` the raw frame interval (capped at 0.1 s inside). A loop wrap or seek, seen as
    /// media time jumping, resets the history first and reports `jumped`.
    pub fn advance(
        &mut self,
        raw: [f32; 4],
        time: f64,
        delta: f32,
        storm: f32,
        release: f32,
        reduced: bool,
    ) -> &[f32; OUTPUT_LEN] {
        let t = if time.is_finite() { time } else { 0.0 };
        let moved = t - self.last_time;
        let interval = if delta.is_finite() {
            f64::from(delta.max(0.0))
        } else {
            0.0
        };
        // NaN `moved` (first step) compares false: not a jump.
        let jumped = moved < -JUMP_BACK || moved > interval + JUMP_AHEAD;
        // Seconds the shown position moved forward: 0 while it holds (buffering), across a
        // jump or jitter backwards. The pulses, gusts and mist move with it.
        let forward = if jumped || !moved.is_finite() {
            0.0
        } else {
            moved.max(0.0)
        };
        if jumped {
            self.reset();
        }
        // Live features on the scan's (or the tuned) scale; the meters keep the raw ones.
        let [rms, bass, mid, high] = raw.map(|x| x * self.ratio);
        // First step after a reset, a jump or a new timeline: the cursor moves to the playing
        // position (cues.rs `seek`: nothing older than LATE is replayed).
        let fresh = self.last_time.is_nan();
        self.last_time = t;
        self.clock += interval;
        let dt = frame(delta);
        self.gap_left = (self.gap_left - dt).max(0.0);
        let rising = unit(bass) > self.last_bass;
        let extended_gap = self.gap_left > 0.0 && rising && unit(bass) >= GAP_BASS_RMS * unit(rms);
        let fired = onset(
            bass,
            strike_reference(self.peak, if extended_gap { 0.0 } else { self.last_bass }),
            self.baseline,
            (t - self.last_onset) as f32,
            rms,
        );
        if !rising || fired == 1.0 {
            self.gap_left = 0.0;
        } else if self.last_bass < GAP * self.peak {
            self.gap_left = GAP_ATTACK;
        }
        let mut flash = 0.0;
        // Transient lights age by the real time that passed (a stall must not hold them lit).
        let elapsed = interval as f32;
        self.bolt_age += elapsed;
        let live = t + self.lag; // when the live frame's audio plays, in media time
        let timeline = self.cues.is_active();
        self.tempo
            .support(!timeline || self.cues.rhythm(t) >= GRID_RHYTHM);
        self.tempo.advance(delta, t);
        self.tempo.hear(bass, live);
        if fired == 1.0 {
            self.last_onset = t;
            if !timeline {
                self.tempo.onset(live, bass);
            }
        }
        // The accent: a scanned attack at this position, or the live strike without a timeline.
        // Its light fades with ACCENT_DECAY s and rises in ACCENT_RISE s, at any frame rate.
        self.accent_target *= (-elapsed / ACCENT_DECAY).exp();
        if timeline && fresh {
            self.cues.seek(t);
        }
        // (strength, reserved): a reserved attack sits in the cooldown before a gesture.
        // With a timeline, the first step after a reset, a jump or a new timeline only
        // positions the cursor: a paused scene steps once there and holds it, so a launch
        // would freeze at its first frame (the playing scene shows it a few frames in). The
        // next step launches what is still at most LATE old.
        let position_only = timeline && fresh;
        let mut accent = if !timeline {
            // A live strike shows when its audio is heard, not when the analyser caught it:
            // with a long output latency (Bluetooth) that is a few frames later.
            if fired == 1.0 && self.held_len < HELD {
                self.held[self.held_len] = (live.max(t), self.level(0, bass));
                self.held_len += 1;
            }
            // After a stall, held strikes more than LATE old are dropped, as scanned ones are.
            let stale = self.held[..self.held_len]
                .iter()
                .take_while(|h| h.0 < t - LATE)
                .count();
            self.held.copy_within(stale..self.held_len, 0);
            self.held_len -= stale;
            (self.held_len > 0 && self.held[0].0 <= t).then(|| {
                let strength = self.held[0].1;
                self.held.copy_within(1..self.held_len, 0);
                self.held_len -= 1;
                (strength, false)
            })
        } else if position_only {
            self.held_len = 0;
            None
        } else {
            self.held_len = 0; // a timeline took over: its own attacks are shown instead
            // The beat clock hears the scanned attacks at their own times.
            self.cues.take(t).map(|a| {
                self.tempo.onset(a.time, a.strength);
                (a.strength, a.reserved)
            })
        };
        let mut gesture = if position_only {
            None
        } else {
            self.cues.take_gesture(t).map(|(when, strength)| {
                self.tempo.onset(when, strength);
                strength
            })
        };
        // The cap holds in media time and in real time (across loop wraps and seeks).
        let permitted = |s: &Self| {
            flash_allowed((t - s.last_flash) as f32) == 1.0
                && flash_allowed((s.clock - s.flash_clock) as f32) == 1.0
        };
        // Without a timeline a rare, strong accent in a storm is the gesture instead.
        if let Some((strength, _)) = accent.filter(|_| !timeline)
            && strength >= LIVE_GESTURE_STRENGTH
            && self.atmosphere >= LIVE_GESTURE_STORM
            && self.clock - self.gesture_clock >= LIVE_GESTURE_GAP
            && permitted(self)
        {
            self.gesture_clock = self.clock;
            gesture = Some(strength);
            accent = None;
        }
        let fired = if accent.is_some() || gesture.is_some() {
            1.0
        } else {
            0.0
        };
        // A gesture takes the flash permission (its flare is a bright release); while reduced
        // it only warms (no light to count). Denied, it does not launch at all.
        let mut breath = None;
        // The strength of this frame's permitted release (a gesture or a flash; with reduced
        // motion the accent it would have been): lightning may ride on it.
        let mut released: Option<f32> = None;
        if let Some(strength) = gesture {
            self.onsets += 1;
            if permitted(self) {
                breath = Some(strength);
                released = Some(strength);
                if !reduced {
                    self.last_flash = t;
                    self.flash_clock = self.clock;
                }
            }
        }
        let mut launch = None;
        if let Some((strength, true)) = accent {
            // Reserved: a plant kick only (no flash, light, swell or permission).
            self.onsets += 1;
            launch = Some(Accent {
                strength,
                bright: false,
            });
        } else if let Some((strength, false)) = accent {
            self.onsets += 1;
            let allowed = permitted(self);
            if allowed {
                // Reduced motion keeps the accent as a slow swell (below), never a flash.
                self.accent_target = self.accent_target.max(unit(strength));
                released = Some(released.map_or(strength, |r| r.max(strength)));
            }
            if !reduced && allowed {
                flash = 1.0;
                launch = Some(Accent {
                    strength,
                    bright: true,
                });
                self.last_flash = t;
                self.flash_clock = self.clock;
            }
        }
        // Lightning rides on a strong release (a flash or a gesture, so it stays inside the
        // flash cap); with reduced motion it is a slow swell instead of a flash. A bolt waits
        // for the previous one to fade (the slow swell outlasts the gap).
        let faded = lightning(self.bolt_age, if reduced { 1.0 } else { 0.0 }) < 0.05;
        if let Some(strength) = released
            && strength >= LIGHTNING_STRENGTH
            && self.tension >= self.song.lightning
            && t - self.last_bolt >= f64::from(LIGHTNING_GAP)
            && self.clock - self.bolt_clock >= f64::from(LIGHTNING_GAP)
            && faded
        {
            self.bolt_age = 0.0;
            self.last_bolt = t;
            self.bolt_clock = self.clock;
        }
        self.baseline = onset_baseline(self.baseline, bass, delta);
        self.peak = bass_peak(self.peak, bass, delta);
        self.last_bass = unit(bass);
        let scene_bass = self.level(0, bass);
        self.bass_env = envelope(self.bass_env, scene_bass, delta, ATTACK, release);
        self.slow_bass = approach(
            self.slow_bass,
            scene_bass,
            delta,
            if scene_bass > self.slow_bass {
                CLOTH_ATTACK
            } else {
                CLOTH_RELEASE
            },
        );
        let light = |previous, input| envelope(previous, input, delta, LIGHT_ATTACK, release);
        // The music at this position: the timeline, or the live analyser without one.
        let (scene_mid, scene_high, level) = if self.cues.is_active() {
            (self.cues.mid(t), self.cues.high(t), self.cues.intensity(t))
        } else {
            self.power = approach(self.power, unit(rms) * unit(rms), delta, LIVE_LEVEL);
            (
                self.level(1, mid),
                self.level(2, high),
                absolute_intensity(f64::from(self.power)),
            )
        };
        let reach = if self.cues.is_active() {
            self.cues.reach(t)
        } else {
            self.live_reach = approach(self.live_reach, level, delta, LIVE_REACH);
            unit((self.live_reach - LIVE_REACH_LOW) / (LIVE_REACH_HIGH - LIVE_REACH_LOW))
        };
        self.mid = envelope(self.mid, scene_mid, delta, MID_ATTACK, MID_RELEASE);
        self.high = light(self.high, scene_high);
        // Falling follows the target at once (it decays on its own, and a stall has aged it).
        self.pulse = if self.accent_target < self.pulse {
            self.accent_target
        } else {
            approach(self.pulse, self.accent_target, delta, ACCENT_RISE)
        };
        // Reduced motion: the accent becomes a slow swell following the pulse.
        self.swell = envelope(self.swell, self.pulse, delta, 0.4, 1.5);
        let strike = if reduced { self.swell } else { self.pulse };
        // The storm follows the song's overall level here; the fog, mist and wind settle
        // more slowly behind it.
        self.tension = tension(self.tension, intensity(level, storm), delta);
        self.atmosphere = approach(self.atmosphere, self.tension, delta, ATMOSPHERE);
        let glow = glow(unit(
            (1.0 - GLOW_STORM) * self.mid + GLOW_STORM * self.tension,
        ));
        let fog = fog_density(self.atmosphere);
        let [hover, tilt, sway] = self.float.step(delta, &self.tempo, self.tension, reduced);
        // Reduced motion starts no gather (its stilling is motion).
        let gather = if reduced { 0.0 } else { self.gather(t) };
        // The mist rolls faster as the storm builds (and stops as the forest gathers); reduced
        // motion holds it where it is.
        if !reduced {
            self.mist += forward
                * MIST_SPEED
                * (1.0 + MIST_STORM * f64::from(self.atmosphere))
                * f64::from(1.0 - gather);
        }
        let dim = 1.0 - GATHER_DIM * gather;
        let drift = self.mist as f32;
        // A breath travels as far as the song-scale reach at its launch.
        let gesture = breath.map(|strength| Gesture { strength, reach });
        let effects = self.effects.step_with(
            scene_bass,
            self.mid,
            self.atmosphere,
            delta,
            forward as f32,
            launch,
            gesture,
            self.swell,
            reduced,
        );
        let reduced = if reduced { 1.0 } else { 0.0 };
        let unfurl = self.effects.unfurl();
        let scene: [f32; OUTPUT_LEN - TAIL - EFFECTS_LEN - 1] = [
            raw[0],
            raw[1],
            raw[2],
            raw[3],
            // The mids lengthen the cloth; a breath flicks it with its flare.
            unit(
                cloth(self.slow_bass, self.atmosphere) + CLOTH_LIFT * unfurl + 0.5 * effects[FLARE],
            ),
            glow * dim,
            fireflies(self.high),
            fog,
            strike,
            self.tension,
            flash,
            self.onsets as f32,
            fired,
            hover,
            strike_light(glow, strike, reduced) * dim,
            moonbeam(glow),
            emissive(glow) * dim,
            fog_cards(fog),
            if jumped { 1.0 } else { 0.0 },
            tilt,
            sway,
            self.tempo.period(),
            self.tempo.confidence(),
            self.tempo.phase(),
            self.tempo.downbeat() as f32,
            self.tempo.downbeat_confidence(),
            self.float.phase(),
            lightning(self.bolt_age, reduced),
            drift,
            mist_opacity(self.atmosphere) * (1.0 - GATHER_MIST * gather),
            level,
            self.atmosphere,
        ];
        self.output[..scene.len()].copy_from_slice(&scene);
        self.output[scene.len()..FORWARD].copy_from_slice(&effects[..EFFECTS_HEAD]);
        self.output[FORWARD] = forward as f32;
        self.output[FORWARD + 1..REACH].copy_from_slice(&effects[EFFECTS_HEAD..]);
        self.output[REACH] = reach;
        self.output[UNFURL] = unfurl;
        self.output[GATHER] = gather;
        // The shown wind; reduced motion holds the last one shown, even mid-gather, so the plants
        // do not move.
        if reduced > 0.0 {
            self.output[WIND_STRENGTH_OUT] = self.shown_wind;
        } else {
            self.output[WIND_STRENGTH_OUT] *= 1.0 - GATHER_STILL * gather;
            self.shown_wind = self.output[WIND_STRENGTH_OUT];
        }
        &self.output
    }

    /// Held Breath at media time `t`: the ease-in toward the next gesture, if its release would
    /// be permitted then under the current flash state (media and real time); 0 without a
    /// timeline. A pure curve of the gesture's lead times that 0/1 eligibility (seek-safe).
    fn gather(&self, t: f64) -> f32 {
        #[cfg(test)]
        if self.no_gather {
            return 0.0;
        }
        let Some((when, _)) = self.cues.next_gesture_after(t) else {
            return 0.0;
        };
        let lead = when - t;
        if !(lead > 0.0 && lead <= GATHER_LEAD) {
            return 0.0;
        }
        let eligible = flash_allowed((when - self.last_flash) as f32) == 1.0
            && flash_allowed((self.clock + lead - self.flash_clock) as f32) == 1.0;
        if !eligible {
            return 0.0;
        }
        let p = (1.0 - lead / GATHER_LEAD) as f32;
        p * p
    }
}

/// Create one signal (allocated once, like the swarm, the scan and a song's cue timeline; never
/// per frame). Free it with `signal_free`.
#[unsafe(no_mangle)]
pub extern "C" fn signal_new() -> *mut Signal {
    Box::into_raw(Box::new(Signal::new()))
}

/// Release a signal from `signal_new`. Null is ignored.
///
/// # Safety
/// `signal` is null or came from `signal_new` and has not been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_free(signal: *mut Signal) {
    if !signal.is_null() {
        drop(unsafe { Box::from_raw(signal) });
    }
}

/// Where JS writes `getFloatTimeDomainData` (WAVEFORM_LEN floats). Null for a null signal.
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_waveform(signal: *mut Signal) -> *mut f32 {
    unsafe { signal.as_mut() }.map_or(core::ptr::null_mut(), |s| s.waveform.as_mut_ptr())
}

/// Where JS writes `getFloatFrequencyData` (SPECTRUM_LEN floats, dB). Null for a null signal.
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_spectrum(signal: *mut Signal) -> *mut f32 {
    unsafe { signal.as_mut() }.map_or(core::ptr::null_mut(), |s| s.spectrum.as_mut_ptr())
}

/// Advance one frame from the buffers. Returns the OUTPUT array (null for a null signal).
/// `reduced >= 0.5` means reduced motion; `latency` is the browser's output latency in
/// seconds (0 if unknown). Hostile numbers are treated as silence.
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn signal_step(
    signal: *mut Signal,
    sample_rate: f32,
    fft_size: f32,
    time: f64,
    delta: f32,
    storm: f32,
    release: f32,
    reduced: f32,
    latency: f32,
) -> *const f32 {
    unsafe { signal.as_mut() }.map_or(core::ptr::null(), |s| {
        s.step(
            sample_rate,
            fft_size,
            time,
            delta,
            storm,
            release,
            reduced,
            latency,
        )
        .as_ptr()
    })
}

/// Where JS copies a finished scan's SONG values (SONG_LEN floats). Null for a null signal.
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_song_input(signal: *mut Signal) -> *mut f32 {
    unsafe { signal.as_mut() }.map_or(core::ptr::null_mut(), |s| s.song_input.as_mut_ptr())
}

/// Use the song in the song input at playback `gain` (0..1); call again when the gain changes.
/// Zeros, or values no scan produces, restore the defaults (fixed gains and lightning rule,
/// no grid).
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_song(signal: *mut Signal, gain: f32) {
    if let Some(s) = unsafe { signal.as_mut() } {
        let song = Song::from_values(&s.song_input).unwrap_or(Song::DEFAULT);
        s.use_song(song, gain);
    }
}

/// Room for a song's cue timeline of `len` floats (cues.rs layout), dropping the old one; JS
/// writes it there and calls `signal_cues`. Null for a null signal or a length no scan
/// produces (the signal then has no timeline: live analysis).
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_cues_input(signal: *mut Signal, len: u32) -> *mut f32 {
    unsafe { signal.as_mut() }
        .and_then(|s| s.cues_input(len as usize))
        .map_or(core::ptr::null_mut(), |input| input.as_mut_ptr())
}

/// Check and use the timeline written into `signal_cues_input`. 1 if it is used, 0 if it was
/// invalid (or the signal is null): playback then uses live analysis.
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_cues(signal: *mut Signal) -> u32 {
    unsafe { signal.as_mut() }.map_or(0, |s| u32::from(s.use_cues()))
}

/// Clear the signal's state (not its buffers).
///
/// # Safety
/// `signal` is null or a live pointer from `signal_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signal_reset(signal: *mut Signal) {
    if let Some(s) = unsafe { signal.as_mut() } {
        s.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::float::{AMP_MAX, AMP_MIN};
    use crate::mappings::LIGHTNING_TENSION;
    use crate::mappings::{ACCENT_LIGHT, CLOTH_TENSION, GLOW_STORM, MIST_MAX, MIST_MIN};
    use crate::util::testing::*;

    const LOUD: [f32; 4] = [0.4, 0.7, 0.6, 0.5];
    const QUIET: [f32; 4] = [0.4, 0.05, 0.6, 0.5];

    fn click(per_second: f64, burst: f64, time: f64) -> [f32; 4] {
        let bass = if time % (1.0 / per_second) < burst {
            1.0
        } else {
            0.05
        };
        [0.5, bass, 0.3, 0.2]
    }

    /// The output without the float (hover, tilt, sway, floatPhase), the aura, the wind, its
    /// clocks and the mist's drift: they survive resets so nothing snaps (the pulses do not).
    /// What glides on across a reset: the float, the wind and its clocks, the mist, and the
    /// unfurl (geometry: it settles, never snaps). The cloth keeps the unfurl's lift; the rest
    /// of it must match.
    fn no_float(mut o: [f32; OUTPUT_LEN]) -> [f32; OUTPUT_LEN] {
        let (cloth, unfurl) = (slot("cloth"), slot("unfurl"));
        o[cloth] = ((o[cloth] - CLOTH_LIFT * o[unfurl]) * 1e5).round() / 1e5;
        for name in [
            "unfurl",
            "hover",
            "tilt",
            "sway",
            "floatPhase",
            "auraOpacity",
            "windPhase",
            "windStrength",
            "clothPhase",
            "flutterPhase",
            "mistDrift",
        ] {
            o[OUTPUT.iter().position(|n| *n == name).unwrap()] = 0.0;
        }
        o
    }

    fn at(o: &[f32; OUTPUT_LEN], name: &str) -> f32 {
        o[OUTPUT.iter().position(|n| *n == name).unwrap()]
    }

    /// Run `seconds` of 60 Hz frames from `from`; returns the last output.
    fn run(
        signal: &mut Signal,
        from: f64,
        seconds: f64,
        storm: f32,
        reduced: bool,
        input: impl Fn(f64) -> [f32; 4],
    ) -> [f32; OUTPUT_LEN] {
        let mut out = [0.0; OUTPUT_LEN];
        for i in 0..(seconds * 60.0).round() as u32 {
            let time = from + i as f64 / 60.0;
            out = *signal.advance(input(time), time, DT, storm, 0.22, reduced);
        }
        out
    }

    #[test]
    fn signal_silence_decays_everything_to_rest() {
        let mut s = Signal::new();
        run(&mut s, 0.0, 5.0, 1.0, false, |_| LOUD);
        let ten = run(&mut s, 5.0, 10.0, 1.0, false, |_| [0.0; 4]);
        assert!(
            at(&ten, "cloth") - CLOTH_TENSION * at(&ten, "atmosphere") < 0.01,
            "{ten:?}"
        );
        let twenty = run(&mut s, 15.0, 10.0, 1.0, false, |_| [0.0; 4]);
        assert!(
            at(&twenty, "cloth") < 0.01 && at(&twenty, "strike") < 1e-3,
            "{twenty:?}"
        );
        assert_eq!(
            at(&twenty, "fogDensity"),
            fog_density(at(&twenty, "atmosphere"))
        );
    }

    #[test]
    fn signal_reset_clears_state() {
        let mut s = Signal::new();
        run(&mut s, 0.0, 3.0, 1.0, false, click_fn(2.0));
        s.reset();
        // Everything starts over, a lit bolt included (only the float glides on).
        let fresh = *Signal::new().advance(QUIET, 0.0, DT, 1.0, 0.22, false);
        assert_eq!(
            no_float(*s.advance(QUIET, 0.0, DT, 1.0, 0.22, false)),
            no_float(fresh)
        );
    }

    fn click_fn(per_second: f64) -> impl Fn(f64) -> [f32; 4] {
        move |t| click(per_second, 0.1, t)
    }

    #[test]
    fn a_browser_attack_split_across_frames_is_detected_once() {
        // Two 20 ms bursts at 0.25/0.375 s, sampled from Chromium's analyser at 60 Hz.
        let frames = [
            (0.245333, 0.0, 0.0),
            (0.266106, 0.31710866, 0.07101368),
            (0.277333, 0.3307088, 0.17872429),
            (0.298667, 0.27110243, 0.03629489),
            (0.309333, 0.09386372, 0.00031587927),
            (0.330667, 0.0, 0.0),
            (0.349593, 0.0, 0.0),
            (0.362667, 0.0, 0.0),
            (0.382888, 0.22239819, 0.010625415),
            (0.394667, 0.32917258, 0.10726922),
            (0.416000, 0.3307088, 0.120969586),
            (0.426667, 0.24475978, 0.016377056),
            (0.448000, 0.0, 0.0),
        ];
        let mut signal = Signal::new();
        let mut detections = Vec::new();
        for (time, rms, bass) in frames {
            if at(
                signal.advance([rms, bass, 0.0, 0.0], time, DT, 1.0, 0.22, false),
                "fired",
            ) == 1.0
            {
                detections.push(time);
            }
        }
        assert_eq!(detections.len(), 2);
        for (detected, burst) in detections.iter().zip([0.25, 0.375]) {
            assert!((burst..burst + 0.07).contains(detected));
        }
    }

    #[test]
    fn a_snare_does_not_inherit_the_previous_gap() {
        let mut signal = Signal::new();
        signal.peak = 0.05125;
        signal.baseline = 0.022;
        signal.last_bass = 0.01;
        // A broadband snare from the full-kit benchmark, rather than a bass attack.
        for (time, rms, bass) in [
            (1.033333, 0.0, 0.0),
            (1.050000, 0.137_630_8, 0.000398518),
            (1.066667, 0.27454424, 0.03249326),
            (1.083333, 0.34127384, 0.05121584),
        ] {
            assert_eq!(
                at(
                    signal.advance([rms, bass, 0.0, 0.0], time, DT, 1.0, 0.22, false),
                    "fired"
                ),
                0.0
            );
        }
    }

    #[test]
    fn a_later_rise_cannot_reuse_an_old_gap() {
        let mut signal = Signal::new();
        signal.peak = 0.2;
        signal.baseline = 0.05;
        signal.advance([0.3, 0.02, 0.0, 0.0], 1.0, DT, 1.0, 0.22, false);
        let out = signal.advance([0.4, 0.19, 0.0, 0.0], 1.075, 0.075, 1.0, 0.22, false);
        assert_eq!(at(out, "fired"), 0.0);
    }

    #[test]
    fn a_live_strike_shows_when_it_is_heard_and_a_seek_drops_it() {
        let fired_at = |lag: f64, seek: bool| {
            let mut s = Signal::new();
            run(&mut s, 99.0, 0.5, 1.0, false, |_| QUIET);
            s.lag = lag;
            let mut t = 100.0;
            let mut out = *s.advance(LOUD, t, DT, 1.0, 0.22, false);
            for _ in 0..30 {
                if at(&out, "fired") == 1.0 {
                    return Some(t - 100.0);
                }
                t += f64::from(DT);
                if seek && t > 100.05 {
                    t += 10.0; // a seek forward: the held strike is never shown
                }
                out = *s.advance(QUIET, t, DT, 1.0, 0.22, false);
            }
            None
        };
        assert_eq!(
            fired_at(0.0, false),
            Some(0.0),
            "no latency: on the frame it is caught"
        );
        let late = fired_at(0.15, false).expect("held, then shown");
        assert!((0.15..0.15 + f64::from(DT)).contains(&late), "{late}");
        assert_eq!(fired_at(0.15, true), None);
    }

    #[test]
    fn signal_loop_wrap_resets_itself_and_rearms_the_detector() {
        let mut s = Signal::new();
        run(&mut s, 99.0, 0.5, 1.0, false, |_| QUIET);
        let before = *s.advance(LOUD, 100.0, DT, 1.0, 0.22, false);
        assert_eq!((at(&before, "fired"), at(&before, "jumped")), (1.0, 0.0));
        // Media time jumps back over JUMP_BACK: the signal resets on its own and says so.
        let wrap = *s.advance(QUIET, 1.5, DT, 1.0, 0.22, false);
        assert_eq!(at(&wrap, "jumped"), 1.0);
        // Its strike may not flash, light up or launch an aura pulse: the real-time flash cap
        // outlives the reset.
        assert_eq!((at(&wrap, "fired"), at(&wrap, "flash")), (1.0, 0.0));
        assert!((0..4).all(|i| at(&wrap, &format!("pulseRadius{i}")) == 0.0));
        let no_flash = |mut o: [f32; OUTPUT_LEN]| {
            for (i, name) in OUTPUT.iter().enumerate() {
                if ["flash", "strikeLight", "strike"].contains(name) || name.starts_with("pulse") {
                    o[i] = 0.0;
                }
            }
            no_float(o)
        };
        assert_eq!(
            no_flash(wrap),
            {
                let mut fresh = *Signal::new().advance(QUIET, 1.5, DT, 1.0, 0.22, false);
                fresh[OUTPUT.iter().position(|n| *n == "jumped").unwrap()] = 1.0;
                no_flash(fresh)
            },
            "apart from the flash, the wrap frame equals a fresh signal's first frame"
        );
        // Half a second of quiet after the wrap, so only the re-armed detector is under test.
        let quiet = run(&mut s, 1.5 + 1.0 / 60.0, 0.48, 1.0, false, |_| QUIET);
        assert_eq!(at(&quiet, "jumped"), 0.0);
        let after = *s.advance(LOUD, 2.0, DT, 1.0, 0.22, false);
        assert_eq!((at(&after, "fired"), at(&after, "jumped")), (1.0, 0.0));
    }

    #[test]
    fn signal_small_backward_step_is_jitter_not_a_jump() {
        let mut s = Signal::new();
        let warm = at(&run(&mut s, 10.0, 2.0, 1.0, false, |_| LOUD), "tension");
        let o = *s.advance(LOUD, 11.5, DT, 1.0, 0.22, false);
        assert_eq!(at(&o, "jumped"), 0.0);
        assert!(at(&o, "tension") >= warm, "history kept: {o:?}");
    }

    #[test]
    fn signal_forward_seek_resets() {
        let mut s = Signal::new();
        run(&mut s, 0.0, 3.0, 1.0, false, |_| LOUD);
        // 2 s of media time in one 1/60 s frame: a seek, not playback.
        let o = *s.advance(LOUD, 3.0 + 2.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&o, "jumped"), 1.0);
        assert!(at(&o, "tension") < 0.05, "{o:?}");
    }

    #[test]
    fn signal_normal_playback_never_jumps() {
        let mut s = Signal::new();
        for i in 0..3600 {
            let time = i as f64 / 60.0;
            let o = s.advance(click(2.0, 0.1, time), time, DT, 1.0, 0.22, false);
            assert_eq!(at(o, "jumped"), 0.0, "frame {i}");
        }
    }

    #[test]
    fn signal_raw_long_frame_interval_advances_like_a_capped_frame() {
        let (mut a, mut b) = (Signal::new(), Signal::new());
        run(&mut a, 0.0, 5.0, 1.0, false, |_| LOUD);
        run(&mut b, 0.0, 5.0, 1.0, false, |_| LOUD);
        // A 30 s stall while the audio kept playing: media time moved 30 s too, so no jump.
        let stalled = *a.advance(LOUD, 35.0, 30.0, 1.0, 0.22, false);
        let capped = *b.advance(LOUD, 5.05, 0.1, 1.0, 0.22, false);
        assert_eq!(at(&stalled, "jumped"), 0.0);
        assert_eq!(
            at(&stalled, "tension"),
            at(&capped, "tension"),
            "capped at 0.1 s"
        );
        assert_eq!(at(&stalled, "cloth"), at(&capped, "cloth"));
    }

    #[test]
    fn signal_never_flashes_more_than_three_times_a_second() {
        let mut s = Signal::new();
        let (mut flashes, mut onsets) = (Vec::new(), 0.0);
        for i in 0..300 {
            let time = i as f64 / 60.0;
            let o = *s.advance(click(8.0, 0.04, time), time, DT, 1.0, 0.22, false);
            if at(&o, "flash") == 1.0 {
                flashes.push(time);
            }
            onsets = at(&o, "onsets");
        }
        assert!(onsets >= 30.0, "{onsets}");
        assert!(!flashes.is_empty());
        for start in &flashes {
            assert!(
                flashes
                    .iter()
                    .filter(|t| **t >= *start && **t < start + 1.0)
                    .count()
                    <= 3
            );
        }
    }

    #[test]
    fn signal_gap_equals_small_frames_and_long_gaps_are_capped() {
        let (mut a, mut b) = (Signal::new(), Signal::new());
        run(&mut a, 0.0, 5.0, 1.0, false, |_| LOUD);
        run(&mut b, 0.0, 5.0, 1.0, false, |_| LOUD);
        let gap = at(a.advance(LOUD, 5.1, 0.1, 1.0, 0.22, false), "tension");
        let mut steps = 0.0;
        for i in 1..=10 {
            steps = at(
                b.advance(LOUD, 5.0 + i as f64 * 0.01, 0.01, 1.0, 0.22, false),
                "tension",
            );
        }
        assert!((gap - steps).abs() < 1e-3, "{gap} vs {steps}");
    }

    #[test]
    fn signal_reduced_motion_swells_without_flashing() {
        let (mut normal, mut reduced) = (Signal::new(), Signal::new());
        let (mut peak_n, mut peak_r, mut flashes) = (0.0f32, 0.0f32, 0.0);
        for i in 0..240 {
            let time = i as f64 / 60.0;
            let n = *normal.advance(click(1.0, 0.1, time), time, DT, 1.0, 0.22, false);
            let r = *reduced.advance(click(1.0, 0.1, time), time, DT, 1.0, 0.22, true);
            flashes += at(&r, "flash");
            if i < 6 {
                peak_n = peak_n.max(at(&n, "strike"));
                peak_r = peak_r.max(at(&r, "strike"));
            }
        }
        assert_eq!(flashes, 0.0);
        assert!(peak_n > 0.8, "a full-strength click: {peak_n}");
        assert!(peak_r < 0.3, "{peak_r}");
        assert_eq!(
            at(
                reduced.advance([0.0; 4], 4.0, DT, 1.0, 0.22, true),
                "onsets"
            ),
            4.0
        );
    }

    #[test]
    fn signal_storm_scales_the_build_and_hostile_input_stays_bounded() {
        let calm = at(
            &run(&mut Signal::new(), 0.0, 10.0, 0.25, false, |_| LOUD),
            "tension",
        );
        let wild = at(
            &run(&mut Signal::new(), 0.0, 10.0, 1.5, false, |_| LOUD),
            "tension",
        );
        assert!(wild > calm * 2.0);
        let mut s = Box::new(Signal::new());
        s.waveform = [f32::NAN; WAVEFORM_LEN];
        s.spectrum[3] = f32::INFINITY;
        for a in HOSTILE {
            for b in HOSTILE {
                let o = *s.step(a, b, a as f64, b, a, b, a, b);
                assert!(o.iter().all(|v| v.is_finite()), "{a} {b}: {o:?}");
            }
        }
    }

    /// 90th-percentile band levels of real mixes at 70% gain (WALT; Thais is quieter), measured
    /// through the offline analyser: rms, bass, mid, high.
    const TYPICAL_MUSIC: [f32; 4] = [0.2, 0.056, 0.077, 0.029];

    #[test]
    fn typical_music_moves_the_scene() {
        let mut s = Signal::new();
        let o = run(&mut s, 0.0, 3.0, 1.0, false, |_| TYPICAL_MUSIC);
        assert!(at(&o, "cloth") > 0.3, "cloth {o:?}");
        assert!(at(&o, "glow") > 1.0, "glow {o:?}");
        assert!(at(&o, "fireflies") > 0.35, "fireflies {o:?}");
        let o = run(&mut s, 3.0, 17.0, 1.0, false, |_| TYPICAL_MUSIC);
        assert!(
            at(&o, "tension") > 0.35,
            "a sustained passage builds the storm: {o:?}"
        );
        assert_eq!(
            at(&o, "bass"),
            TYPICAL_MUSIC[1],
            "features stay raw for the meters and the detector"
        );
    }

    #[test]
    fn signal_carries_the_scene_mappings() {
        let mut s = Signal::new();
        for reduced in [false, true] {
            let o = *s.advance(LOUD, 1.5, DT, 1.0, 0.22, reduced);
            let r = if reduced { 1.0 } else { 0.0 };
            assert_eq!(
                at(&o, "strikeLight"),
                strike_light(at(&o, "glow"), at(&o, "strike"), r)
            );
            assert_eq!(at(&o, "moonbeam"), moonbeam(at(&o, "glow")));
            assert_eq!(at(&o, "emissive"), emissive(at(&o, "glow")));
            assert_eq!(at(&o, "fogCards"), fog_cards(at(&o, "fogDensity")));
        }
    }

    #[test]
    fn cloth_billows_slowly_and_ignores_single_strikes() {
        let mut s = Signal::new();
        let rest = at(&run(&mut s, 0.0, 2.0, 1.0, false, |_| QUIET), "cloth");
        s.gesture_clock = s.clock; // an ordinary strike, not the live fallback's gesture
        let hit = *s.advance(LOUD, 2.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&hit, "fired"), 1.0);
        let after = run(&mut s, 2.0 + 1.0 / 60.0, 0.3, 1.0, false, |_| QUIET);
        assert!(
            at(&after, "cloth") - rest < 0.05,
            "a strike snapped the cloth: {rest} -> {after:?}"
        );
        let mut t = Signal::new();
        let early = at(&run(&mut t, 0.0, 0.3, 1.0, false, |_| LOUD), "cloth");
        let late = at(&run(&mut t, 0.3, 3.0, 1.0, false, |_| LOUD), "cloth");
        assert!(
            early < 0.5 * late,
            "attack slower than 0.6 s: {early} vs {late}"
        );
        assert!(late > 0.5, "{late}");
    }

    /// Strikes twice a second with a loud mid, at storm 1.5: tension builds past 0.85.
    fn storm(time: f64) -> [f32; 4] {
        let [rms, bass, _, high] = click(2.0, 0.1, time);
        [rms, bass, 0.6, high]
    }

    #[test]
    fn lightning_strikes_only_at_the_storm_peak_and_within_the_flash_cap() {
        let mut s = Signal::new();
        let (mut bolts, mut flashes, mut last) = (Vec::new(), Vec::new(), [0.0; OUTPUT_LEN]);
        for i in 0..60 * 60 {
            let time = i as f64 / 60.0;
            let o = *s.advance(storm(time), time, DT, 1.5, 0.22, false);
            let lightning = at(&o, "lightning");
            // The bolt frame itself is at 0 (the rise starts there): it is the frame before.
            if lightning > at(&last, "lightning") && at(&last, "lightning") < 0.05 {
                assert!(
                    at(&last, "tension") >= LIGHTNING_TENSION,
                    "{time}: {last:?}"
                );
                // A bolt rides on a bright release: a flash or a breath leaving (here the live
                // fallback's gesture).
                let breath = at(&last, "breathStrength") > 0.0 && at(&last, "breathAge") == 0.0;
                assert!(
                    at(&last, "flash") == 1.0 || breath,
                    "a bolt is one of the releases"
                );
                bolts.push(time);
            }
            if at(&o, "flash") == 1.0
                || at(&o, "breathStrength") > 0.0 && at(&o, "breathAge") == 0.0
            {
                flashes.push(time);
            }
            assert!(within(lightning, 0.0, 1.0));
            last = o;
        }
        assert!(bolts.len() >= 5, "{bolts:?}");
        assert!(
            bolts
                .windows(2)
                .all(|w| w[1] - w[0] >= f64::from(LIGHTNING_GAP) - 1e-9),
            "{bolts:?}"
        );
        for start in &flashes {
            let window = flashes
                .iter()
                .filter(|t| **t >= *start && **t < start + 1.0);
            assert!(window.count() <= 3);
        }
        let mut calm = Signal::new();
        let quiet = run(&mut calm, 0.0, 20.0, 0.25, false, storm);
        assert!(at(&quiet, "tension") < LIGHTNING_TENSION);
        let mut never = 0.0f32;
        for i in 0..600 {
            let time = 20.0 + i as f64 / 60.0;
            never = never.max(at(
                calm.advance(storm(time), time, DT, 0.25, 0.22, false),
                "lightning",
            ));
        }
        assert_eq!(never, 0.0, "no lightning below the storm peak");
    }

    #[test]
    fn lightning_gap_is_measured_in_media_time_like_the_flash_cap() {
        // The render clock runs 4 % faster than the audio clock: frame time overstates media time.
        let mut s = Signal::new();
        let (mut last, mut bolts) = (0.0f32, Vec::new());
        for i in 0..60 * 60 {
            let time = i as f64 / 60.0;
            // Kicks 0.245 s apart: flashes every 0.49 s, so a 0.98 s media gap is on offer.
            let [rms, bass, _, high] = click(1.0 / 0.245, 0.05, time);
            let o = *s.advance([rms, bass, 0.6, high], time, 1.04 / 60.0, 1.5, 0.22, false);
            let lightning = at(&o, "lightning");
            if lightning > last && last < 0.05 {
                bolts.push(time);
            }
            last = lightning;
        }
        assert!(bolts.len() >= 5, "{bolts:?}");
        assert!(
            bolts
                .windows(2)
                .all(|w| w[1] - w[0] >= f64::from(LIGHTNING_GAP) - 1e-9),
            "{bolts:?}"
        );
    }

    /// Lightning envelope after a bolt at `bolt` seconds: (seconds to the peak, value 0.6 s on).
    fn bolt_shape(reduced: bool) -> (f64, f32) {
        let mut s = Signal::new();
        let mut bolt = None;
        let (mut peak, mut peak_at, mut later) = (0.0f32, 0.0, 1.0f32);
        for i in 0..60 * 60 {
            let time = i as f64 / 60.0;
            let o = *s.advance(storm(time), time, DT, 1.5, 0.22, reduced);
            let lightning = at(&o, "lightning");
            if bolt.is_none() && lightning > 0.0 {
                bolt = Some(time - DT as f64);
            }
            if let Some(b) = bolt {
                if time - b < 2.5 && lightning > peak {
                    (peak, peak_at) = (lightning, time - b);
                }
                if (time - b - 0.8 - peak_at).abs() < 0.5 / 60.0 {
                    later = lightning;
                }
            }
        }
        // 60 Hz frames straddle the 40 ms peak: the brightest frame shows at least 0.9.
        assert!(bolt.is_some() && peak > 0.9, "{bolt:?} {peak} at {peak_at}");
        (peak_at, later)
    }

    #[test]
    fn lightning_is_one_quick_flash_or_a_slow_swell_with_reduced_motion() {
        let (rise, after) = bolt_shape(false);
        assert!(rise <= 0.06, "rise {rise}");
        assert!(after < 0.1, "still {after} 0.8 s after the peak");
        let (rise, _) = bolt_shape(true);
        assert!(rise >= 1.0, "reduced rise {rise}");
    }

    #[test]
    fn titania_floats_on_the_beat() {
        let mut s = Signal::new();
        let (mut lo, mut hi) = (0.0f32, 0.0f32);
        for i in 0..30 * 60 {
            let time = i as f64 / 60.0;
            let o = *s.advance(click(2.0, 0.1, time), time, DT, 1.0, 0.22, false);
            if time > 15.0 {
                (lo, hi) = (lo.min(at(&o, "hover")), hi.max(at(&o, "hover")));
                assert!((at(&o, "beatPeriod") - 0.5).abs() < 0.015, "{o:?}");
                assert!(at(&o, "tempoConfidence") > 0.5);
            }
        }
        assert!(hi > AMP_MIN && hi <= AMP_MAX && lo < -AMP_MIN, "{lo} {hi}");
    }

    #[test]
    fn the_ground_mist_drifts_with_media_time() {
        let mut s = Signal::new();
        let a = *s.advance(QUIET, 10.0, DT, 1.0, 0.22, false);
        let b = *s.advance(QUIET, 10.0 + 1.0 / 60.0, DT, 1.0, 0.22, false);
        assert!(at(&b, "mistDrift") > at(&a, "mistDrift"));
        assert!(within(at(&a, "mistOpacity"), MIST_MIN, MIST_MAX));
        let mut r = Signal::new();
        let held = at(
            &r.advance(QUIET, 10.0, DT, 1.0, 0.22, true).clone(),
            "mistDrift",
        );
        let later = at(
            &r.advance(QUIET, 11.0, DT, 1.0, 0.22, true).clone(),
            "mistDrift",
        );
        assert_eq!(held, later, "reduced motion holds the mist");
        // A storm rolls it about three times faster than calm, and a seek never jumps it.
        let speed = |input: [f32; 4]| {
            let mut s = Signal::new();
            run(&mut s, 0.0, 10.0, 1.0, false, |_| input);
            let a = at(
                &s.advance(input, 10.0, DT, 1.0, 0.22, false).clone(),
                "mistDrift",
            );
            let b = at(
                &run(&mut s, 10.0 + 1.0 / 60.0, 1.0, 1.0, false, |_| input),
                "mistDrift",
            );
            (b - a, s)
        };
        let (calm, _) = speed([0.0; 4]);
        let (storm, mut s) = speed(LOUD);
        assert!(storm > 2.5 * calm, "calm {calm} storm {storm}");
        let before = at(
            &s.advance(LOUD, 11.0, DT, 1.0, 0.22, false).clone(),
            "mistDrift",
        );
        let after = at(
            &s.advance(LOUD, 2.0, DT, 1.0, 0.22, false).clone(),
            "mistDrift",
        );
        assert!((after - before).abs() < 0.05, "{before} -> {after}");
    }

    #[test]
    fn signal_step_reads_its_buffers() {
        let mut s = Box::new(Signal::new());
        s.waveform = [0.2; WAVEFORM_LEN];
        s.spectrum = spectrum_with(48000.0, 140.0, -12.0).try_into().unwrap();
        let o = *s.step(48000.0, 2048.0, 1.0, DT, 1.0, 0.22, 0.0, 0.0);
        assert_eq!(at(&o, "rms"), 0.4);
        assert!(at(&o, "bass") > 0.4 && at(&o, "fired") == 1.0, "{o:?}");
    }

    #[test]
    fn a_song_scales_the_bands_survives_resets_and_follows_the_gain() {
        use crate::tempo::Grid;
        let song = Song {
            floor: [0.02, 0.0, 0.0],
            gain: [20.0, 8.0, 14.0],
            scan_gain: 0.7,
            lightning: 0.3,
            grid: Some(Grid {
                period: 0.5,
                offset: 0.0,
                fit: 0.9,
                downbeat_confidence: 0.5,
            }),
        };
        let mut s = Signal::new();
        s.use_song(song, 0.7);
        assert_eq!(s.level(0, 0.02), 0.0);
        assert!((s.level(0, 0.045) - 0.5).abs() < 1e-6);
        // An analyser hearing the music at another gain: the ratio brings it to the scan's.
        s.use_song(song, 0.35);
        assert_eq!(s.ratio, 2.0);
        s.use_song(song, 1.0);
        assert!((s.ratio - 0.7).abs() < 1e-6);
        // A seek resets the history, not the song: the grid drives the clock at once.
        let o = *s.advance([0.1, 0.0, 0.0, 0.0], 30.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&o, "jumped"), 0.0);
        let o = *s.advance([0.1, 0.0, 0.0, 0.0], 90.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&o, "jumped"), 1.0);
        assert_eq!(at(&o, "tempoConfidence"), 0.9);
        assert_eq!(at(&o, "beatPeriod"), 0.5);
        assert_eq!(s.song, song);
        // Zeros in the song input restore the defaults.
        unsafe { signal_song(&mut s, 0.7) };
        assert_eq!((s.song, s.ratio), (Song::DEFAULT, 1.0));
        // Without a scan the app's full-scale analyser is brought to the tuned gain.
        unsafe { signal_song(&mut s, 1.0) };
        assert_eq!(s.ratio, TUNED_GAIN);
    }

    #[test]
    fn a_short_loop_cannot_reopen_the_flash_cap() {
        // A 0.2 s loop with a strike at its start, played for 5 s of real time at 60 fps:
        // media time wraps 25 times, and the page resets the signal at each wrap (the audio
        // element fires `seeking`).
        let mut s = Signal::new();
        let mut flashes = Vec::new();
        for i in 0..300 {
            let clock = f64::from(i) / 60.0;
            let media = clock % 0.2;
            if i > 0 && media < (clock - 1.0 / 60.0) % 0.2 {
                s.reset();
            }
            let strike = media < 1.0 / 60.0;
            let input = if strike {
                [0.5, 0.9, 0.2, 0.1]
            } else {
                [0.5, 0.02, 0.2, 0.1]
            };
            let o = *s.advance(input, media, DT, 1.0, 0.22, false);
            if at(&o, "flash") == 1.0 {
                flashes.push(clock);
            }
        }
        assert!(flashes.len() >= 5, "{flashes:?}");
        for w in flashes.windows(2) {
            assert!(w[1] - w[0] >= 1.0 / 3.0 - 1e-9, "{flashes:?}");
        }
        // A seek (JS reset) does not reopen it either.
        let mut s = Signal::new();
        let o = *s.advance([0.5, 0.9, 0.2, 0.1], 10.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&o, "flash"), 1.0);
        s.reset();
        // Strikes every 100 ms for the next 0.25 s of real time: they fire, none flashes.
        let (mut fired, mut flashed) = (0.0, 0.0);
        for i in 0..15 {
            let input = if i % 6 == 0 {
                [0.5, 0.9, 0.2, 0.1]
            } else {
                [0.5, 0.02, 0.2, 0.1]
            };
            let o = *s.advance(input, 3.0 + f64::from(i) / 60.0, DT, 1.0, 0.22, false);
            fired += at(&o, "fired");
            flashed += at(&o, "flash");
        }
        assert!(fired > 0.0);
        assert_eq!(flashed, 0.0);
    }

    #[test]
    fn the_glow_follows_mids_slowly_while_bass_accents_stay_quick() {
        // One frame of loud mids barely warms the glow; sustained mids do within 2 s.
        let mut s = Signal::new();
        run(&mut s, 0.0, 5.0, 1.0, false, |_| [0.1, 0.0, 0.0, 0.0]);
        let rest = at(
            s.advance([0.1, 0.0, 0.0, 0.0], 5.0, DT, 1.0, 0.22, false),
            "glow",
        );
        let spike = at(
            s.advance([0.1, 0.0, 0.2, 0.0], 5.0 + 1.0 / 60.0, DT, 1.0, 0.22, false),
            "glow",
        );
        let full = glow(1.0);
        assert!(spike - rest < 0.25 * (full - rest), "{rest} -> {spike}");
        let held = run(&mut s, 5.1, 2.0, 1.0, false, |_| [0.1, 0.0, 0.2, 0.0]);
        let target = glow(1.0 - GLOW_STORM + GLOW_STORM * at(&held, "tension"));
        assert!(
            at(&held, "glow") > rest + 0.85 * (target - rest),
            "{} vs {target}",
            at(&held, "glow")
        );
        // A bass strike still lights up on its own frame, scaled by its strength and bounded:
        // a weak hit gives a small accent, a strong one at most ACCENT_LIGHT.
        let hit = |bass: f32| {
            let mut s = Signal::new();
            run(&mut s, 0.0, 2.0, 1.0, false, |_| [0.3, 0.002, 0.1, 0.1]);
            let base = at(&s.output, "strikeLight");
            s.gesture_clock = s.clock; // an ordinary strike, not the live fallback's gesture
            let o = *s.advance([0.5, bass, 0.1, 0.1], 2.0, DT, 1.0, 0.22, false);
            assert_eq!((at(&o, "fired"), at(&o, "flash")), (1.0, 1.0), "{bass}");
            let peak = run(&mut s, 2.0 + 1.0 / 60.0, 0.05, 1.0, false, |_| {
                [0.3, 0.002, 0.1, 0.1]
            });
            (
                at(&o, "strikeLight") - base,
                at(&peak, "strikeLight") - base,
            )
        };
        let (weak, strong) = (hit(0.03), hit(0.9));
        assert!(strong.0 > 0.5 * ACCENT_LIGHT, "prompt: {strong:?}");
        assert!(strong.0.max(strong.1) <= ACCENT_LIGHT + 1e-3, "{strong:?}");
        assert!(
            weak.0.max(weak.1) < 0.4 * strong.0,
            "{weak:?} vs {strong:?}"
        );
    }

    #[test]
    fn a_quiet_steady_pad_never_accumulates_a_storm() {
        let pad = |t: f64| [0.05, 0.004, 0.006 + 0.002 * (t * 0.6).sin() as f32, 0.002];
        let mut s = Signal::new();
        let early = run(&mut s, 0.0, 120.0, 1.0, false, pad);
        let late = run(&mut s, 120.0, 240.0, 1.0, false, pad);
        let (a, b) = (at(&early, "tension"), at(&late, "tension"));
        assert!(b < 0.15 && (b - a).abs() < 0.01, "{a} -> {b}");
        assert_eq!(at(&late, "lightning"), 0.0);
    }

    #[test]
    fn beatless_music_makes_no_accents_and_no_lightning() {
        // A swelling pad that fades in (mids and highs move slowly, no bass attacks), as in
        // ambient music. (A pad that starts abruptly from silence is one real onset.)
        let mut s = Signal::new();
        let mut accents = 0.0;
        for i in 0..120 * 60 {
            let t = f64::from(i) / 60.0;
            let fade = (t / 4.0).min(1.0) as f32;
            let swell = fade * (0.5 + 0.5 * (t * 0.2).sin()) as f32;
            let pad = [0.2 * fade, 0.01 * fade, 0.05 * swell, 0.02 * swell];
            let o = *s.advance(pad, t, DT, 1.0, 0.22, false);
            accents += at(&o, "flash") + at(&o, "lightning");
        }
        assert_eq!(accents, 0.0);
    }

    #[test]
    fn a_build_releases_back_to_calm() {
        let mut s = Signal::new();
        let peak = at(&run(&mut s, 0.0, 60.0, 1.0, false, |_| LOUD), "tension");
        let calm = at(
            &run(&mut s, 60.0, 30.0, 1.0, false, |_| [0.02, 0.0, 0.0, 0.0]),
            "tension",
        );
        assert!(peak > 0.5 && calm < 0.1 * peak, "{peak} -> {calm}");
    }

    #[test]
    fn repeated_seeks_cannot_reopen_the_flash_cap() {
        // A seek every 0.15 s of real time (media time leaps 5 s), a strike on every frame.
        let mut s = Signal::new();
        let mut flashes = Vec::new();
        let mut media = 0.0;
        for i in 0..600 {
            let clock = f64::from(i) / 60.0;
            if i % 9 == 0 {
                media += 5.0;
                s.reset();
            } else {
                media += 1.0 / 60.0;
            }
            let bass = if i % 3 == 0 { 0.9 } else { 0.02 };
            if at(
                s.advance([0.5, bass, 0.2, 0.1], media, DT, 1.0, 0.22, false),
                "flash",
            ) == 1.0
            {
                flashes.push(clock);
            }
        }
        assert!(!flashes.is_empty());
        for (k, &start) in flashes.iter().enumerate() {
            let within = flashes[k..]
                .iter()
                .take_while(|&&t| t < start + 1.0)
                .count();
            assert!(within <= 3, "{flashes:?}");
        }
    }

    /// A signal playing a timeline (60 Hz curves `curves`, attacks `(time, strength)`).
    fn with_timeline(seconds: f64, curves: [f32; 3], attacks: &[(f64, f32)]) -> Signal {
        let data = crate::cues::tests::timeline(seconds, curves, attacks);
        let mut s = Signal::new();
        s.cues_input(data.len()).unwrap().copy_from_slice(&data);
        assert!(s.use_cues());
        s
    }

    /// Run from `from` to `to` at `hz` with live `input`; the outputs and their times.
    fn play(
        s: &mut Signal,
        from: f64,
        to: f64,
        hz: f64,
        input: [f32; 4],
    ) -> Vec<(f64, [f32; OUTPUT_LEN])> {
        let frames = ((to - from) * hz).round() as usize;
        (0..frames)
            .map(|i| {
                let t = from + i as f64 / hz;
                (t, *s.advance(input, t, (1.0 / hz) as f32, 1.0, 0.22, false))
            })
            .collect()
    }

    #[test]
    fn the_accent_is_the_same_in_seconds_at_30_60_and_144_hz_and_scales_with_strength() {
        let pulse = |hz: f64, strength: f32| {
            let mut s = with_timeline(4.0, [0.3, 0.3, 0.3], &[(2.0, strength)]);
            let out = play(&mut s, 1.0, 3.0, hz, [0.0; 4]);
            let area: f32 = out.iter().map(|(_, o)| at(o, "strike") / hz as f32).sum();
            let peak = out.iter().fold(0.0f32, |m, (_, o)| m.max(at(o, "strike")));
            let fired: Vec<f64> = out
                .iter()
                .filter(|(_, o)| at(o, "fired") == 1.0)
                .map(|(t, _)| *t)
                .collect();
            assert_eq!(fired.len(), 1, "{hz} Hz: one accent");
            assert!(
                fired[0] >= 2.0 && fired[0] < 2.0 + 1.0 / hz + 1e-9,
                "{fired:?}"
            );
            (area, peak)
        };
        let (area, peak) = pulse(60.0, 0.9);
        for hz in [30.0, 144.0] {
            let (a, p) = pulse(hz, 0.9);
            assert!((a / area - 1.0).abs() < 0.12, "{hz} Hz area {a} vs {area}");
            assert!((p / peak - 1.0).abs() < 0.2, "{hz} Hz peak {p} vs {peak}");
        }
        // About ACCENT_DECAY seconds of full light: a pulse, not a single frame.
        assert!((0.12..0.25).contains(&(area / 0.9)), "{area}");
        let (weak, _) = pulse(60.0, 0.3);
        assert!((weak / area - 0.3 / 0.9).abs() < 0.02, "{weak} vs {area}");
    }

    #[test]
    fn a_stall_drops_stale_attacks_instead_of_a_burst() {
        let attacks = [(2.0, 0.9), (2.1, 0.9), (2.2, 0.9), (2.3, 0.9)];
        let mut s = with_timeline(4.0, [0.3; 3], &attacks);
        play(&mut s, 1.0, 1.9, 60.0, [0.0; 4]);
        // 0.7 s in one frame (a stall, not a seek): every attack is over LATE old.
        let o = *s.advance([0.0; 4], 2.6, 0.7, 1.0, 0.22, false);
        assert_eq!((at(&o, "jumped"), at(&o, "fired")), (0.0, 0.0));
        // Two attacks inside one long frame make one accent.
        let mut s = with_timeline(4.0, [0.3; 3], &[(2.0, 0.4), (2.05, 0.8)]);
        play(&mut s, 1.0, 1.95, 60.0, [0.0; 4]);
        let o = *s.advance([0.0; 4], 2.08, 0.13, 1.0, 0.22, false);
        assert_eq!((at(&o, "fired"), at(&o, "onsets")), (1.0, 1.0));
    }

    #[test]
    fn pause_seek_and_loop_never_replay_attacks() {
        let attacks = [(0.5, 0.9), (2.0, 0.9), (2.4, 0.9)];
        let mut s = with_timeline(4.0, [0.3; 3], &attacks);
        let fired = |out: &[(f64, [f32; OUTPUT_LEN])]| {
            out.iter()
                .filter(|(_, o)| at(o, "fired") == 1.0)
                .map(|(t, _)| *t)
                .collect::<Vec<_>>()
        };
        assert_eq!(fired(&play(&mut s, 0.0, 1.0, 60.0, [0.0; 4])).len(), 1);
        // Paused: the same media time again and again, nothing accumulates or fires.
        for _ in 0..100 {
            assert_eq!(
                at(s.advance([0.0; 4], 1.0, DT, 1.0, 0.22, false), "fired"),
                0.0
            );
        }
        // A seek forward onto 2.5 skips 2.0 and 2.4 (behind the new position by more than
        // LATE: 2.4 is exactly LATE behind, so the seek lands on 2.55).
        s.reset();
        assert!(fired(&play(&mut s, 2.55, 3.5, 60.0, [0.0; 4])).is_empty());
        // A loop wrap back to 0.2: 0.5 and 2.0 fire again in order, once each.
        let wrapped = play(&mut s, 0.2, 2.2, 60.0, [0.0; 4]);
        assert_eq!(at(&wrapped[0].1, "jumped"), 1.0);
        let times = fired(&wrapped);
        assert_eq!(times.len(), 2, "{times:?}");
        assert!((times[0] - 0.5).abs() < 0.02 && (times[1] - 2.0).abs() < 0.02);
        // A song that starts on a hit shows it one frame in: the first step only positions.
        let mut s = with_timeline(4.0, [0.3; 3], &[(0.0, 0.9)]);
        let first = at(
            s.advance([0.0; 4], 1.0 / 60.0, DT, 1.0, 0.22, false),
            "fired",
        );
        let second = at(
            s.advance([0.0; 4], 2.0 / 60.0, DT, 1.0, 0.22, false),
            "fired",
        );
        assert_eq!((first, second), (0.0, 1.0));
    }

    #[test]
    fn a_paused_seek_just_after_an_attack_or_gesture_launches_nothing_until_it_plays() {
        // 5 s is an ordinary attack, 10 s the gesture (9.8 s sits in its cooldown).
        let mut s = with_shaped(20.0, |_| 0.6, &[(5.0, 0.3), (9.8, 0.5), (10.0, 0.95)]);
        play(&mut s, 0.0, 1.0, 60.0, [0.0; 4]);
        let launched = |o: &[f32; OUTPUT_LEN]| at(o, "fired") == 1.0 || breath_leaves(o);
        for target in [5.05, 10.05] {
            s.reset();
            // The paused scene steps once at the new position and holds it.
            let paused = *s.advance([0.0; 4], target, DT, 1.0, 0.22, false);
            assert!(!launched(&paused), "nothing launches paused at {target}");
            assert_eq!(at(&paused, "flash"), 0.0);
            // Playing on, it launches on the next step (still within LATE).
            let next = *s.advance([0.0; 4], target + f64::from(DT), DT, 1.0, 0.22, false);
            assert!(launched(&next), "it launches on resume at {target}");
        }
    }

    #[test]
    fn a_held_live_strike_older_than_late_after_a_stall_is_dropped() {
        let mut s = Signal::new();
        run(&mut s, 99.0, 0.5, 1.0, false, |_| QUIET);
        s.lag = 0.5;
        assert_eq!(
            at(s.advance(LOUD, 100.0, DT, 1.0, 0.22, false), "fired"),
            0.0
        );
        s.advance(QUIET, 100.05, DT, 1.0, 0.22, false);
        // A stall: no frame until 100.9, 0.4 s after the strike became audible (100.5).
        let late = *s.advance(QUIET, 100.9, 0.1, 1.0, 0.22, false);
        assert_eq!(at(&late, "fired"), 0.0, "a stale strike never flashes late");
        assert_eq!(s.held_len, 0);
    }

    #[test]
    fn the_timeline_ignores_the_live_level_and_a_new_one_replaces_it() {
        let attacks = [(1.0, 0.9), (1.5, 0.5), (3.0, 0.9)];
        let curves = [0.8, 0.6, 0.4];
        let (mut quiet, mut loud) = (
            with_timeline(5.0, curves, &attacks),
            with_timeline(5.0, curves, &attacks),
        );
        let a = play(&mut quiet, 0.0, 4.0, 60.0, [0.0; 4]);
        let b = play(&mut loud, 0.0, 4.0, 60.0, LOUD);
        for name in [
            "tension",
            "intensity",
            "atmosphere",
            "glow",
            "fireflies",
            "fogDensity",
            "strike",
            "strikeLight",
            "flash",
            "fired",
            "lightning",
            "moonbeam",
            "emissive",
        ] {
            for ((t, x), (_, y)) in a.iter().zip(&b) {
                assert_eq!(at(x, name), at(y, name), "{name} at {t}");
            }
        }
        assert!(at(&a[200].1, "tension") > 0.7, "the curve drives the storm");
        // A new song's timeline replaces the old one; an invalid one means live analysis.
        let quiet_curve = crate::cues::tests::timeline(5.0, [0.05; 3], &[]);
        quiet
            .cues_input(quiet_curve.len())
            .unwrap()
            .copy_from_slice(&quiet_curve);
        assert!(quiet.use_cues());
        let o = play(&mut quiet, 4.0, 7.0, 60.0, [0.0; 4]);
        assert!(at(&o.last().unwrap().1, "tension") < 0.1);
        quiet.cues_input(10).unwrap().fill(f32::NAN);
        assert!(!quiet.use_cues());
        let live = play(&mut quiet, 7.0, 9.0, 60.0, LOUD);
        assert!(
            at(&live.last().unwrap().1, "tension") > 0.7,
            "live level drives it"
        );
    }

    /// Frames where a new aura pulse appears (a slot's radius drops back to its start).
    fn launches(out: &[(f64, [f32; OUTPUT_LEN])]) -> Vec<(f64, f32)> {
        let mut found = Vec::new();
        for w in out.windows(2) {
            for i in 0..4 {
                let r = |o: &[f32; OUTPUT_LEN]| at(o, &format!("pulseRadius{i}"));
                if r(&w[1].1) > 0.0 && (r(&w[0].1) == 0.0 || r(&w[1].1) < r(&w[0].1)) {
                    let peak = out
                        .iter()
                        .filter(|(t, _)| *t >= w[1].0 && *t < w[1].0 + 1.0)
                        .fold(0.0f32, |m, (_, o)| {
                            m.max(at(o, &format!("pulseOpacity{i}")))
                        });
                    found.push((w[1].0, peak));
                }
            }
        }
        found
    }

    #[test]
    fn scanned_attacks_launch_one_strength_scaled_aura_pulse_each_within_the_flash_cap() {
        // Two hits 1 s apart (weak, strong), then four 0.1 s apart: the flash cap holds some
        // of those back, and each permitted accent launches exactly one pulse.
        let attacks = [
            (1.0, 0.3),
            (2.0, 1.0),
            (3.0, 0.8),
            (3.1, 0.8),
            (3.2, 0.8),
            (3.3, 0.8),
        ];
        let mut s = with_timeline(5.0, [0.3; 3], &attacks);
        let out = play(&mut s, 0.5, 4.5, 60.0, [0.0; 4]);
        let pulses = launches(&out);
        let flashes: Vec<f64> = out
            .iter()
            .filter(|(_, o)| at(o, "flash") == 1.0)
            .map(|(t, _)| *t)
            .collect();
        assert_eq!(pulses.len(), flashes.len(), "{pulses:?} vs {flashes:?}");
        for ((t, _), f) in pulses.iter().zip(&flashes) {
            assert!((t - f).abs() < 1e-9, "a pulse starts on its flash frame");
        }
        assert!(
            pulses[1].1 > 2.5 * pulses[0].1,
            "strength-scaled: {pulses:?}"
        );
        assert!(pulses.len() < attacks.len(), "the cap held some back");
    }

    #[test]
    fn stale_attacks_seeks_and_reduced_motion_launch_no_pulse() {
        let attacks = [(2.0, 0.9), (2.1, 0.9), (2.2, 0.9)];
        let mut s = with_timeline(6.0, [0.3; 3], &attacks);
        play(&mut s, 1.0, 1.9, 60.0, [0.0; 4]);
        let o = *s.advance([0.0; 4], 2.6, 0.7, 1.0, 0.22, false); // a stall
        assert!((0..4).all(|i| at(&o, &format!("pulseOpacity{i}")) == 0.0));
        // A pulse in flight, then a seek: it goes out, the wind does not snap.
        let mut s = with_timeline(6.0, [0.3; 3], &[(1.0, 1.0)]);
        let before = play(&mut s, 0.5, 1.3, 60.0, [0.5, 0.5, 0.3, 0.2]);
        let wind = at(&before.last().unwrap().1, "windStrength");
        assert!(launches(&before).len() == 1);
        let o = *s.advance([0.5, 0.5, 0.3, 0.2], 4.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&o, "jumped"), 1.0);
        assert!((0..4).all(|i| at(&o, &format!("pulseRadius{i}")) == 0.0));
        assert!((at(&o, "windStrength") - wind).abs() < 0.02);
        // Reduced motion: the accent swells, no pulse travels.
        let mut s = with_timeline(4.0, [0.3; 3], &[(1.0, 1.0)]);
        let out: Vec<_> = (0..120)
            .map(|i| {
                let t = 0.5 + i as f64 / 60.0;
                (t, *s.advance([0.0; 4], t, DT, 1.0, 0.22, true))
            })
            .collect();
        assert!(launches(&out).is_empty());
        assert!(
            out.iter().any(|(_, o)| at(o, "auraOpacity") > 0.05),
            "the swell lights it"
        );
    }

    #[test]
    fn buffering_holds_the_pulses_gusts_and_mist_with_the_song() {
        // Frames keep coming while the audio buffers; the media position holds.
        let mut s = with_timeline(4.0, [0.3; 3], &[(1.0, 1.0)]);
        let out = play(&mut s, 0.5, 1.2, 60.0, [0.5, 0.5, 0.3, 0.2]);
        let (t, a) = *out.last().unwrap();
        assert!(
            at(&a, "pulseOpacity0") + at(&a, "pulseOpacity3") > 0.0,
            "a pulse in flight"
        );
        let mut b = a;
        for _ in 0..120 {
            b = *s.advance([0.5, 0.5, 0.3, 0.2], t, DT, 1.0, 0.22, false);
        }
        for name in [
            "mistDrift",
            "windPhase",
            "pulseRadius0",
            "pulseRadius3",
            "pulseOpacity0",
            "pulseOpacity3",
        ] {
            assert_eq!(at(&a, name), at(&b, name), "{name} held");
        }
    }

    #[test]
    fn a_timeline_adds_no_allocation_per_frame() {
        // The timeline is allocated once per song; stepping it allocates nothing (the Vec's
        // capacity is fixed and no other heap state exists in Signal).
        let mut s = with_timeline(60.0, [0.5; 3], &[(1.0, 0.5), (30.0, 0.9)]);
        let before = s.cues.bytes();
        for i in 0..10_000 {
            let t = (i % 3000) as f64 / 60.0;
            s.advance([0.1; 4], t, DT, 1.0, 0.22, false);
        }
        assert_eq!(s.cues.bytes(), before);
    }

    #[test]
    fn the_presentation_position_waits_for_the_audio_still_on_its_way() {
        // 40 ms of output latency at 60 Hz: the frame shows the music heard when it appears.
        assert!((presentation(0.04, DT) - f64::from(0.04 - DT)).abs() < 1e-6);
        // Latency under one frame, missing or hostile: no delay; capped at 0.5 s.
        for latency in [0.0, 0.01, f32::NAN, f32::INFINITY, -1.0] {
            assert_eq!(presentation(latency, DT), 0.0, "{latency}");
        }
        assert!((presentation(3.0, DT) - f64::from(LATENCY_MAX - DT)).abs() < 1e-6);
        // The frame it takes to appear is this device's own interval (144 Hz, 30 fps).
        for hz in [144.0f32, 30.0] {
            let expected = f64::from(0.04 - 1.0 / hz);
            assert!(
                (presentation(0.04, 1.0 / hz) - expected).abs() < 1e-6,
                "{hz}"
            );
        }
        // A timeline attack is shown later by the same amount.
        let mut s = with_timeline(4.0, [0.3; 3], &[(2.0, 0.9)]);
        let mut shown = None;
        for i in 0..240 {
            let t = i as f64 / 60.0;
            let o = *s.step(48000.0, 2048.0, t, DT, 1.0, 0.22, 0.0, 0.1);
            if shown.is_none() && at(&o, "fired") == 1.0 {
                shown = Some(t);
            }
        }
        let shown = shown.unwrap();
        assert!(
            shown >= 2.0 + 0.1 - f64::from(DT) - 1e-9 && shown < 2.1 + 1e-9,
            "{shown}"
        );
    }

    #[test]
    fn a_reset_puts_out_a_lit_bolt_but_keeps_the_bolt_gap() {
        let mut s = with_timeline(30.0, [1.0; 3], &[(2.0, 1.0), (2.5, 1.0)]);
        s.song.lightning = 0.3;
        let out = play(&mut s, 0.0, 2.05, 60.0, [0.0; 4]);
        assert!(
            at(&out.last().unwrap().1, "lightning") > 0.5,
            "a bolt is lit"
        );
        s.reset(); // Reset while paused: the app steps once and holds that frame
        let held = *s.advance([0.0; 4], 0.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&held, "lightning"), 0.0);
        // The real-time gap still holds: the attack at 2.5 s (0.5 s later) brings no bolt.
        let after = play(&mut s, 2.4, 2.8, 60.0, [0.0; 4]);
        assert!(after.iter().all(|(_, o)| at(o, "lightning") == 0.0));
    }

    #[test]
    fn the_shown_position_never_runs_backwards_with_uneven_frames() {
        let mut s = Signal::new();
        let (mut time, mut last) = (2.0f64, f64::NEG_INFINITY);
        for i in 0..600 {
            let delta = [0.08f32, 1.0 / 144.0, 0.033, 0.0, 0.1][i % 5];
            time += f64::from(delta);
            s.step(48000.0, 2048.0, time, delta, 1.0, 0.22, 0.0, 0.1);
            assert!(s.last_time >= last, "{} < {last} at frame {i}", s.last_time);
            assert!((time - s.last_time) <= f64::from(LATENCY_MAX) + 1e-9);
            last = s.last_time;
        }
        // Steady 60 Hz settles on the measured delay.
        for _ in 0..240 {
            time += f64::from(DT);
            s.step(48000.0, 2048.0, time, DT, 1.0, 0.22, 0.0, 0.1);
        }
        assert!(((time - s.last_time) - f64::from(0.1 - DT)).abs() < 1e-6);
    }

    #[test]
    fn a_stall_right_after_an_attack_does_not_hold_the_pulse_lit() {
        let strike_at = |stall: bool| {
            let mut s = with_timeline(10.0, [0.3; 3], &[(2.0, 1.0)]);
            play(&mut s, 1.0, 2.02, 60.0, [0.0; 4]);
            if stall {
                // One frame after a second without frames (delta 1 s, capped at 0.1 inside).
                at(s.advance([0.0; 4], 3.02, 1.0, 1.0, 0.22, false), "strike")
            } else {
                at(
                    &play(&mut s, 2.02, 3.04, 60.0, [0.0; 4]).last().unwrap().1,
                    "strike",
                )
            }
        };
        let (stalled, smooth) = (strike_at(true), strike_at(false));
        assert!(
            stalled < 0.01 && (stalled - smooth).abs() < 0.01,
            "{stalled} vs {smooth}"
        );
    }

    #[test]
    fn the_grid_waits_for_the_songs_first_attacks() {
        use crate::tempo::Grid;
        // Beatless for 10 s but for one isolated hit, then attacks on a 0.5 s grid.
        let mut attacks: Vec<(f64, f32)> = vec![(2.17, 0.9)];
        attacks.extend((0..20).map(|k| (10.0 + 0.5 * k as f64, 0.8)));
        // The scan's local rhythm: none until the beats begin.
        let rhythm = |t: f64| if t >= 10.0 { 1.0 } else { 0.0 };
        let data = crate::cues::tests::timeline_rhythm(20.0, [0.3; 3], rhythm, &attacks);
        let mut s = Signal::new();
        s.cues_input(data.len()).unwrap().copy_from_slice(&data);
        assert!(s.use_cues());
        s.use_song(
            Song {
                grid: Some(Grid {
                    period: 0.5,
                    offset: 0.0,
                    fit: 0.9,
                    downbeat_confidence: 0.5,
                }),
                ..Song::DEFAULT
            },
            0.7,
        );
        let out = play(&mut s, 0.0, 12.0, 60.0, [0.0; 4]);
        let confidence = |t: f64| {
            at(
                &out.iter().find(|(x, _)| *x >= t).unwrap().1,
                "tempoConfidence",
            )
        };
        for t in [1.5, 3.0, 5.0, 8.5] {
            assert!(
                confidence(t) < 0.1,
                "no invented beats in the introduction ({t} s)"
            );
        }
        assert_eq!(
            confidence(11.0),
            0.9,
            "the grid drives once the beats begin"
        );
    }

    #[test]
    fn output_latency_does_not_move_the_grid_against_the_attacks() {
        use crate::tempo::Grid;
        // Kicks on the grid reach the live analyser at media time; the frame shows an earlier
        // position (the presentation delay, here as `step` would set it). The live strikes
        // must not pull the grid toward that earlier clock.
        let attacks: Vec<(f64, f32)> = (0..40).map(|k| (0.5 * k as f64, 0.9)).collect();
        let error = |delay: f64, timeline: bool| {
            let mut s = if timeline {
                with_timeline(30.0, [0.3; 3], &attacks)
            } else {
                Signal::new()
            };
            let grid = Grid {
                period: 0.5,
                offset: 0.0,
                fit: 0.9,
                downbeat_confidence: 0.5,
            };
            s.use_song(
                Song {
                    grid: Some(grid),
                    ..Song::DEFAULT
                },
                0.7,
            );
            let mut worst = 0.0f32;
            for i in 0..(20 * 60) {
                let media = i as f64 / 60.0;
                s.lag = delay;
                let o = *s.advance(click(2.0, 0.1, media), media - delay, DT, 1.0, 0.22, false);
                let off = at(&o, "beatPhase") - (s.last_time * 2.0).rem_euclid(1.0) as f32;
                if media > 10.0 {
                    worst = worst.max(off.abs().min(1.0 - off.abs()));
                }
            }
            worst * 0.5 // seconds
        };
        for timeline in [true, false] {
            let (a, b) = (error(0.0, timeline), error(0.05, timeline));
            assert!(a < 0.01 && b < 0.01, "timeline {timeline}: {a} {b}");
        }
    }

    #[test]
    fn a_wrap_keeps_the_presentation_delay() {
        // 100 ms latency; a loop wraps from 2.05 s to 0.4 s, then short frames follow.
        let mut s = Signal::new();
        let mut shown = vec![];
        for (time, delta) in [
            (2.0, DT),
            (2.05, 0.08),
            (0.4, 1.0 / 144.0),
            (0.406944, 1.0 / 144.0),
            (0.413889, 1.0 / 144.0),
        ] {
            s.step(48000.0, 2048.0, time, delta, 1.0, 0.22, 0.0, 0.1);
            shown.push(s.last_time);
        }
        assert!(shown[3] >= shown[2] && shown[4] >= shown[3], "{shown:?}");
    }

    fn with_shaped(seconds: f64, intensity: impl Fn(f64) -> f32, attacks: &[(f64, f32)]) -> Signal {
        let data = crate::cues::tests::shaped(seconds, intensity, attacks);
        let mut s = Signal::new();
        s.cues_input(data.len()).unwrap().copy_from_slice(&data);
        assert!(s.use_cues());
        s
    }

    fn breath_leaves(o: &[f32; OUTPUT_LEN]) -> bool {
        at(o, "breathStrength") > 0.0 && at(o, "breathAge") == 0.0
    }

    /// Bright releases, counted once per launch: a flash, a breath leaving, or a pulse that
    /// turns lit when the frame that launched it had no flash (a release of its own). A pulse
    /// launched with a flash and lit a frame later is that flash's.
    #[derive(Default)]
    struct Releases {
        age: [f32; 4],
        strength: [f32; 4],
        counted: [bool; 4],
        times: Vec<f64>,
    }

    impl Releases {
        fn see(&mut self, clock: f64, o: &[f32; OUTPUT_LEN]) {
            let mut release = at(o, "flash") == 1.0 || breath_leaves(o);
            for i in 0..4 {
                let (age, strength) = (
                    at(o, &format!("pulseAge{i}")),
                    at(o, &format!("pulseStrength{i}")),
                );
                if strength > 0.0 && (self.strength[i] == 0.0 || age < self.age[i]) {
                    self.counted[i] = at(o, "flash") == 1.0; // a new launch
                }
                if at(o, &format!("pulseOpacity{i}")) > 0.0 && !self.counted[i] {
                    release = true;
                    self.counted[i] = true;
                }
                (self.age[i], self.strength[i]) = (age, strength);
            }
            if release {
                self.times.push(clock);
            }
        }

        fn assert_capped(&self, what: &str) {
            for (k, start) in self.times.iter().enumerate() {
                let n = self.times[k..]
                    .iter()
                    .take_while(|t| **t < start + 1.0 - 1e-9)
                    .count();
                assert!(
                    n <= 3,
                    "{what}: {n} releases from {start}: {:?}",
                    self.times
                );
            }
        }
    }

    /// A loud song with attacks four times a second and a strong one every 9 s (gestures).
    fn busy_song() -> Signal {
        let attacks: Vec<(f64, f32)> = (0..240)
            .map(|k| {
                let t = 1.0 + k as f64 * 0.25;
                (
                    t,
                    if k % 36 == 20 {
                        0.95
                    } else {
                        0.4 + 0.1 * (k % 3) as f32
                    },
                )
            })
            .collect();
        let s = with_shaped(62.0, |_| 0.6, &attacks);
        assert!(s.cues.gestures().len() >= 5, "{:?}", s.cues.gestures());
        s
    }

    #[test]
    fn bright_releases_respect_one_allowance() {
        let mut lcg = 7u32;
        let mut uneven = move || {
            lcg = lcg.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            0.015 + 0.035 * f64::from(lcg >> 8) / f64::from(1u32 << 24)
        };
        // (media time of each frame, its delta): normal play, seeks, 2 s loops, uneven frames.
        let normal: Vec<(f64, f32)> = (0..3600).map(|i| (i as f64 / 60.0, DT)).collect();
        let seeks: Vec<(f64, f32)> = (0..3600)
            .map(|i| {
                let t = i as f64 / 60.0;
                (if (i / 90) % 2 == 1 { t + 5.3 } else { t }, DT)
            })
            .collect();
        // A 2 s loop around the 15 s gesture.
        let loops: Vec<(f64, f32)> = (0..3600)
            .map(|i| (14.0 + (i as f64 / 60.0) % 2.0, DT))
            .collect();
        let mut t = 0.0;
        let ragged: Vec<(f64, f32)> = (0..2000)
            .map(|_| {
                let d = uneven();
                t += d;
                (t, d as f32)
            })
            .collect();
        for (what, frames) in [
            ("normal", normal),
            ("seeks", seeks),
            ("loops", loops),
            ("uneven", ragged),
        ] {
            let mut s = busy_song();
            let (mut releases, mut clock, mut breaths) = (Releases::default(), 0.0, 0);
            for (time, delta) in frames {
                clock += f64::from(delta);
                let o = *s.advance([0.0; 4], time, delta, 1.0, 0.22, false);
                releases.see(clock, &o);
                breaths += usize::from(breath_leaves(&o));
                assert!(within(at(&o, "flare"), 0.0, 1.0));
            }
            releases.assert_capped(what);
            // A seek may land where the cap denies a gesture (it is then dropped).
            assert!(
                what == "seeks" || breaths >= 1,
                "{what}: some gesture breathes"
            );
        }
    }

    #[test]
    fn a_reserved_attack_kicks_without_light_and_the_gesture_breathes() {
        // The 9.8 s attack is in the cooldown before the 10 s gesture.
        let mut s = with_shaped(20.0, |_| 0.6, &[(5.0, 0.3), (9.8, 0.5), (10.0, 0.95)]);
        let quiet = at(
            &play(&mut s, 9.0, 9.75, 60.0, [0.0; 4]).last().unwrap().1,
            "auraOpacity",
        );
        let out = play(&mut s, 9.75, 12.0, 60.0, [0.0; 4]);
        let kicked = out
            .iter()
            .any(|(_, o)| (0..4).any(|i| at(o, &format!("pulseStrength{i}")) > 0.0));
        assert!(kicked, "the reserved attack kicks the plants");
        for (t, o) in &out {
            assert!(
                (0..4).all(|i| at(o, &format!("pulseOpacity{i}")) == 0.0),
                "{t}: never lit"
            );
            assert!(
                at(o, "auraOpacity") <= quiet + 1e-6 || at(o, "flare") > 0.0,
                "{t}: no lift"
            );
            assert_eq!(at(o, "flash"), 0.0, "{t}: no strike flash");
        }
        let left: Vec<f64> = out
            .iter()
            .filter(|(_, o)| breath_leaves(o))
            .map(|(t, _)| *t)
            .collect();
        assert_eq!(left.len(), 1);
        assert!((left[0] - 10.0).abs() < 0.02, "{left:?}");
        // The breath never uses an ordinary slot and an ordinary hit never flares.
        let mut s = with_shaped(10.0, |_| 0.6, &[(2.0, 0.3), (3.0, 0.4), (4.0, 0.35)]);
        assert!(s.cues.gestures().is_empty());
        assert!(
            play(&mut s, 0.0, 6.0, 60.0, [0.0; 4])
                .iter()
                .all(|(_, o)| at(o, "flare") == 0.0)
        );
    }

    #[test]
    fn a_late_ordinary_attack_on_uneven_frames_never_blocks_the_gesture() {
        let mut lcg = 99u32;
        for offset in [0.05, 0.2, 0.32, 0.36, 0.43, 0.45, 0.6, 0.9] {
            let tg = 10.0;
            let mut s = with_shaped(
                20.0,
                |_| 0.6,
                &[(3.0, 0.3), (4.0, 0.3), (tg - offset, 0.5), (tg, 0.95)],
            );
            let mut t = 9.0;
            let mut breathed = false;
            while t < 11.0 {
                lcg = lcg.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let d = 0.015 + 0.035 * f64::from(lcg >> 8) / f64::from(1u32 << 24);
                // The frame that delivers the ordinary attack lands 20 ms after it.
                let next = if t < tg - offset && t + d >= tg - offset {
                    tg - offset + 0.02
                } else {
                    t + d
                };
                let o = *s.advance([0.0; 4], next, (next - t) as f32, 1.0, 0.22, false);
                breathed |= breath_leaves(&o);
                t = next;
            }
            assert!(breathed, "attack {offset} s before the gesture blocked it");
        }
    }

    #[test]
    fn a_seek_that_leaves_no_permission_drops_the_gesture() {
        let mut s = with_shaped(20.0, |_| 0.6, &[(3.0, 0.3), (5.0, 0.5), (10.0, 0.95)]);
        let out = play(&mut s, 4.5, 5.05, 60.0, [0.0; 4]);
        assert!(out.iter().any(|(_, o)| at(o, "flash") == 1.0));
        // Straight to just before the gesture: 0.1 real seconds after the flash.
        let mut breathed = false;
        for (t, o) in play(&mut s, 9.95, 12.0, 60.0, [0.0; 4]) {
            breathed |= breath_leaves(&o) || at(&o, "breathStrength") > 0.0;
            let _ = t;
        }
        assert!(!breathed, "denied, it never launches or replays");
    }

    #[test]
    fn live_fallback_is_rare() {
        // A storm with strong strikes twice a second: gestures at most every 8 s, and only once
        // the storm has built.
        let mut s = Signal::new();
        let mut left = vec![];
        for i in 0..60 * 60 {
            let time = i as f64 / 60.0;
            let before = s.atmosphere;
            let o = *s.advance(storm(time), time, DT, 1.5, 0.22, false);
            if breath_leaves(&o) {
                assert!(before >= LIVE_GESTURE_STORM, "{time}: {before}");
                left.push(time);
            }
        }
        assert!(!left.is_empty() && left.len() <= 8, "{left:?}");
        assert!(
            left.windows(2)
                .all(|w| w[1] - w[0] >= LIVE_GESTURE_GAP - 1e-6),
            "{left:?}"
        );
        // Calm strikes never are.
        let mut s = Signal::new();
        for i in 0..60 * 30 {
            let time = i as f64 / 60.0;
            let o = *s.advance(click(2.0, 0.1, time), time, DT, 0.2, 0.22, false);
            assert!(
                !breath_leaves(&o) && at(&o, "breathStrength") == 0.0,
                "{time}"
            );
        }
    }

    #[test]
    fn reduced_motion_turns_a_gesture_into_warmth_and_a_jump_clears_both() {
        let mut s = with_shaped(30.0, |_| 0.6, &[(3.0, 0.3), (10.0, 0.95), (20.0, 0.95)]);
        let mut warm = 0.0f32;
        for i in 0..(4 * 60) {
            let t = 9.0 + i as f64 / 60.0;
            let o = *s.advance([0.0; 4], t, DT, 1.0, 0.22, true);
            assert_eq!((at(&o, "breathStrength"), at(&o, "flare")), (0.0, 0.0));
            warm = warm.max(at(&o, "warmLevel"));
        }
        assert!(warm > 0.5);
        let o = *s.advance([0.0; 4], 19.99, DT, 1.0, 0.22, false); // a jump
        assert_eq!((at(&o, "warmLevel"), at(&o, "breathStrength")), (0.0, 0.0));
        let out = play(&mut s, 20.0, 21.0, 60.0, [0.0; 4]);
        assert!(out.iter().any(|(_, o)| breath_leaves(o)));
        let o = *s.advance([0.0; 4], 5.0, DT, 1.0, 0.22, false);
        assert_eq!(
            (at(&o, "breathStrength"), at(&o, "flare")),
            (0.0, 0.0),
            "a jump puts it out"
        );
    }

    #[test]
    fn mids_lengthen_the_cloth_up_to_its_cap() {
        // Equal bass and level, mids off or full: unfurl 0 or ~1.
        let cloth_with = |bass: f32, mid: f32| {
            let mut s = Signal::new();
            let o = run(&mut s, 0.0, 12.0, 1.0, false, |_| [0.05, bass, mid, 0.0]);
            (at(&o, "cloth"), at(&o, "unfurl"))
        };
        let ((plain, u0), (open, u1)) = (cloth_with(0.02, 0.0), cloth_with(0.02, 0.3));
        assert!(u0 < 0.01 && u1 > 0.95, "{u0} {u1}");
        assert!(plain <= 0.8, "headroom: {plain}");
        assert!(open >= plain + 0.15, "{open} vs {plain}");
        // Saturated: exactly at the cap.
        let saturated = |mid: f32| {
            let mut s = Signal::new();
            at(
                &run(&mut s, 0.0, 40.0, 1.5, false, |_| [0.8, 1.0, mid, 0.0]),
                "cloth",
            )
        };
        let (plain, open) = (saturated(0.0), saturated(0.3));
        assert!(plain > 0.99 && open == 1.0, "{plain} {open}");
    }

    #[test]
    fn no_scan_reach_is_causal_bounded_and_silent_to_zero() {
        let mut s = Signal::new();
        // Silence: 0. A loud passage: it climbs over ~10 s (not at once) toward 1.
        let o = run(&mut s, 0.0, 20.0, 1.0, false, |_| [0.0; 4]);
        assert_eq!(at(&o, "reach"), 0.0);
        let quick = at(
            &run(&mut s, 20.0, 1.0, 1.0, false, |_| [0.6, 0.1, 0.1, 0.1]),
            "reach",
        );
        let later = at(
            &run(&mut s, 21.0, 40.0, 1.0, false, |_| [0.6, 0.1, 0.1, 0.1]),
            "reach",
        );
        assert!(quick < 0.1 && later > 0.9, "{quick} {later}");
        // Hostile input stays in range.
        let o = run(&mut s, 61.0, 1.0, 1.0, false, |_| {
            [f32::NAN, f32::INFINITY, -1.0, 9.0]
        });
        assert!((0.0..=1.0).contains(&at(&o, "reach")));
    }

    #[test]
    fn a_scan_gives_the_reach_and_the_breath_travels_that_far() {
        // A verse then a chorus on the loud curve, a gesture in each.
        let attacks = [
            (5.0, 0.3),
            (6.0, 0.3),
            (7.0, 0.3),
            (8.0, 0.3),
            (60.0, 0.95),
            (170.0, 0.95),
        ];
        let mut d = crate::cues::tests::timeline(200.0, [0.8, 0.5, 0.5], &attacks);
        let n = 200 * 60;
        for k in 0..n {
            d[crate::cues::HEADER + 4 * n + k] = if k < 140 * 60 { 0.5 } else { 0.7 };
        }
        let mut s = Signal::new();
        let input = s.cues_input(d.len()).unwrap();
        input.copy_from_slice(&d);
        assert!(s.use_cues());
        let mut ends = vec![];
        let mut last = 0.0;
        for i in 0..200 * 60 {
            let t = i as f64 / 60.0;
            let o = *s.advance([0.0; 4], t, DT, 1.0, 0.22, false);
            if at(&o, "breathStrength") > 0.0 && last == 0.0 {
                ends.push((t, at(&o, "breathEnd"), at(&o, "reach")));
            }
            last = at(&o, "breathStrength");
        }
        assert_eq!(ends.len(), 2, "{ends:?}");
        let (verse, chorus) = (ends[0], ends[1]);
        assert!(verse.2 < 0.15 && chorus.2 > 0.85, "{ends:?}");
        assert!(verse.1 < 3.6 && chorus.1 > 6.0, "{ends:?}");
    }

    /// A loud timeline with weak attacks and one gesture at 60 s.
    fn gesture_at_60() -> Signal {
        with_timeline(
            90.0,
            [0.8, 0.5, 0.5],
            &[(5.0, 0.3), (6.0, 0.3), (7.0, 0.3), (8.0, 0.3), (60.0, 0.95)],
        )
    }

    /// Play from 50 s to `to` at 60 Hz; `each` may change the signal before each frame. The
    /// outputs by time.
    fn held(
        s: &mut Signal,
        to: f64,
        mut each: impl FnMut(&mut Signal, f64),
    ) -> Vec<(f64, [f32; OUTPUT_LEN])> {
        let mut out = vec![];
        let mut i = 0;
        loop {
            let t = 50.0 + f64::from(i) / 60.0;
            if t > to {
                return out;
            }
            each(s, t);
            out.push((t, *s.advance([0.0; 4], t, DT, 1.0, 0.22, false)));
            i += 1;
        }
    }

    fn at_time(out: &[(f64, [f32; OUTPUT_LEN])], t: f64, name: &str) -> f32 {
        let k = out
            .iter()
            .position(|(u, _)| (u - t).abs() < 0.5 / 60.0)
            .unwrap();
        at(&out[k].1, name)
    }

    #[test]
    fn gather_rises_before_a_releasable_gesture_and_ends_on_it() {
        let mut s = gesture_at_60();
        let out = held(&mut s, 61.0, |_, _| {});
        assert_eq!(at_time(&out, 58.3, "gather"), 0.0);
        assert!(at_time(&out, 59.95, "gather") >= 0.9);
        assert_eq!(at_time(&out, 60.15, "gather"), 0.0);
        // An ease-in: a quarter at half the lead.
        let half = at_time(&out, 59.25, "gather");
        assert!((half - 0.25).abs() < 0.02, "{half}");
        // And the gesture did release.
        assert!(out.iter().any(|(_, o)| at(o, "breathStrength") > 0.0));
    }

    #[test]
    fn no_gather_without_scan_or_when_the_release_would_be_denied() {
        let mut s = Signal::new();
        let out = play(&mut s, 0.0, 30.0, 60.0, LOUD);
        assert!(out.iter().all(|(_, o)| at(o, "gather") == 0.0));
        // A flash just before: the release at 60 s would be denied, so nothing gathers.
        let mut s = gesture_at_60();
        let out = held(&mut s, 60.5, |s, t| {
            if (59.75..59.76).contains(&t) {
                (s.last_flash, s.flash_clock) = (59.75, s.clock);
            }
        });
        assert!(at_time(&out, 59.7, "gather") > 0.5);
        assert_eq!(at_time(&out, 59.8, "gather"), 0.0);
        assert_eq!(at_time(&out, 59.95, "gather"), 0.0);
    }

    #[test]
    fn gather_is_a_pure_curve_times_eligibility() {
        let mut s = gesture_at_60();
        let out = held(&mut s, 59.9, |_, _| {});
        let unseeked = at_time(&out, 59.8, "gather");
        let mut s = gesture_at_60();
        held(&mut s, 55.0, |_, _| {});
        // Seek to 59.8 (a jump: the signal resets itself) and forward past the gesture.
        let seeked = *s.advance([0.0; 4], 59.8, DT, 1.0, 0.22, false);
        assert_eq!(at(&seeked, "jumped"), 1.0);
        assert_eq!(at(&seeked, "gather"), unseeked);
        assert!(unseeked > 0.7);
        let past = *s.advance([0.0; 4], 75.0, DT, 1.0, 0.22, false);
        assert_eq!(at(&past, "gather"), 0.0);
        // Ineligible at the same position (a flash 0.05 s before: the release at 60 s would
        // be within the 1/3 s cap): 0.
        let mut s = gesture_at_60();
        held(&mut s, 59.75, |_, _| {});
        (s.last_flash, s.flash_clock) = (59.75, s.clock);
        let o = *s.advance([0.0; 4], 59.8, DT, 1.0, 0.22, false);
        assert_eq!(at(&o, "gather"), 0.0);
    }

    #[test]
    fn gather_never_touches_the_float_and_dims_and_stills() {
        // The same song: gathering (a), and a control with gather off (b).
        let mut a = gesture_at_60();
        let mut b = gesture_at_60();
        b.no_gather = true;
        let oa = held(&mut a, 59.99, |_, _| {});
        let ob = held(&mut b, 59.99, |_, _| {});
        let mut most = 0.0f32;
        for ((_, x), (_, y)) in oa.iter().zip(&ob) {
            for name in ["hover", "tilt", "sway", "floatPhase"] {
                assert_eq!(at(x, name).to_bits(), at(y, name).to_bits(), "{name}");
            }
            let g = at(x, "gather");
            assert_eq!(at(y, "gather"), 0.0);
            most = most.max(g);
            let close = |p: f32, q: f32| (p - q).abs() <= 1e-5;
            assert!(close(
                at(x, "windStrength"),
                at(y, "windStrength") * (1.0 - 0.8 * g)
            ));
            for name in ["glow", "emissive"] {
                assert!(close(at(x, name), at(y, name) * (1.0 - 0.35 * g)), "{name}");
            }
            let light = strike_light(at(y, "glow"), at(x, "strike"), 0.0);
            assert!(close(at(x, "strikeLight"), light * (1.0 - 0.35 * g)));
            assert!(close(
                at(x, "mistOpacity"),
                at(y, "mistOpacity") * (1.0 - 0.3 * g)
            ));
        }
        assert!(most >= 0.9);
        // The mist stops rolling at full gather.
        let k = oa.len() - 1;
        let roll = |o: &[(f64, [f32; OUTPUT_LEN])]| {
            at(&o[k].1, "mistDrift") - at(&o[k - 1].1, "mistDrift")
        };
        assert!(
            roll(&oa) < 0.15 * roll(&ob),
            "{} vs {}",
            roll(&oa),
            roll(&ob)
        );
    }

    #[test]
    fn reduced_motion_starts_no_gather_and_holds_the_shown_wind() {
        // Reduced from the start: never a gather, the wind held.
        let mut s = gesture_at_60();
        let mut out = vec![];
        for i in 0..(11 * 60) {
            let t = 50.0 + f64::from(i) / 60.0;
            out.push(*s.advance(LOUD, t, DT, 1.0, 0.22, true));
        }
        assert!(out.iter().all(|o| at(o, "gather") == 0.0));
        assert!(
            out.windows(2)
                .all(|w| at(&w[0], "windStrength") == at(&w[1], "windStrength"))
        );
        // Entering reduced motion mid-gather: the stilled wind stays as it was shown.
        let mut s = gesture_at_60();
        let shown = held(&mut s, 59.7, |_, _| {});
        let last = at(&shown[shown.len() - 1].1, "windStrength");
        assert!(at(&shown[shown.len() - 1].1, "gather") > 0.5);
        for k in 0..60 {
            let t = 59.7 + f64::from(k + 1) / 60.0;
            let o = *s.advance(LOUD, t, DT, 1.0, 0.22, true);
            assert_eq!(at(&o, "windStrength"), last, "{t}");
            assert_eq!(at(&o, "gather"), 0.0);
        }
        // Across a jump too.
        let o = *s.advance(LOUD, 10.0, DT, 1.0, 0.22, true);
        assert_eq!((at(&o, "jumped"), at(&o, "windStrength")), (1.0, last));
    }
}
