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

/// Slow running average of bass (tau 1 s) that the onset threshold adapts to. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn onset_baseline(previous: f32, bass: f32, delta_seconds: f32) -> f32 {
    approach(previous, bass, delta_seconds, 1.0)
}

/// Quietest RMS that can still count as a strike; below it is silence.
pub const ONSET_MIN_RMS: f32 = 0.005;
/// Bass must exceed `baseline * ONSET_RATIO + ONSET_MARGIN`.
pub const ONSET_RATIO: f32 = 1.35;
pub const ONSET_MARGIN: f32 = 0.02;
/// Bass must rise at least this much since the previous frame.
pub const ONSET_RISE: f32 = 0.015;
/// Lockout after a detection, in seconds. 0.1 s keeps 8 strikes/s detectable on a 60 Hz
/// frame grid, where a 0.125 s period lands 7 or 8 frames (0.117 or 0.133 s) apart.
pub const ONSET_LOCKOUT: f32 = 0.1;

/// Bass onset rule: loud enough, above the adaptive baseline, rising, and outside the
/// lockout. Returns exactly 0.0 or 1.0.
#[unsafe(no_mangle)]
pub extern "C" fn onset(
    bass: f32,
    previous_bass: f32,
    baseline: f32,
    since_last_seconds: f32,
    rms: f32,
) -> f32 {
    let bass = unit(bass);
    let fires = unit(rms) >= ONSET_MIN_RMS
        && bass > unit(baseline) * ONSET_RATIO + ONSET_MARGIN
        && bass - unit(previous_bass) > ONSET_RISE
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
        let (mut baseline, mut previous, mut since, mut fired) = (bass[0], bass[0], 10.0, 0);
        for &b in bass {
            if onset(b, previous, baseline, since, rms) == 1.0 {
                fired += 1;
                since = 0.0;
            }
            baseline = onset_baseline(baseline, b, DT);
            previous = b;
            since += DT;
        }
        fired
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
