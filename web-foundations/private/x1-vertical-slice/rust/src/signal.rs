//! `Signal`: the whole path after the FFT in one call per frame. JS writes the analyser
//! arrays into its buffers in Wasm memory; `signal_step` returns the visual values.

use crate::envelopes::{envelope, intensity, tension};
use crate::features::features;
use crate::float::Float;
use crate::mappings::{
    LIGHTNING_GAP, LIGHTNING_TENSION, MIST_SPEED, cloth, emissive, fireflies, fog_cards,
    fog_density, glow, lightning, mist_opacity, moonbeam, strike_light,
};
use crate::onset::{
    GAP, GAP_ATTACK, GAP_BASS_RMS, bass_peak, flash_allowed, onset, onset_baseline, strike,
    strike_reference,
};
use crate::tempo::Tempo;
use crate::util::{approach, frame, unit};

/// Analyser buffer sizes: fftSize 2048 gives 2048 samples and 1024 bins.
pub const WAVEFORM_LEN: usize = 2048;
pub const SPECTRUM_LEN: usize = 1024;
/// Output array order; src/signal.js mirrors it. `flash`, `fired`, `jumped` are 0 or 1;
/// `onsets` counts; `downbeat` is 0..3. Ranges: hover -0.2..0.2 m, tilt and sway radians
/// (float.rs), beatPeriod 0.3..1.5 s, the phases, confidences and lightning 0..1,
/// mistDrift metres (grows with media time), mistOpacity 0.12..0.32.
pub const OUTPUT: [&str; 30] = [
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
];
pub const OUTPUT_LEN: usize = OUTPUT.len();
/// Bass envelope attack in seconds (the release is the smoothing control).
const ATTACK: f32 = 0.05;
/// Mid and high envelopes attack this fast: the lights may jump with the music.
const LIGHT_ATTACK: f32 = 0.03;
/// The cloth's slow bass envelope: attack and release in seconds.
const CLOTH_ATTACK: f32 = 0.6;
const CLOTH_RELEASE: f32 = 1.5;
/// Scene sensitivity for bass, mid and high. A real mix puts far less energy in one band than
/// a test tone: at 70% gain, WALT and Thais reach about 0.09 bass, 0.12 mid and 0.05-0.07 high
/// in their loudest 1% (tools/offline analyser). These gains bring a loud passage near 1 for
/// the scene mappings (Designed). The strike detector and the meters keep the raw values: the
/// onset rule is relative to the song's own level.
pub const SCENE_GAIN: [f32; 3] = [10.0, 8.0, 14.0];
/// Media time running back more than this (seconds) is a loop wrap or a seek, not audio clock
/// jitter: the signal forgets its history.
pub const JUMP_BACK: f64 = 0.5;
/// Media time running ahead more than this beyond the raw frame interval is a seek forward.
pub const JUMP_AHEAD: f64 = 1.0;

