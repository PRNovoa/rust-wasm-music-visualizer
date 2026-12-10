//! Designed visual mappings for a wheat field, not a simulation of real wind or wheat.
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

/// Clamp a frame duration in seconds. A broken clock is no time at all, and a long
/// background-tab gap counts as 0.1 s so missing time is skipped, not replayed.
fn frame_seconds(delta_seconds: f32) -> f32 {
    if delta_seconds.is_finite() {
        delta_seconds.clamp(0.0, 0.1)
    } else {
        0.0
    }
}

/// Keep a finite number inside a range; anything non-finite becomes `fallback`.
fn bounded(value: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

// ---- Campo de trigo (Alejandro Blanco) ------------------------------------
// The bass is the wind, the stalks are a damped spring, the loudness makes waves
// run across the field and the highs light the ears of wheat. All ranges are
// Designed for the scene, not measurements of real wind or real wheat.

/// Largest lean of a stalk towards the wind, in radians (Designed).
pub const MAX_LEAN: f32 = 0.75;
/// A stalk may swing a little past upright when it springs back (Designed).
pub const MIN_LEAN: f32 = -0.3;
/// Fastest swing of a stalk, in radians per second (Designed).
pub const MAX_SPEED: f32 = 6.0;
/// Largest height of the waves that run across the field, in radians (Designed).
pub const MAX_RIPPLE: f32 = 0.18;
/// Glow of the ears of wheat in silence and at full highs (Designed).
pub const MIN_SUN: f32 = 0.25;
pub const MAX_SUN: f32 = 1.6;

/// Stiffness and damping of the stalks. Damping ratio 7 / (2 * sqrt(22)) = 0.75:
/// a stalk overshoots a little when the gust stops and then settles, like wheat.
const STIFFNESS: f32 = 22.0;
const DAMPING: f32 = 7.0;

/// How strongly the bass blows. The analyser's bass band reads about 0.1-0.3 in
/// ordinary music (measured in the browser), so the default multiplies it by 3.
pub const DEFAULT_STRENGTH: f32 = 3.0;
pub const MIN_STRENGTH: f32 = 0.5;
pub const MAX_STRENGTH: f32 = 5.0;

/// Bass energy (0..1) times the wind strength, to the lean the wind asks for, in radians.
/// A smoothstep curve: a quiet bass barely moves the field, a strong one bends it.
#[unsafe(no_mangle)]
pub extern "C" fn wind(bass: f32, strength: f32) -> f32 {
    let strength = bounded(strength, MIN_STRENGTH, MAX_STRENGTH, DEFAULT_STRENGTH);
    let x = unit(unit(bass) * strength);
    MAX_LEAN * x * x * (3.0 - 2.0 * x)
}

/// New angular velocity of the stalks pulled towards `target` (semi-implicit Euler).
/// Call it first, then pass its result to `lean_step`.
#[unsafe(no_mangle)]
pub extern "C" fn lean_velocity(lean: f32, velocity: f32, target: f32, delta_seconds: f32) -> f32 {
    let lean = bounded(lean, MIN_LEAN, MAX_LEAN, 0.0);
    let velocity = bounded(velocity, -MAX_SPEED, MAX_SPEED, 0.0);
    let target = bounded(target, 0.0, MAX_LEAN, 0.0);
    let acceleration = STIFFNESS * (target - lean) - DAMPING * velocity;
    bounded(
        velocity + acceleration * frame_seconds(delta_seconds),
        -MAX_SPEED,
        MAX_SPEED,
        0.0,
    )
}

/// New lean of the stalks after moving at `velocity` for one frame.
#[unsafe(no_mangle)]
pub extern "C" fn lean_step(lean: f32, velocity: f32, delta_seconds: f32) -> f32 {
    let lean = bounded(lean, MIN_LEAN, MAX_LEAN, 0.0);
    let velocity = bounded(velocity, -MAX_SPEED, MAX_SPEED, 0.0);
    bounded(
        lean + velocity * frame_seconds(delta_seconds),
        MIN_LEAN,
        MAX_LEAN,
        0.0,
    )
}

/// Loudness (RMS, 0..1) to the height of the waves that cross the field.
#[unsafe(no_mangle)]
pub extern "C" fn ripple(rms: f32) -> f32 {
    unit(rms) * MAX_RIPPLE
}

/// High-band energy (0..1) to the glow of the ears of wheat.
#[unsafe(no_mangle)]
pub extern "C" fn sunlight(high: f32) -> f32 {
    MIN_SUN + unit(high) * (MAX_SUN - MIN_SUN)
}

/// Mid-band energy sets assembly twist amplitude from 0.0 to 0.55 radians (Designed).
/// Declared correspondence: Measured mid → Designed yaw contribution in the scene.
#[unsafe(no_mangle)]
pub extern "C" fn assembly_twist(mid: f32) -> f32 {
    unit(mid) * 0.55
}

// ---- El campo como instrumento (Alejandro Blanco) --------------------------
// Three small pieces of state that turn the field into something you play:
// the wheat ripens with the energy the song has given it, your hand parts the
// wheat with a pressure that rises fast and lets go slowly, and a strong beat
// sends a gust across the field. All Designed, all bounded, all silence-safe.

/// Seconds of steady, ordinary music (RMS about 0.3) to take a sown field to ripe
/// wheat: about one long song (Designed).
pub const SECONDS_TO_RIPEN: f32 = 180.0;
/// Typical RMS of ordinary music in this analyser (measured in the browser, Designed use).
const TYPICAL_RMS: f32 = 0.3;

/// New ripeness of the wheat (0 sown, 1 ripe) after one frame of music.
/// Only energy makes it grow: silence keeps it as it is, it never goes back by
/// itself, and it slows down as it gets close to ripe (a stalk stops growing).
#[unsafe(no_mangle)]
pub extern "C" fn grow(ripeness: f32, energy: f32, delta_seconds: f32) -> f32 {
    let ripeness = unit(ripeness);
    let rate = unit(energy) / (TYPICAL_RMS * SECONDS_TO_RIPEN);
    unit(ripeness + rate * (1.0 - 0.6 * ripeness) * frame_seconds(delta_seconds))
}

/// Speed of a hand brushing the wheat (m/s) that counts as full pressure (Designed).
pub const FULL_HAND_SPEED: f32 = 3.0;
/// The hand pushes in fast and the wheat is let go slowly (seconds, Designed).
const HAND_ATTACK: f32 = 0.05;
const HAND_RELEASE: f32 = 0.6;

/// Pressure of the hand on the wheat (0..1): an attack-release envelope that follows
/// how fast the pointer moves over the field. A still hand slowly lets the wheat go.
#[unsafe(no_mangle)]
pub extern "C" fn hand_pressure(previous: f32, speed: f32, delta_seconds: f32) -> f32 {
    let previous = unit(previous);
    let target = unit(bounded(speed, 0.0, 1000.0, 0.0) / FULL_HAND_SPEED);
    let tau = if target > previous {
        HAND_ATTACK
    } else {
        HAND_RELEASE
    };
    let weight = 1.0 - (-frame_seconds(delta_seconds) / tau).exp();
    unit(previous + (target - previous) * weight)
}

/// Weakest and strongest gust a beat can send across the field (Designed).
pub const MIN_GUST: f32 = 0.25;
pub const MAX_GUST: f32 = 0.9;

/// Strength of the gust a detected beat sends across the field, from the bass at
/// that moment. A beat on a quiet bass sends nothing; a loud one, a strong gust.
/// The curve is a square root: even a modest beat is visible.
#[unsafe(no_mangle)]
pub extern "C" fn gust(bass: f32) -> f32 {
    let bass = unit(bass);
    if bass < 0.02 {
        return 0.0;
    }
    MIN_GUST + (MAX_GUST - MIN_GUST) * bass.sqrt()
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
            assert!((0.0..=MAX_LEAN).contains(&wind(input, input)));
            assert!((0.0..=MAX_RIPPLE).contains(&ripple(input)));
            assert!((MIN_SUN..=MAX_SUN).contains(&sunlight(input)));
            assert!((0.0..=0.55).contains(&assembly_twist(input)));
            for previous in inputs {
                for delta in inputs {
                    for tau in inputs {
                        assert!((0.0..=1.0).contains(&smooth(previous, input, delta, tau)));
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

    // ---- Campo de trigo: viento, muelle de las espigas, olas y luz ----

    #[test]
    fn wind_is_silent_at_zero_gentle_at_low_and_bounded() {
        assert_eq!(wind(0.0, 1.0), 0.0);
        assert!(
            wind(0.2, 1.0) < 0.2 * MAX_LEAN,
            "low bass must bend less than a straight line"
        );
        assert!(
            wind(0.8, 1.0) > 0.8 * MAX_LEAN,
            "strong bass must bend more than a straight line"
        );
        assert_eq!(wind(1.0, 1.0), MAX_LEAN);
        let mut previous = wind(0.0, 1.0);
        for step in 1..=100 {
            let next = wind(step as f32 / 100.0, 1.0);
            assert!(next >= previous, "more bass never bends less");
            previous = next;
        }
    }

    #[test]
    fn wind_strength_makes_ordinary_bass_visible_and_is_clamped() {
        // Measured in the browser: the bass band of ordinary music reads about 0.1-0.3.
        assert!(
            wind(0.13, 1.0) < 0.05,
            "at strength 1 a real bass barely moves the field"
        );
        assert!(
            wind(0.13, DEFAULT_STRENGTH) > 0.2,
            "the default strength makes it visible"
        );
        assert_eq!(wind(0.13, 100.0), wind(0.13, MAX_STRENGTH));
        assert_eq!(wind(0.13, 0.0), wind(0.13, MIN_STRENGTH));
        assert_eq!(wind(0.13, f32::NAN), wind(0.13, DEFAULT_STRENGTH));
        assert_eq!(
            wind(0.0, MAX_STRENGTH),
            0.0,
            "silence stays silent at any strength"
        );
        assert!(wind(1.0, MAX_STRENGTH) <= MAX_LEAN);
    }

    fn settle(start: f32, target: f32, hz: u32, seconds: f32) -> f32 {
        let delta = 1.0 / hz as f32;
        let steps = (seconds * hz as f32) as u32;
        let (mut lean, mut velocity) = (start, 0.0);
        for _ in 0..steps {
            velocity = lean_velocity(lean, velocity, target, delta);
            lean = lean_step(lean, velocity, delta);
        }
        lean
    }

    #[test]
    fn stalks_return_to_rest_after_the_music_stops() {
        assert!(settle(0.7, 0.0, 60, 3.0).abs() < 0.01);
    }

    #[test]
    fn stalks_reach_the_wind_target_and_do_not_explode() {
        let lean = settle(0.0, 0.5, 60, 3.0);
        assert!((lean - 0.5).abs() < 0.01);
        assert!((settle(0.0, 0.5, 30, 3.0) - settle(0.0, 0.5, 144, 3.0)).abs() < 0.02);
    }

    #[test]
    fn spring_survives_hostile_inputs_and_long_stalls() {
        let hostile = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -100.0,
            0.0,
            0.3,
            100.0,
        ];
        for a in hostile {
            for b in hostile {
                for c in hostile {
                    for d in hostile {
                        let v = lean_velocity(a, b, c, d);
                        assert!(v.is_finite() && v.abs() <= MAX_SPEED);
                        let l = lean_step(a, b, d);
                        assert!(l.is_finite() && (MIN_LEAN..=MAX_LEAN).contains(&l));
                    }
                }
            }
        }
        // A background tab must not throw the stalks: one long frame counts as 0.1 s.
        assert_eq!(
            lean_velocity(0.0, 0.0, 0.5, 5.0),
            lean_velocity(0.0, 0.0, 0.5, 0.1)
        );
        // A broken clock changes nothing.
        assert_eq!(lean_step(0.4, 2.0, f32::NAN), 0.4);
    }

    #[test]
    fn ripple_and_sunlight_are_bounded_and_rest_in_silence() {
        assert_eq!(ripple(0.0), 0.0);
        assert_eq!(ripple(f32::NAN), 0.0);
        assert_eq!(ripple(1.0), MAX_RIPPLE);
        assert_eq!(sunlight(0.0), MIN_SUN);
        assert_eq!(sunlight(1.0), MAX_SUN);
        assert_eq!(sunlight(f32::INFINITY), MIN_SUN);
    }

    // ---- El campo como instrumento ----

    #[test]
    fn instrument_maps_stay_bounded_with_hostile_inputs() {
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
        for a in inputs {
            assert!((MIN_GUST..=MAX_GUST).contains(&gust(a)) || gust(a) == 0.0);
            for b in inputs {
                for d in inputs {
                    assert!((0.0..=1.0).contains(&grow(a, b, d)));
                    assert!((0.0..=1.0).contains(&hand_pressure(a, b, d)));
                }
            }
        }
    }

    #[test]
    fn silence_does_not_grow_the_wheat_nor_send_gusts() {
        assert_eq!(grow(0.3, 0.0, 0.016), 0.3);
        assert_eq!(grow(0.3, f32::NAN, 0.016), 0.3);
        assert_eq!(gust(0.0), 0.0);
        assert_eq!(gust(f32::NAN), 0.0);
    }

    #[test]
    fn one_long_song_ripens_a_sown_field() {
        // 180 s at 60 frames per second of ordinary music (RMS 0.3).
        let ripe = (0..180 * 60).fold(0.0, |r, _| grow(r, TYPICAL_RMS, 1.0 / 60.0));
        assert!(
            ripe > 0.75 && ripe <= 1.0,
            "ripeness after one song: {ripe}"
        );
        // Louder music ripens it faster, and it never goes back.
        assert!(grow(0.2, 0.9, 0.1) > grow(0.2, 0.3, 0.1));
        assert!(grow(0.5, 0.0, 0.1) >= 0.5);
    }

    #[test]
    fn the_hand_pushes_fast_and_lets_go_slowly() {
        let pressed = hand_pressure(0.0, FULL_HAND_SPEED, 0.05);
        assert!(pressed > 0.6, "attack: {pressed}");
        let released = hand_pressure(1.0, 0.0, 0.05);
        assert!(released > 0.9, "release is slow: {released}");
        assert_eq!(hand_pressure(0.0, 0.0, 0.016), 0.0);
    }

    #[test]
    fn louder_beats_send_stronger_gusts() {
        assert!(gust(0.9) > gust(0.2));
        assert!(gust(0.2) >= MIN_GUST);
        assert!(gust(1.0) <= MAX_GUST);
    }
}
