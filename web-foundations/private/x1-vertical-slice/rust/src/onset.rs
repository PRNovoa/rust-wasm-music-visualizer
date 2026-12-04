//! Bass onset (strike) detection: adaptive baseline, decaying recent peak, lockout,
//! the photosensitivity flash limit and the strike pulse.

use crate::util::{approach, elapsed, frame, unit};

/// Baseline time constants: it climbs slowly, so a strike stands out from it, and falls
/// fast, so the first quiet strikes after a sudden drop in level are not missed.
pub const BASELINE_RISE: f32 = 1.0;
pub const BASELINE_FALL: f32 = 0.25;

/// Running average of bass that the onset threshold adapts to. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn onset_baseline(previous: f32, bass: f32, delta_seconds: f32) -> f32 {
    let tau = if unit(bass) > unit(previous) {
        BASELINE_RISE
    } else {
        BASELINE_FALL
    };
    approach(previous, bass, delta_seconds, tau)
}

/// Decay time of the recent bass peak a new strike has to beat, in seconds.
pub const PEAK_DECAY: f32 = 0.25;

/// Recent bass peak: jumps up to `bass`, otherwise decays with tau 0.25 s. The onset rule
/// compares against it so the wobble inside one fading kick cannot fire again. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn bass_peak(previous_peak: f32, bass: f32, delta_seconds: f32) -> f32 {
    let decayed = unit(previous_peak) * (-frame(delta_seconds) / PEAK_DECAY).exp();
    decayed.max(unit(bass))
}

/// Quietest RMS that can still count as a strike; below it is silence.
pub const ONSET_MIN_RMS: f32 = 0.005;
/// Bass must exceed `baseline * ONSET_RATIO + ONSET_MARGIN`. The margin is small because
/// the gain slider sits before the analyser: at 5% gain a strike's bass is only ~0.014.
pub const ONSET_RATIO: f32 = 1.25;
pub const ONSET_MARGIN: f32 = 0.005;
/// Bass must exceed `recent_peak * ONSET_PEAK_RATIO + ONSET_RISE`: a new strike has to beat
/// the decaying peak of the last hit, so wobble inside one fading kick cannot fire again.
/// All onset constants were chosen by a sweep over the synthetic scenarios and click tracks
/// (tools/offline/synth.mjs), picking the middle of the zero-error region.
pub const ONSET_PEAK_RATIO: f32 = 1.3;
/// Small absolute rise on top (same reason as the margin: stay usable at 5% gain).
pub const ONSET_RISE: f32 = 0.004;
/// Lockout after a detection, in seconds. 0.1 s keeps 8 strikes/s detectable on a 60 Hz
/// frame grid, where a 0.125 s period lands 7 or 8 frames (0.117 or 0.133 s) apart.
pub const ONSET_LOCKOUT: f32 = 0.1;

/// Gap rule: after a frame whose bass fell below `GAP * peak`, a new strike only has to
/// reach `GAP_RATIO * peak` instead of `ONSET_PEAK_RATIO * peak`. A wobble inside a fading
/// kick never drops into a gap, so it still has to beat the full ratio; a fast click track
/// (8/s) leaves the last peak at ~60% and a burst seen a little weaker than the last no
/// longer misses. Swept with the benchmark (unchanged: no new false triggers) and 8/s clicks;
/// an unguarded two-frame gap also catches split attacks, but lets snares fire.
pub const GAP: f32 = 0.075;
pub const GAP_RATIO: f32 = 0.95;
/// A split FFT attack may keep its gap for 50 ms, while rising and bass-dominant.
pub const GAP_ATTACK: f32 = 0.05;
/// Broadband snares must not inherit the extended gap.
pub const GAP_BASS_RMS: f32 = 0.25;

