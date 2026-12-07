//! Resonant Garden kernel: designed visual mappings, not a physical simulation of plants.
//! All state is explicit: the caller passes the previous position and velocity of a stem.
//! No browser APIs, allocation, dependencies, or mutable global variables.
//!
//! `unit` and `smooth` come from the course host (Tidal Orrery, X1). The bend curve and
//! the spring are this project's own.

use core::f32::consts::TAU;

/// A stem's normalized bend stays inside this range. Targets are 0..=1 and an
/// under-damped spring starting at rest overshoots a step by less than 100%.
const POSITION_LIMIT: f32 = 2.0;
/// Bend units per second. Above the fastest motion the clamped parameters allow.
const VELOCITY_LIMIT: f32 = 128.0;
/// Longest step integrated at once; a stalled tab is not replayed as one jump.
const MAX_DELTA_SECONDS: f32 = 0.1;
const MIN_FREQUENCY_HZ: f32 = 0.2;
const MAX_FREQUENCY_HZ: f32 = 8.0;
const DEFAULT_FREQUENCY_HZ: f32 = 1.0;
/// Below 1 so the spring is always under-damped and one formula covers every case.
const MIN_DAMPING_RATIO: f32 = 0.05;
const MAX_DAMPING_RATIO: f32 = 0.95;
const DEFAULT_DAMPING_RATIO: f32 = 0.25;
/// Designed: lifts quiet passages so they still move a stem.
const BEND_CURVE_EXPONENT: f32 = 0.6;

