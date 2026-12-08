//! Followers that move toward an input over time measured in seconds, not frames:
//! smoothing, the bass envelope, storm tension and the storm-intensity control.

use crate::util::{approach, seconds_or, unit};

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

/// Storm rise and calm time constants (seconds). `drive` is the song's overall intensity,
/// already smoothed over a second (cues.rs), so the storm follows loud and quiet passages
/// promptly without pumping on single hits; the fog and wind settle behind it (Designed).
pub const STORM_RISE: f32 = 0.35;
pub const STORM_CALM: f32 = 0.8;

/// Storm tension: follows `drive` with tau STORM_RISE up and STORM_CALM down. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn tension(previous: f32, drive: f32, delta_seconds: f32) -> f32 {
    let tau = if unit(drive) > unit(previous) {
        STORM_RISE
    } else {
        STORM_CALM
    };
    approach(previous, drive, delta_seconds, tau)
}

/// Scale a 0..1 value by the storm-intensity control (clamped 0.25..1.5; non-finite = 1).
/// Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn intensity(x: f32, storm: f32) -> f32 {
    unit(unit(x) * seconds_or(storm, 0.25, 1.5, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::testing::*;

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

    #[test]
    fn envelope_attacks_fast_and_releases_slowly() {
        let up = (0..6).fold(0.0, |v, _| envelope(v, 1.0, DT, 0.05, 0.6));
        assert!(up > 0.8, "attack too slow: {up}");
        let down = (0..6).fold(up, |v, _| envelope(v, 0.0, DT, 0.05, 0.6));
        assert!(down > 0.6, "release too fast: {down}");
    }

    #[test]
    fn tension_follows_the_level_promptly_and_calms_more_slowly() {
        let run = |start: f32, drive: f32, frames: u32| {
            (0..frames).fold(start, |v, _| tension(v, drive, DT))
        };
        // A third of a second reaches most of a new level; one frame is a small step.
        assert!(run(0.0, 1.0, 1) < 0.1);
        let built = run(0.0, 1.0, 20);
        assert!((0.55..0.75).contains(&built), "{built}");
        assert!(run(0.0, 1.0, 120) > 0.99);
        // Calming takes longer than building.
        assert!(
            run(1.0, 0.0, 20) > 1.0 - built + 0.1,
            "{}",
            run(1.0, 0.0, 20)
        );
        assert!(run(1.0, 0.0, 240) < 0.01);
    }

    #[test]
    fn frame_rate_invariance() {
        let env = |hz: u32| (0..hz).fold(0.0, |v, _| envelope(v, 0.8, 1.0 / hz as f32, 0.05, 0.6));
        let ten = |hz: u32| (0..hz * 3).fold(0.0, |v, _| tension(v, 0.8, 1.0 / hz as f32));
        assert!((env(30) - env(144)).abs() < 1e-4);
        assert!((ten(30) - ten(144)).abs() < 1e-4);
    }
}
