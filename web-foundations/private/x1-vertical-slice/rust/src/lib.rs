//! Night Sanctuary kernel: envelopes, a bass onset detector, a slow storm-tension
//! simulation and designed visual mappings. Not a model of acoustics or weather.
//! All state is explicit: the caller supplies the previous smoothed value.
//! No browser APIs, allocation, dependencies, or mutable global variables.

/// Keep a number in 0..=1. Treat NaN and infinity as silence instead of poisoning a scene.
fn unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Seconds of frame time, capped at 0.1 s so a background-tab gap is not replayed.
fn frame(delta_seconds: f32) -> f32 {
    if delta_seconds.is_finite() {
        delta_seconds.clamp(0.0, 0.1)
    } else {
        0.0
    }
}

/// Time since an event; negative (media time jumped back) or non-finite means "long ago".
fn elapsed(seconds: f32) -> f32 {
    if seconds.is_finite() && seconds >= 0.0 {
        seconds
    } else {
        f32::INFINITY
    }
}

/// Exponential approach in seconds; `tau` is the time to close about 63% of the gap.
fn approach(previous: f32, input: f32, delta_seconds: f32, tau: f32) -> f32 {
    let previous = unit(previous);
    let weight = 1.0 - (-frame(delta_seconds) / tau).exp();
    unit(previous + (unit(input) - previous) * weight)
}

fn seconds_or(value: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

/// Move `previous` toward `input` using seconds, not a percentage per frame.
/// `tau_seconds` is clamped to 0.08..0.8 s. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn smooth(previous: f32, input: f32, delta_seconds: f32, tau_seconds: f32) -> f32 {
    approach(
        previous,
        input,
        delta_seconds,
        seconds_or(tau_seconds, 0.08, 0.8, 0.22),
    )
}

/// Fast-attack, slow-release follower. Attack 0.01..0.5 s, release 0.05..3 s. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn envelope(
    previous: f32,
    input: f32,
    delta_seconds: f32,
    attack_seconds: f32,
    release_seconds: f32,
) -> f32 {
    let tau = if unit(input) > unit(previous) {
        seconds_or(attack_seconds, 0.01, 0.5, 0.05)
    } else {
        seconds_or(release_seconds, 0.05, 3.0, 0.6)
    };
    approach(previous, input, delta_seconds, tau)
}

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

/// Storm tension: a slow simulation that builds toward `drive` with tau 12 s and
/// calms with tau 6 s, so it follows the song's build rather than single hits. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn tension(previous: f32, drive: f32, delta_seconds: f32) -> f32 {
    let tau = if unit(drive) > unit(previous) {
        12.0
    } else {
        6.0
    };
    approach(previous, drive, delta_seconds, tau)
}

/// Scale a 0..1 value by the storm-intensity control (clamped 0.25..1.5; non-finite = 1).
/// Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn intensity(x: f32, storm: f32) -> f32 {
    unit(unit(x) * seconds_or(storm, 0.25, 1.5, 1.0))
}

/// Cloth billow from bass envelope, strike and tension (Designed). Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn cloth(bass_env: f32, strike: f32, tension: f32) -> f32 {
    unit(0.55 * unit(bass_env) + 0.3 * unit(strike) + 0.25 * unit(tension))
}

pub const LIFT_MIN: f32 = 0.0;
pub const LIFT_MAX: f32 = 0.3;

/// Titania's extra lift in metres from the bass envelope (Designed). Output 0..0.3.
#[unsafe(no_mangle)]
pub extern "C" fn lift(bass_env: f32) -> f32 {
    LIFT_MIN + (LIFT_MAX - LIFT_MIN) * unit(bass_env)
}

pub const GLOW_MIN: f32 = 0.15;
pub const GLOW_MAX: f32 = 1.6;

/// Warm choir glow; `mid^0.7` lifts quiet passages so the choir reads early (Designed).
/// Output 0.15..1.6 light intensity.
#[unsafe(no_mangle)]
pub extern "C" fn glow(mid: f32) -> f32 {
    GLOW_MIN + (GLOW_MAX - GLOW_MIN) * unit(mid).powf(0.7)
}

/// Firefly brightness and spread from high-band energy (Designed). Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn fireflies(high: f32) -> f32 {
    unit(high)
}

pub const FOG_MIN: f32 = 0.02;
pub const FOG_MAX: f32 = 0.065;