/// All per-frame state, plus the analyser buffers JS writes into and the output it reads.
#[repr(C)]
pub struct Signal {
    pub waveform: [f32; WAVEFORM_LEN],
    pub spectrum: [f32; SPECTRUM_LEN],
    output: [f32; OUTPUT_LEN],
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
    tempo: Tempo,
    /// Kept through resets and jumps: Titania must not snap to a new height.
    float: Float,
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
            output: [0.0; OUTPUT_LEN],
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
            tempo: Tempo::new(),
            float: Float::new(),
        }
    }

    /// Forget every envelope, the baseline, the peak, the lockout, the tempo and the onset
    /// count. The float keeps its phase and height so Titania glides on instead of snapping.
    pub fn reset(&mut self) {
        let (waveform, spectrum, float) = (self.waveform, self.spectrum, self.float);
        *self = Signal {
            waveform,
            spectrum,
            float,
            ..Signal::new()
        };
    }

    /// Read the buffers (`fft_size` samples, `fft_size / 2` bins) and advance one frame.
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
        self.advance(input, time, delta, storm, release, reduced >= 0.5)
    }

    /// One frame from features `[rms, bass, mid, high]`; `time` is media time in seconds and
    /// `delta` the raw frame interval (capped at 0.1 s inside). A loop wrap or seek, seen as
    /// media time jumping, resets the history first and reports `jumped`.
    pub fn advance(
        &mut self,
        [rms, bass, mid, high]: [f32; 4],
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
        if jumped {
            self.reset();
        }
        self.last_time = t;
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
        self.bolt_age += dt;
        self.tempo.advance(delta, t);
        self.tempo.hear(bass, t);
        if fired == 1.0 {
            self.last_onset = t;
            self.onsets += 1;
            self.tempo.onset(t, bass);
            let allowed = flash_allowed((t - self.last_flash) as f32) == 1.0;
            if !reduced && allowed {
                flash = 1.0;
                self.last_flash = t;
            }
            // Lightning rides on a strike flash (so it stays inside the flash cap); with
            // reduced motion it is a slow swell instead of a flash.
            // A bolt waits for the previous one to fade (the slow swell outlasts the gap).
            let faded = lightning(self.bolt_age, if reduced { 1.0 } else { 0.0 }) < 0.05;
            if (flash == 1.0 || reduced && allowed)
                && self.tension >= LIGHTNING_TENSION
                && t - self.last_bolt >= f64::from(LIGHTNING_GAP)
                && faded
            {
                self.bolt_age = 0.0;
                self.last_bolt = t;
            }
        }
        self.baseline = onset_baseline(self.baseline, bass, delta);
        self.peak = bass_peak(self.peak, bass, delta);
        self.last_bass = unit(bass);
        let [bass_gain, mid_gain, high_gain] = SCENE_GAIN;
        self.bass_env = envelope(
            self.bass_env,
            unit(bass * bass_gain),
            delta,
            ATTACK,
            release,
        );
        self.slow_bass = approach(
            self.slow_bass,
            unit(bass * bass_gain),
            delta,
            if unit(bass * bass_gain) > self.slow_bass {
                CLOTH_ATTACK
            } else {
                CLOTH_RELEASE
            },
        );
        let light = |previous, input| envelope(previous, input, delta, LIGHT_ATTACK, release);
        self.mid = light(self.mid, unit(mid * mid_gain));
        self.high = light(self.high, unit(high * high_gain));
        self.pulse = strike(self.pulse, fired, delta);
        // Reduced motion: the strike becomes a slow swell following the pulse.
        self.swell = envelope(self.swell, self.pulse, delta, 0.4, 1.5);
        let strike = if reduced { self.swell } else { self.pulse };
        let drive = intensity(
            (0.6 * f64::from(self.bass_env) + 0.4 * f64::from(self.mid)) as f32,
            storm,
        );
        self.tension = tension(self.tension, drive, delta);
        let (glow, fog) = (glow(self.mid), fog_density(self.tension));
        let [hover, tilt, sway] = self.float.step(delta, &self.tempo, self.tension, reduced);
        let drift = if reduced {
            0.0
        } else {
            (t * MIST_SPEED) as f32
        };
        let reduced = if reduced { 1.0 } else { 0.0 };
        self.output = [
            rms,
            bass,
            mid,
            high,
            cloth(self.slow_bass, self.tension),
            glow,
            fireflies(self.high),
            fog,
            strike,
            self.tension,
            flash,
            self.onsets as f32,
            fired,
            hover,
            strike_light(glow, flash, strike, reduced),
            moonbeam(glow),
            emissive(glow),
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
            mist_opacity(self.tension),
        ];
        &self.output
    }
}