/// The recent peak the onset rule compares against, scaled down after a gap so that
/// `onset`'s `ONSET_PEAK_RATIO` becomes `GAP_RATIO`. Output 0..1.
pub fn strike_reference(peak: f32, last_bass: f32) -> f32 {
    let peak = unit(peak);
    if unit(last_bass) < GAP * peak {
        peak * GAP_RATIO / ONSET_PEAK_RATIO
    } else {
        peak
    }
}

/// Bass onset rule: loud enough, above the adaptive baseline, clearly above the recent
/// peak (`bass_peak` of the previous frames), and outside the lockout. Returns 0.0 or 1.0.
#[unsafe(no_mangle)]
pub extern "C" fn onset(
    bass: f32,
    recent_peak: f32,
    baseline: f32,
    since_last_seconds: f32,
    rms: f32,
) -> f32 {
    let bass = unit(bass);
    let fires = unit(rms) >= ONSET_MIN_RMS
        && bass > unit(baseline) * ONSET_RATIO + ONSET_MARGIN
        && bass > unit(recent_peak) * ONSET_PEAK_RATIO + ONSET_RISE
        && elapsed(since_last_seconds) >= ONSET_LOCKOUT;
    if fires { 1.0 } else { 0.0 }
}

/// Photosensitivity limit: at most three flashes per second. Returns 0.0 or 1.0.
#[unsafe(no_mangle)]
pub extern "C" fn flash_allowed(since_last_flash_seconds: f32) -> f32 {
    if elapsed(since_last_flash_seconds) >= 1.0 / 3.0 {
        1.0
    } else {
        0.0
    }
}

