//! Designed visual mappings, not a simulation of acoustics or traffic.
//! All state is explicit: the caller supplies the previous smoothed value.
//! No browser APIs, allocation, dependencies, or mutable global variables.
//!
//! Label discipline (studio instrument practice):
//! - Measured / Computed: analyser features arriving from the host (RMS, bands).
//! - Designed: these bounded visual ranges — artistic correspondence, not physics.
//! - The graphics loop never owns the audio clock; it only consumes mapped values.

/// Keep a number in 0..=1. Treat NaN and infinity as silence instead of poisoning a scene.
fn unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Move `previous` toward `input` using seconds, not a percentage per frame.
/// `tau_seconds` is the time to close about 63% of the remaining distance.
/// A long background-tab gap is capped at 0.1 s; missing time is not replayed.
#[unsafe(no_mangle)]
pub extern "C" fn smooth(previous: f32, input: f32, delta_seconds: f32, tau_seconds: f32) -> f32 {
    let previous = unit(previous);
    let delta = if delta_seconds.is_finite() {
        delta_seconds.clamp(0.0, 0.1)
    } else {
        0.0
    };
    let tau = if tau_seconds.is_finite() {
        tau_seconds.clamp(0.08, 0.8)
    } else {
        0.22
    };
    let weight = 1.0 - (-delta / tau).exp();
    unit(previous + (unit(input) - previous) * weight)
}

/// Below this loudest-band level every lamp is dark (Designed). Kept tiny on purpose: real
/// music measures only ~0.01–0.05 per band, and the host already zeroes bands when RMS < 0.002.
const LAMP_SILENCE: f32 = 0.002;
/// A dark lamp lights when its band reaches this share of the loudest band (Designed).
const LAMP_ON: f32 = 0.4;
/// A lit lamp stays on until its band drops below this share (Designed hysteresis).
const LAMP_OFF: f32 = 0.3;

/// Traffic-light lamps from tone bands, as a bitmask: 1 = red (bass), 2 = amber (mid),
/// 4 = green (high); several tones at once light several lamps, 0 = all dark.
/// A band counts as "playing" when it is comparable to the loudest band, so real music
/// (where every band carries some energy) does not light everything all the time.
/// Stateful but explicit: the caller supplies the previous mask. The on/off gap stops
/// flicker near the threshold. Returned as f32 to keep the scalar-only ABI.
#[unsafe(no_mangle)]
pub extern "C" fn select_lamps(previous: f32, bass: f32, mid: f32, high: f32) -> f32 {
    let bands = [unit(bass), unit(mid), unit(high)];
    let loudest = bands[0].max(bands[1]).max(bands[2]);
    if loudest < LAMP_SILENCE {
        return 0.0;
    }
    let previous = if previous.is_finite() {
        previous.round().clamp(0.0, 7.0) as u32
    } else {
        0
    };
    let mut mask = 0;
    for (i, &band) in bands.iter().enumerate() {
        let was_on = previous & (1 << i) != 0;
        let share = if was_on { LAMP_OFF } else { LAMP_ON };
        if band >= loudest * share {
            mask |= 1 << i;
        }
    }
    mask as f32
}

/// Peaks never fall below this, so near-silence is not stretched to full brightness (Designed).
const PEAK_FLOOR: f32 = 0.01;
/// Seconds for a remembered peak to fall to about 37% once the music gets quieter (Designed).
const PEAK_TAU: f32 = 5.0;

/// Peak follower for one band: jumps up to a louder input at once, then decays with
/// `PEAK_TAU` seconds. Explicit state: the caller supplies the previous peak. Like `smooth`,
/// a long background-tab gap is capped at 0.1 s; missing time is not replayed.
#[unsafe(no_mangle)]
pub extern "C" fn follow_peak(previous: f32, input: f32, delta_seconds: f32) -> f32 {
    let delta = if delta_seconds.is_finite() {
        delta_seconds.clamp(0.0, 0.1)
    } else {
        0.0
    };
    let decayed = unit(previous) * (-delta / PEAK_TAU).exp();
    unit(input).max(decayed).max(PEAK_FLOOR)
}