/// Create one signal; the only allocation in the kernel. Free it with `signal_free`.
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
/// `reduced >= 0.5` means reduced motion. Hostile numbers are treated as silence.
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
) -> *const f32 {
    unsafe { signal.as_mut() }.map_or(core::ptr::null(), |s| {
        s.step(sample_rate, fft_size, time, delta, storm, release, reduced)
            .as_ptr()
    })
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
    use crate::mappings::{CLOTH_TENSION, MIST_MAX, MIST_MIN};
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

    /// The output without the float (hover, tilt, sway, floatPhase): it survives resets.
    fn no_float(mut o: [f32; OUTPUT_LEN]) -> [f32; OUTPUT_LEN] {
        for name in ["hover", "tilt", "sway", "floatPhase"] {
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
            at(&ten, "cloth") - CLOTH_TENSION * at(&ten, "tension") < 0.01,
            "{ten:?}"
        );
        let twenty = run(&mut s, 15.0, 10.0, 1.0, false, |_| [0.0; 4]);
        assert!(
            at(&twenty, "cloth") < 0.01 && at(&twenty, "strike") < 1e-3,
            "{twenty:?}"
        );
        assert_eq!(
            at(&twenty, "fogDensity"),
            fog_density(at(&twenty, "tension"))
        );
    }

    #[test]
    fn signal_reset_clears_state() {
        let mut s = Signal::new();
        run(&mut s, 0.0, 3.0, 1.0, false, click_fn(2.0));
        s.reset();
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
    fn signal_loop_wrap_resets_itself_and_rearms_the_detector() {
        let mut s = Signal::new();
        run(&mut s, 99.0, 0.5, 1.0, false, |_| QUIET);
        let before = *s.advance(LOUD, 100.0, DT, 1.0, 0.22, false);
        assert_eq!((at(&before, "fired"), at(&before, "jumped")), (1.0, 0.0));
        // Media time jumps back over JUMP_BACK: the signal resets on its own and says so.
        let wrap = *s.advance(QUIET, 1.5, DT, 1.0, 0.22, false);
        assert_eq!(at(&wrap, "jumped"), 1.0);
        assert_eq!(
            no_float(wrap),
            {
                let mut fresh = *Signal::new().advance(QUIET, 1.5, DT, 1.0, 0.22, false);
                fresh[OUTPUT.iter().position(|n| *n == "jumped").unwrap()] = 1.0;
                no_float(fresh)
            },
            "the wrap frame equals a fresh signal's first frame"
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
        assert!(at(&o, "tension") < 0.01, "{o:?}");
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
        assert_eq!((flashes, peak_n), (0.0, 1.0));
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
                let o = *s.step(a, b, a as f64, b, a, b, a);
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
                strike_light(at(&o, "glow"), at(&o, "flash"), at(&o, "strike"), r)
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
                assert_eq!(at(&last, "flash"), 1.0, "a bolt is one of the flashes");
                bolts.push(time);
            }
            if at(&o, "flash") == 1.0 {
                flashes.push(time);
            }
            assert!(within(lightning, 0.0, 1.0));
            last = o;
        }
        assert!(bolts.len() >= 5, "{bolts:?}");
        assert!(
            bolts.windows(2).all(|w| w[1] - w[0] >= 1.0 - 1e-9),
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
            bolts.windows(2).all(|w| w[1] - w[0] >= 1.0 - 1e-9),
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
                if (time - b - 0.6 - peak_at).abs() < 0.5 / 60.0 {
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
        assert!(after < 0.1, "still {after} 0.6 s after the peak");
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
        let r = *Signal::new().advance(QUIET, 10.0, DT, 1.0, 0.22, true);
        assert_eq!(at(&r, "mistDrift"), 0.0, "reduced motion stills the mist");
    }

    #[test]
    fn signal_step_reads_its_buffers() {
        let mut s = Box::new(Signal::new());
        s.waveform = [0.2; WAVEFORM_LEN];
        s.spectrum = spectrum_with(48000.0, 140.0, -12.0).try_into().unwrap();
        let o = *s.step(48000.0, 2048.0, 1.0, DT, 1.0, 0.22, 0.0);
        assert_eq!(at(&o, "rms"), 0.4);
        assert!(at(&o, "bass") > 0.4 && at(&o, "fired") == 1.0, "{o:?}");
    }
}