/// Strike pulse: jumps to 1 when `fired >= 0.5`, otherwise decays with tau 0.25 s. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn strike(previous: f32, fired: f32, delta_seconds: f32) -> f32 {
    if fired >= 0.5 {
        1.0
    } else {
        approach(previous, 0.0, delta_seconds, 0.25)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::testing::*;

    #[test]
    fn gap_rule_lowers_the_bar_only_after_a_gap() {
        assert_eq!(strike_reference(0.2, 0.1), 0.2); // no gap: full ratio, wobble stays out
        assert!((strike_reference(0.2, 0.0) - 0.2 * GAP_RATIO / ONSET_PEAK_RATIO).abs() < 1e-6);
        assert_eq!(strike_reference(f32::NAN, f32::INFINITY), 0.0);
        // Traced in the browser at 59 fps, 8 bursts/s: the last burst peaked at 0.266 0.118 s
        // ago, the frame before was a gap (0.005), this burst is seen weaker (0.2123).
        let peak = 0.266 * (-0.118 / PEAK_DECAY).exp();
        assert_eq!(onset(0.2123, peak, 0.05, 0.118, 0.1), 0.0); // the plain rule missed it
        assert_eq!(
            onset(0.2123, strike_reference(peak, 0.005), 0.05, 0.118, 0.1),
            1.0
        );
    }

    /// Feed a bass sequence through the detector the way the stepper will.
    fn count_onsets(bass: &[f32], rms: f32) -> u32 {
        count_onsets_from(bass[0], bass[0], bass, rms)
    }

    fn count_onsets_from(baseline: f32, peak: f32, bass: &[f32], rms: f32) -> u32 {
        let (mut baseline, mut peak, mut since, mut fired) = (baseline, peak, 10.0, 0);
        for &b in bass {
            if onset(b, peak, baseline, since, rms) == 1.0 {
                fired += 1;
                since = 0.0;
            }
            baseline = onset_baseline(baseline, b, DT);
            peak = bass_peak(peak, b, DT);
            since += DT;
        }
        fired
    }

    /// Bass of two synthetic kicks (at 0.517 s and 1.017 s) over a held 55 Hz note, measured
    /// at 60 Hz from the offline analyser. Kick and drone interfere, so the reading wobbles
    /// while each kick fades; a previous-frame rule fired three more times in that tail.
    const KICKS_OVER_DRONE: [f32; 38] = [
        0.135, 0.135, 0.135, 0.135, 0.135, 0.135, 0.154, 0.36, 0.28, 0.369, 0.276, 0.208, 0.201,
        0.227, 0.252, 0.252, 0.213, 0.14, 0.066, 0.095, 0.159, 0.19, 0.18, 0.139, 0.1, 0.108,
        0.142, 0.162, 0.158, 0.135, 0.119, 0.134, 0.135, 0.135, 0.135, 0.135, 0.188, 0.302,
    ];

    #[test]
    fn wobble_in_a_fading_kick_does_not_refire() {
        assert_eq!(count_onsets_from(0.036, 0.135, &KICKS_OVER_DRONE, 0.4), 2);
    }

    #[test]
    fn baseline_rises_slowly_and_follows_a_drop_quickly() {
        let loud = (0..300).fold(0.0, |v, _| onset_baseline(v, 0.3, DT));
        assert!(loud > 0.29, "{loud}");
        let rising = (0..60).fold(0.0, |v, _| onset_baseline(v, 0.3, DT));
        assert!(rising < 0.2, "rise tau 1 s: {rising}");
        let dropped = (0..30).fold(loud, |v, _| onset_baseline(v, 0.03, DT));
        assert!(
            dropped < 0.07,
            "fall tau 0.25 s, half a second after a -20 dB drop: {dropped}"
        );
    }

    #[test]
    fn eight_kicks_per_second_still_fire() {
        let one = [0.05, 0.6, 0.45, 0.3, 0.2, 0.12, 0.08, 0.06];
        let bass: Vec<f32> = (0..16).flat_map(|_| one).collect();
        assert_eq!(count_onsets(&bass, 0.4), 16);
    }

    #[test]
    fn bass_peak_holds_then_decays() {
        assert_eq!(bass_peak(0.2, 0.6, DT), 0.6);
        let held = (0..15).fold(0.6, |p, _| bass_peak(p, 0.0, DT));
        assert!(
            (held - 0.6 * (-1.0f32).exp()).abs() < 1e-3,
            "tau 0.25 s: {held}"
        );
    }

    #[test]
    fn onset_fires_once_per_click_with_lockout() {
        let mut bass = vec![0.05; 30];
        bass.extend([0.6; 30]);
        assert_eq!(count_onsets(&bass, 0.3), 1);
        assert_eq!(onset(0.6, 0.05, 0.05, 1.0, 0.3), 1.0);
        assert_eq!(onset(0.6, 0.05, 0.05, 0.05, 0.3), 0.0);
    }

    #[test]
    fn onset_is_silent_on_silence_and_steady_tone() {
        let mut bass = vec![0.05; 30];
        bass.extend([0.6; 30]);
        assert_eq!(count_onsets(&bass, 0.0), 0);
        assert_eq!(count_onsets(&[0.5; 120], 0.3), 0);
        assert_eq!(onset(0.5, 0.5, 0.5, 1.0, 0.3), 0.0);
    }

    #[test]
    fn negative_elapsed_rearms() {
        assert_eq!(onset(0.6, 0.05, 0.05, -3.0, 0.3), 1.0);
        assert_eq!(onset(0.6, 0.05, 0.05, f32::NAN, 0.3), 1.0);
        assert_eq!(flash_allowed(-1.0), 1.0);
        assert_eq!(flash_allowed(f32::INFINITY), 1.0);
    }

    #[test]
    fn flash_limit_is_three_per_second() {
        assert_eq!(flash_allowed(0.33), 0.0);
        assert_eq!(flash_allowed(0.34), 1.0);
    }

    #[test]
    fn strike_jumps_then_decays() {
        assert_eq!(strike(0.0, 1.0, DT), 1.0);
        let after = (0..15).fold(1.0, |v, _| strike(v, 0.0, DT));
        assert!(after < 0.4 && after > 0.3, "tau 0.25 s: {after}");
    }
}