/// How strong a band is right now relative to its recent peak, 0..=1 (Designed).
/// Drives lamp brightness: a tone at its peak burns brightest, a fading tone dims.
#[unsafe(no_mangle)]
pub extern "C" fn relative_level(input: f32, peak: f32) -> f32 {
    unit(unit(input) / unit(peak).max(PEAK_FLOOR))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hostile_inputs_stay_finite_and_bounded() {
        let inputs = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -100.0,
            0.0,
            0.5,
            1.0,
            100.0,
        ];
        for input in inputs {
            for previous in inputs {
                for other in inputs {
                    let mask = select_lamps(previous, input, other, input);
                    assert!(mask.fract() == 0.0 && (0.0..=7.0).contains(&mask));
                    let peak = follow_peak(previous, input, other);
                    assert!((PEAK_FLOOR..=1.0).contains(&peak));
                    assert!((0.0..=1.0).contains(&relative_level(input, other)));
                }
                for delta in inputs {
                    for tau in inputs {
                        assert!((0.0..=1.0).contains(&smooth(previous, input, delta, tau)));
                    }
                }
            }
        }
    }

    #[test]
    fn lamps_are_dark_in_silence_and_one_tone_lights_one_lamp() {
        assert_eq!(select_lamps(7.0, 0.0, 0.0, 0.0), 0.0);
        assert_eq!(select_lamps(1.0, 0.001, 0.0015, 0.001), 0.0);
        // Real music measures only ~0.01–0.05 per band; that must still light lamps.
        assert_eq!(select_lamps(0.0, 0.02, 0.003, 0.015), 5.0);
        assert_eq!(select_lamps(0.0, 0.8, 0.1, 0.1), 1.0);
        assert_eq!(select_lamps(0.0, 0.1, 0.8, 0.1), 2.0);
        assert_eq!(select_lamps(0.0, 0.1, 0.1, 0.8), 4.0);
        assert_eq!(select_lamps(f32::NAN, 0.1, 0.1, 0.8), 4.0);
    }

    #[test]
    fn peak_jumps_up_decays_slowly_and_never_hits_zero() {
        // A louder input is taken at once.
        assert_eq!(follow_peak(0.02, 0.03, 0.016), 0.03);
        // Quieter input: the peak decays a little per frame, not to the input.
        let decayed = follow_peak(0.03, 0.0, 0.016);
        assert!(decayed < 0.03 && decayed > 0.029);
        // After a long silence it rests at the floor.
        let rest = (0..2000).fold(0.03, |peak, _| follow_peak(peak, 0.0, 0.1));
        assert_eq!(rest, PEAK_FLOOR);
    }

    #[test]
    fn level_is_the_share_of_the_recent_peak() {
        assert_eq!(relative_level(0.03, 0.03), 1.0);
        assert!((relative_level(0.015, 0.03) - 0.5).abs() < 1e-6);
        assert_eq!(relative_level(0.0, 0.03), 0.0);
        // Near-silence is measured against the floor, not stretched to full brightness.
        assert!((relative_level(0.002, 0.0) - 0.2).abs() < 1e-6);
    }

    #[test]
    fn simultaneous_tones_light_several_lamps() {
        // Bass + highs together → red + green, mids absent.
        assert_eq!(select_lamps(0.0, 0.7, 0.1, 0.6), 5.0);
        // All three bands comparable → all lamps.
        assert_eq!(select_lamps(0.0, 0.5, 0.5, 0.5), 7.0);
    }

    #[test]
    fn hysteresis_keeps_a_lamp_between_the_on_and_off_shares() {
        // Mid at 35% of the loudest: not enough to switch on (0.4) ...
        assert_eq!(select_lamps(1.0, 0.8, 0.28, 0.0), 1.0);
        // ... but enough to stay on once lit (0.3).
        assert_eq!(select_lamps(3.0, 0.8, 0.28, 0.0), 3.0);
        // Below the off share it goes dark.
        assert_eq!(select_lamps(3.0, 0.8, 0.2, 0.0), 1.0);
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
}
