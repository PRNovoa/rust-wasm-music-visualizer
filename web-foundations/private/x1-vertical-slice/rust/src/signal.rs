//! `Signal`: the whole path after the FFT in one call per frame. JS writes the analyser
//! arrays into its buffers in Wasm memory; `signal_step` returns the visual values.

use crate::envelopes::{envelope, intensity, smooth, tension};
use crate::features::features;
use crate::mappings::{
    cloth, emissive, fireflies, fog_cards, fog_density, glow, hover, lift, moonbeam, strike_light,
};
use crate::onset::{bass_peak, flash_allowed, onset, onset_baseline, strike, strike_reference};
use crate::util::unit;

/// Analyser buffer sizes: fftSize 2048 gives 2048 samples and 1024 bins.
pub const WAVEFORM_LEN: usize = 2048;
pub const SPECTRUM_LEN: usize = 1024;
/// Output array order; src/signal.js mirrors it. `flash`, `fired`, `jumped` are 0 or 1;
/// `onsets` counts.
pub const OUTPUT: [&str; 20] = [
    "rms",
    "bass",
    "mid",
    "high",
    "cloth",
    "lift",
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
];
pub const OUTPUT_LEN: usize = OUTPUT.len();
/// Bass envelope attack in seconds (the release is the smoothing control).
const ATTACK: f32 = 0.05;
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
    mid: f32,
    high: f32,
    baseline: f32,
    peak: f32,
    /// Bass of the previous frame, for the gap rule.
    last_bass: f32,
    pulse: f32,
    swell: f32,
    tension: f32,
    onsets: u32,
    /// Media times in f64: an f32 loses milliseconds after a few minutes of song.
    last_onset: f64,
    last_flash: f64,
    /// Media time of the previous step; NaN before the first one.
    last_time: f64,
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
            mid: 0.0,
            high: 0.0,
            baseline: 0.0,
            peak: 0.0,
            last_bass: 0.0,
            pulse: 0.0,
            swell: 0.0,
            tension: 0.0,
            onsets: 0,
            last_onset: f64::NEG_INFINITY,
            last_flash: f64::NEG_INFINITY,
            last_time: f64::NAN,
        }
    }

    /// Forget every envelope, the baseline, the peak, the lockout and the onset count.
    pub fn reset(&mut self) {
        let (waveform, spectrum) = (self.waveform, self.spectrum);
        *self = Signal {
            waveform,
            spectrum,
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
        let fired = onset(
            bass,
            strike_reference(self.peak, self.last_bass),
            self.baseline,
            (t - self.last_onset) as f32,
            rms,
        );
        let mut flash = 0.0;
        if fired == 1.0 {
            self.last_onset = t;
            self.onsets += 1;
            if !reduced && flash_allowed((t - self.last_flash) as f32) == 1.0 {
                flash = 1.0;
                self.last_flash = t;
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
        self.mid = smooth(self.mid, unit(mid * mid_gain), delta, release);
        self.high = smooth(self.high, unit(high * high_gain), delta, release);
        self.pulse = strike(self.pulse, fired, delta);
        // Reduced motion: the strike becomes a slow swell following the pulse.
        self.swell = envelope(self.swell, self.pulse, delta, 0.4, 1.5);
        let strike = if reduced { self.swell } else { self.pulse };
        let drive = intensity(
            (0.6 * f64::from(self.bass_env) + 0.4 * f64::from(self.mid)) as f32,
            storm,
        );
        self.tension = tension(self.tension, drive, delta);
        let (lift, glow, fog) = (
            lift(self.bass_env),
            glow(self.mid),
            fog_density(self.tension),
        );
        let reduced = if reduced { 1.0 } else { 0.0 };
        self.output = [
            rms,
            bass,
            mid,
            high,
            cloth(self.bass_env, strike, self.tension),
            lift,
            glow,
            fireflies(self.high),
            fog,
            strike,
            self.tension,
            flash,
            self.onsets as f32,
            fired,
            hover(lift, t, reduced),
            strike_light(glow, flash, strike, reduced),
            moonbeam(glow),
            emissive(glow),
            fog_cards(fog),
            if jumped { 1.0 } else { 0.0 },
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
            at(&ten, "cloth") - 0.25 * at(&ten, "tension") < 0.01,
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
        assert_eq!(*s.advance(QUIET, 0.0, DT, 1.0, 0.22, false), fresh);
    }

    fn click_fn(per_second: f64) -> impl Fn(f64) -> [f32; 4] {
        move |t| click(per_second, 0.1, t)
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
            wrap,
            {
                let mut fresh = *Signal::new().advance(QUIET, 1.5, DT, 1.0, 0.22, false);
                fresh[OUTPUT_LEN - 1] = 1.0;
                fresh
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
            assert_eq!(at(&o, "hover"), hover(at(&o, "lift"), 1.5, r));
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
    fn signal_step_reads_its_buffers() {
        let mut s = Box::new(Signal::new());
        s.waveform = [0.2; WAVEFORM_LEN];
        s.spectrum = spectrum_with(48000.0, 140.0, -12.0).try_into().unwrap();
        let o = *s.step(48000.0, 2048.0, 1.0, DT, 1.0, 0.22, 0.0);
        assert_eq!(at(&o, "rms"), 0.4);
        assert!(at(&o, "bass") > 0.4 && at(&o, "fired") == 1.0, "{o:?}");
    }
}