/// Keep a number in 0..=1. Treat NaN and infinity as silence instead of poisoning a scene.
fn unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Clamp a finite value to a range; replace NaN and infinity with `fallback`.
fn bounded(value: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

/// Move `previous` toward `input` using seconds, not a percentage per frame.
/// `tau_seconds` is the time to close about 63% of the remaining distance.
/// A long background-tab gap is capped at 0.1 s; missing time is not replayed.
#[unsafe(no_mangle)]
pub extern "C" fn smooth(previous: f32, input: f32, delta_seconds: f32, tau_seconds: f32) -> f32 {
    let previous = unit(previous);
    let delta = bounded(delta_seconds, 0.0, MAX_DELTA_SECONDS, 0.0);
    let tau = bounded(tau_seconds, 0.08, 0.8, 0.22);
    let weight = 1.0 - (-delta / tau).exp();
    unit(previous + (unit(input) - previous) * weight)
}

/// Turn a feature in 0..=1 into the bend a stem is pushed toward, also 0..=1.
#[unsafe(no_mangle)]
pub extern "C" fn bend_target(energy: f32) -> f32 {
    unit(energy).powf(BEND_CURVE_EXPONENT)
}

/// One step of a damped spring pulled toward `target`; returns (position, velocity).
///
/// Uses the exact solution of the under-damped oscillator over the whole step, so the
/// result depends on elapsed seconds and not on how many frames the time was split into.
/// With `y = position - target`, `w0 = 2*pi*frequency`, `a = damping * w0` and
/// `wd = w0 * sqrt(1 - damping^2)`:
///
/// ```text
/// y(t) = e^(-a*t) * (y0*cos(wd*t) + b*sin(wd*t)),  b = (v0 + a*y0) / wd
/// v(t) = e^(-a*t) * (v0*cos(wd*t) - (wd*y0 + a*b)*sin(wd*t))
/// ```
fn spring_step(
    position: f32,
    velocity: f32,
    target: f32,
    delta_seconds: f32,
    frequency_hz: f32,
    damping_ratio: f32,
) -> (f32, f32) {
    let position = bounded(position, -POSITION_LIMIT, POSITION_LIMIT, 0.0);
    let velocity = bounded(velocity, -VELOCITY_LIMIT, VELOCITY_LIMIT, 0.0);
    let delta = bounded(delta_seconds, 0.0, MAX_DELTA_SECONDS, 0.0);
    if delta == 0.0 {
        // No time has passed: return the state untouched, with no rounding.
        return (position, velocity);
    }
    let target = unit(target);
    let frequency = bounded(
        frequency_hz,
        MIN_FREQUENCY_HZ,
        MAX_FREQUENCY_HZ,
        DEFAULT_FREQUENCY_HZ,
    );
    let damping = bounded(
        damping_ratio,
        MIN_DAMPING_RATIO,
        MAX_DAMPING_RATIO,
        DEFAULT_DAMPING_RATIO,
    );

    let natural = TAU * frequency;
    let decay = damping * natural;
    let damped = natural * (1.0 - damping * damping).sqrt();
    let offset = position - target;
    let quadrature = (velocity + decay * offset) / damped;
    let envelope = (-decay * delta).exp();
    let (sin, cos) = (damped * delta).sin_cos();

    let next_offset = envelope * (offset * cos + quadrature * sin);
    let next_velocity = envelope * (velocity * cos - (damped * offset + decay * quadrature) * sin);
    (
        (target + next_offset).clamp(-POSITION_LIMIT, POSITION_LIMIT),
        next_velocity.clamp(-VELOCITY_LIMIT, VELOCITY_LIMIT),
    )
}

/// Position of a stem after `delta_seconds`, in -2..=2.
#[unsafe(no_mangle)]
pub extern "C" fn spring_position(
    position: f32,
    velocity: f32,
    target: f32,
    delta_seconds: f32,
    frequency_hz: f32,
    damping_ratio: f32,
) -> f32 {
    spring_step(
        position,
        velocity,
        target,
        delta_seconds,
        frequency_hz,
        damping_ratio,
    )
    .0
}

/// Velocity of a stem after `delta_seconds`, in -128..=128 bend units per second.
#[unsafe(no_mangle)]
pub extern "C" fn spring_velocity(
    position: f32,
    velocity: f32,
    target: f32,
    delta_seconds: f32,
    frequency_hz: f32,
    damping_ratio: f32,
) -> f32 {
    spring_step(
        position,
        velocity,
        target,
        delta_seconds,
        frequency_hz,
        damping_ratio,
    )
    .1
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

    /// Step a spring `hz` times per second for `seconds` toward a constant target.
    fn replay(
        hz: u32,
        seconds: u32,
        start: (f32, f32),
        target: f32,
        frequency: f32,
        damping: f32,
    ) -> (f32, f32) {
        let delta = 1.0 / hz as f32;
        (0..hz * seconds).fold(start, |(position, velocity), _| {
            spring_step(position, velocity, target, delta, frequency, damping)
        })
    }

    #[test]
    fn smoothing_is_bounded_and_uses_seconds() {
        for input in HOSTILE {
            for previous in HOSTILE {
                for delta in HOSTILE {
                    for tau in HOSTILE {
                        assert!((0.0..=1.0).contains(&smooth(previous, input, delta, tau)));
                    }
                }
            }
        }
        let at = |hz: u32| (0..hz).fold(0.0, |value, _| smooth(value, 0.8, 1.0 / hz as f32, 0.22));
        assert!((at(30) - at(144)).abs() < 1e-5);
        assert_eq!(smooth(0.0, 0.0, 0.016, 0.22), 0.0);
        assert_eq!(smooth(0.4, 1.0, 0.0, 0.22), 0.4);
        assert_eq!(smooth(0.4, 1.0, f32::NAN, 0.22), 0.4);
    }

    #[test]
    fn bend_target_is_a_bounded_rising_curve() {
        assert_eq!(bend_target(0.0), 0.0);
        assert_eq!(bend_target(1.0), 1.0);
        let mut previous = 0.0;
        for step in 1..=100 {
            let value = bend_target(step as f32 / 100.0);
            assert!(value > previous, "must rise at step {step}");
            previous = value;
        }
        // Quiet input is lifted above a straight line so it still moves a stem.
        assert!(bend_target(0.1) > 0.1);
    }

    #[test]
    fn bend_target_treats_hostile_input_as_silence_or_full() {
        for input in HOSTILE {
            assert!((0.0..=1.0).contains(&bend_target(input)));
        }
        assert_eq!(bend_target(f32::NAN), 0.0);
        assert_eq!(bend_target(f32::INFINITY), 0.0);
        assert_eq!(bend_target(-100.0), 0.0);
        assert_eq!(bend_target(100.0), 1.0);
    }

    #[test]
    fn spring_stays_finite_and_bounded_for_hostile_inputs() {
        for position in HOSTILE {
            for velocity in HOSTILE {
                for target in HOSTILE {
                    for delta in HOSTILE {
                        for frequency in HOSTILE {
                            for damping in HOSTILE {
                                let next = spring_position(
                                    position, velocity, target, delta, frequency, damping,
                                );
                                let speed = spring_velocity(
                                    position, velocity, target, delta, frequency, damping,
                                );
                                assert!((-POSITION_LIMIT..=POSITION_LIMIT).contains(&next));
                                assert!((-VELOCITY_LIMIT..=VELOCITY_LIMIT).contains(&speed));
                            }
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn silence_at_rest_stays_exactly_at_rest() {
        for hz in [30, 60, 144] {
            assert_eq!(replay(hz, 2, (0.0, 0.0), 0.0, 0.8, 0.25), (0.0, 0.0));
        }
    }

    #[test]
    fn silence_brings_a_bent_stem_back_to_rest() {
        let (position, velocity) = replay(60, 10, (1.0, 0.0), 0.0, 1.0, 0.25);
        assert!(position.abs() < 1e-3, "position {position}");
        assert!(velocity.abs() < 1e-2, "velocity {velocity}");
    }

    #[test]
    fn zero_or_invalid_time_changes_nothing() {
        for delta in [0.0, -1.0, f32::NAN, f32::INFINITY] {
            assert_eq!(spring_position(0.4, 0.3, 1.0, delta, 1.0, 0.25), 0.4);
            assert_eq!(spring_velocity(0.4, 0.3, 1.0, delta, 1.0, 0.25), 0.3);
        }
    }

    #[test]
    fn same_second_matches_across_refresh_rates() {
        let slow = replay(30, 1, (0.0, 0.0), 0.8, 1.6, 0.25);
        let fast = replay(144, 1, (0.0, 0.0), 0.8, 1.6, 0.25);
        assert!((slow.0 - fast.0).abs() < 1e-4, "{slow:?} vs {fast:?}");
        assert!((slow.1 - fast.1).abs() < 1e-3, "{slow:?} vs {fast:?}");
        assert_eq!(
            replay(60, 1, (0.0, 0.0), 0.8, 1.6, 0.25),
            replay(60, 1, (0.0, 0.0), 0.8, 1.6, 0.25)
        );
    }

    #[test]
    fn a_long_stall_is_capped_not_replayed() {
        let capped = spring_step(1.0, 0.0, 0.0, MAX_DELTA_SECONDS, 1.0, 0.25);
        assert_eq!(spring_step(1.0, 0.0, 0.0, 5.0, 1.0, 0.25), capped);
    }

    #[test]
    fn the_stem_overshoots_then_settles_on_the_target() {
        let mut state = (0.0, 0.0);
        let mut peak: f32 = 0.0;
        for _ in 0..600 {
            state = spring_step(state.0, state.1, 1.0, 1.0 / 60.0, 1.0, 0.2);
            peak = peak.max(state.0);
        }
        assert!(
            peak > 1.05,
            "an under-damped spring passes its target: {peak}"
        );
        assert!(peak < POSITION_LIMIT);
        assert!(
            (state.0 - 1.0).abs() < 1e-3,
            "settles on the target: {state:?}"
        );
    }

    #[test]
    fn a_slower_stem_keeps_swaying_longer() {
        // Remaining swing after one second of silence, as a share of the starting bend.
        let remaining = |frequency: f32| {
            let (position, velocity) = replay(60, 1, (1.0, 0.0), 0.0, frequency, 0.25);
            let omega = TAU * frequency;
            (position * position + (velocity / omega).powi(2)).sqrt()
        };
        assert!(remaining(0.8) > 4.0 * remaining(3.0));
    }

    #[test]
    fn more_damping_settles_sooner() {
        // Remaining swing after two seconds of silence, for a loose and a tight spring.
        let remaining = |damping: f32| {
            let (position, velocity) = replay(60, 2, (1.0, 0.0), 0.0, 1.0, damping);
            (position * position + (velocity / TAU).powi(2)).sqrt()
        };
        assert!(remaining(0.15) > 10.0 * remaining(0.9));
    }
}