/// FogExp2 density from storm tension (Designed). Output 0.02..0.065.
#[unsafe(no_mangle)]
pub extern "C" fn fog_density(tension: f32) -> f32 {
    FOG_MIN + (FOG_MAX - FOG_MIN) * unit(tension)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOSTILE: [f32; 8] = [
        f32::NAN,
        f32::INFINITY,
        f32::NEG_INFINITY,
        -100.0,
        0.0,
        0.5,
        1.0,
        100.0,
    ];

    fn within(value: f32, min: f32, max: f32) -> bool {
        value.is_finite() && (min..=max).contains(&value)
    }

    #[test]
    fn hostile_inputs_stay_finite_and_bounded() {
        for a in HOSTILE {
            assert!(within(lift(a), LIFT_MIN, LIFT_MAX));
            assert!(within(glow(a), GLOW_MIN, GLOW_MAX));
            assert!(within(fireflies(a), 0.0, 1.0));
            assert!(within(fog_density(a), FOG_MIN, FOG_MAX));
            assert!([0.0, 1.0].contains(&flash_allowed(a)));
            for b in HOSTILE {
                assert!(within(intensity(a, b), 0.0, 1.0));
                for c in HOSTILE {
                    assert!(within(onset_baseline(a, b, c), 0.0, 1.0));
                    assert!(within(bass_peak(a, b, c), 0.0, 1.0));
                    assert!(within(strike(a, b, c), 0.0, 1.0));
                    assert!(within(tension(a, b, c), 0.0, 1.0));
                    assert!(within(cloth(a, b, c), 0.0, 1.0));
                    for d in HOSTILE {
                        assert!(within(smooth(a, b, c, d), 0.0, 1.0));
                        for e in HOSTILE {
                            assert!(within(envelope(a, b, c, d, e), 0.0, 1.0));
                            assert!([0.0, 1.0].contains(&onset(a, b, c, d, e)));
                        }
                    }
                }
            }
        }
    }

    fn replay(hz: u32) -> f32 {
        (0..hz).fold(0.0, |previous, _| {
            smooth(previous, 0.8, 1.0 / hz as f32, 0.22)
        })
    }

    #[test]
    fn same_duration_matches_across_refresh_rates() {
        assert!((replay(30) - replay(144)).abs() < 1e-5);
        assert_eq!(replay(60), replay(60));
    }

    #[test]
    fn silence_and_zero_time_are_stable() {
        assert_eq!(smooth(0.0, 0.0, 0.016, 0.22), 0.0);
        assert_eq!(smooth(0.4, 1.0, 0.0, 0.22), 0.4);
        assert_eq!(smooth(0.4, 1.0, f32::NAN, 0.22), 0.4);
    }

    #[test]
    fn smoothing_never_overshoots_and_channels_are_independent() {
        let first = smooth(0.0, 1.0, 0.016, 0.22);
        let second = smooth(first, 1.0, 0.016, 0.22);
        assert!(first > 0.0 && second > first && second < 1.0);
        assert_eq!(smooth(0.0, 0.0, 0.016, 0.22), 0.0);
        assert_eq!(first, smooth(0.0, 1.0, 0.016, 0.22));
        assert!(smooth(second, 0.0, 0.016, 0.22) < second);
    }

    const DT: f32 = 1.0 / 60.0;

    #[test]
    fn envelope_attacks_fast_and_releases_slowly() {
        let up = (0..6).fold(0.0, |v, _| envelope(v, 1.0, DT, 0.05, 0.6));
        assert!(up > 0.8, "attack too slow: {up}");
        let down = (0..6).fold(up, |v, _| envelope(v, 0.0, DT, 0.05, 0.6));
        assert!(down > 0.6, "release too fast: {down}");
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

    #[test]
    fn tension_rises_slowly_and_decays() {
        let run = |start: f32, drive: f32, seconds: u32| {
            (0..seconds * 60).fold(start, |v, _| tension(v, drive, DT))
        };
        assert!(run(0.0, 1.0, 1) < 0.1);
        let built = run(0.0, 1.0, 12);
        assert!(built > 0.55, "{built}");
        assert!(run(built, 0.0, 6) < 0.4);
    }

    #[test]
    fn frame_rate_invariance() {
        let env = |hz: u32| (0..hz).fold(0.0, |v, _| envelope(v, 0.8, 1.0 / hz as f32, 0.05, 0.6));
        let ten = |hz: u32| (0..hz * 3).fold(0.0, |v, _| tension(v, 0.8, 1.0 / hz as f32));
        assert!((env(30) - env(144)).abs() < 1e-4);
        assert!((ten(30) - ten(144)).abs() < 1e-4);
    }

    #[test]
    fn mappings_hit_documented_ends() {
        assert_eq!(glow(0.0), GLOW_MIN);
        assert!((glow(1.0) - GLOW_MAX).abs() < 1e-6);
        assert!(glow(0.25) > 0.15 + 1.45 * 0.25, "mid^0.7 lifts quiet choir");
        assert_eq!(fog_density(0.0), FOG_MIN);
        assert!((fog_density(1.0) - FOG_MAX).abs() < 1e-6);
        assert!((lift(1.0) - LIFT_MAX).abs() < 1e-6);
        assert_eq!(cloth(1.0, 1.0, 1.0), 1.0);
        assert_eq!(intensity(0.8, 0.1), intensity(0.8, 0.25));
        assert_eq!(intensity(0.5, f32::NAN), 0.5);
    }
}
