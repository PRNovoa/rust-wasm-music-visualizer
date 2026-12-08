//! The camera: one continuous composed shot that follows the song's slow storm arc. Calm
//! passages move in close, sustained builds widen the frame and lift it a little, storm peaks
//! hold a wide, steady view; a slow front-side arc with brief stillness at each end keeps it
//! alive. It ignores single onsets (it only hears the slow storm tension) and advances on media
//! time, so pause freezes it and a seek or loop wrap never teleports it. The viewer's nudge
//! inside a window is eased back by a critically damped spring on release (wall-clock time).
//! JS forwards pointer deltas and the tension and copies the position and target into Three.js.

use crate::util::{frame, unit};
use std::f32::consts::PI;

/// The composed shot (metres): camera direction from the target, and the point it looks at.
pub const SHOT: [f32; 3] = [-2.6, 2.4, 7.2];
pub const TARGET: [f32; 3] = [0.0, 1.9, 0.0];
/// Distance from the target at calm, build and storm tension (Designed starting points).
pub const CALM_DISTANCE: f32 = 6.0;
pub const BUILD_DISTANCE: f32 = 7.2;
pub const STORM_DISTANCE: f32 = 8.5;
/// Storm tension at the build and at the storm frame. Real songs peak at 0.39 (Thais) and 0.56
/// (WALT) with their pre-scan (tools/offline/prescan.mjs), so the storm frame is reachable.
pub const BUILD_TENSION: f32 = 0.25;
pub const STORM_TENSION: f32 = 0.5;
/// The storm frame looks from a little higher (polar radians) to show more forest.
pub const STORM_LIFT: f32 = 0.08;
/// How fast the composition follows the tension (1/s, critically damped: no overshoot).
pub const MOOD_RATE: f32 = 0.5;
/// The arc: azimuth either side of the shot, one there-and-back in ARC_SECONDS of media time,
/// still for ARC_HOLD of each half at its ends.
pub const ARC: f32 = 0.16;
pub const ARC_SECONDS: f32 = 90.0;
pub const ARC_HOLD: f32 = 0.2;
/// Nudge window: azimuth either side, polar up (negative) and down, distance in metres.
pub const NUDGE_AZIMUTH: f32 = 0.5;
pub const NUDGE_POLAR_UP: f32 = 0.35;
/// Lowest polar angle allowed (just above the ground line seen from the shot).
pub const POLAR_MAX: f32 = 1.52;
pub const DISTANCE_MIN: f32 = 5.0;
pub const DISTANCE_MAX: f32 = 9.0;
/// Spring rate (1/s): critically damped, back within 1 % in under 3 s.
pub const SPRING: f32 = 2.4;
/// Portrait screens (aspect below NARROW) step back to fit Titania.
pub const NARROW: f32 = 0.9;
pub const PULL_BACK: f32 = 1.35;

/// Output order: position x, y, z, then target x, y, z.
pub const CAMERA_LEN: usize = 6;

/// One exact step of a critically damped spring pulling `x` (velocity `v`) toward `goal`:
/// the same path at any frame rate, and no overshoot from rest.
fn spring(x: f32, v: f32, goal: f32, rate: f32, dt: f32) -> (f32, f32) {
    let decay = (-rate * dt).exp();
    let (e, k) = (x - goal, v + rate * (x - goal));
    (goal + (e + k * dt) * decay, (v - rate * k * dt) * decay)
}

/// Distance for a composition level 0..1 (piecewise linear through calm, build and storm).
fn distance(mood: f32) -> f32 {
    let build = BUILD_TENSION / STORM_TENSION;
    if mood < build {
        CALM_DISTANCE + (BUILD_DISTANCE - CALM_DISTANCE) * mood / build
    } else {
        BUILD_DISTANCE + (STORM_DISTANCE - BUILD_DISTANCE) * (mood - build) / (1.0 - build)
    }
}

/// The arc's position -1..1 at `phase` 0..1: eased swings with a still hold at each end.
fn arc(phase: f32) -> f32 {
    let half = 2.0 * (phase - phase.floor());
    let (along, sign) = if half < 1.0 {
        (half, 1.0)
    } else {
        (half - 1.0, -1.0)
    };
    let x = ((along - ARC_HOLD / 2.0) / (1.0 - ARC_HOLD)).clamp(0.0, 1.0);
    // Cosine ease from one end to the other; the clamp holds it still at both ends.
    sign * -(PI * x).cos()
}

/// The composed shot as azimuth, polar angle and distance around TARGET.
fn shot() -> [f32; 3] {
    let d = [
        SHOT[0] - TARGET[0],
        SHOT[1] - TARGET[1],
        SHOT[2] - TARGET[2],
    ];
    let r = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    [d[0].atan2(d[2]), (d[1] / r).acos(), r]
}

/// Nudge offsets (azimuth, polar, distance) and their spring velocities, the composition
/// level following the tension and its velocity, the arc's phase and the last media time.
pub struct Camera {
    offset: [f32; 3],
    velocity: [f32; 3],
    mood: f32,
    mood_velocity: f32,
    phase: f32,
    last_time: f64,
    output: [f32; CAMERA_LEN],
}

impl Default for Camera {
    fn default() -> Self {
        Self::new()
    }
}

impl Camera {
    pub fn new() -> Self {
        Camera {
            offset: [0.0; 3],
            velocity: [0.0; 3],
            mood: 0.0,
            mood_velocity: 0.0,
            // Start still at one end of the arc, on the composed side.
            phase: 0.0,
            last_time: f64::NAN,
            output: [0.0; CAMERA_LEN],
        }
    }

    /// One frame. `time` is media time (drives the arc and the composition), `delta` the raw
    /// frame interval (eases the nudge back), `nudge` the pointer movement since the last frame
    /// (azimuth and polar radians, distance metres), `held` whether the pointer is down,
    /// `tension` the signal's storm tension 0..1.
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        time: f64,
        delta: f32,
        nudge: [f32; 3],
        held: bool,
        reduced: bool,
        aspect: f32,
        tension: f32,
    ) -> &[f32; CAMERA_LEN] {
        // Media time moving forward advances the shot; pause, a seek or a loop wrap does not
        // (at most one capped frame), so the camera never jumps with the song.
        let moved = time - self.last_time;
        let media = if moved.is_finite() && moved > 0.0 {
            frame(moved as f32)
        } else {
            0.0
        };
        if time.is_finite() {
            self.last_time = time;
        }
        let goal = unit(tension / STORM_TENSION);
        (self.mood, self.mood_velocity) =
            spring(self.mood, self.mood_velocity, goal, MOOD_RATE, media);
        self.phase = (self.phase + media / ARC_SECONDS).fract();
        let (mood, sweep) = if reduced {
            ((BUILD_TENSION / STORM_TENSION), 0.0)
        } else {
            (self.mood.clamp(0.0, 1.0), arc(self.phase))
        };
        let [az0, polar0, _] = shot();
        let base = distance(mood);
        let polar_base = polar0 - STORM_LIFT * mood;
        let window = [
            (-NUDGE_AZIMUTH, NUDGE_AZIMUTH),
            (-NUDGE_POLAR_UP, POLAR_MAX - polar_base),
            (DISTANCE_MIN - base, DISTANCE_MAX - base),
        ];
        let dt = frame(delta);
        for axis in 0..3 {
            let (lo, hi) = window[axis];
            if held {
                let moved = if nudge[axis].is_finite() {
                    nudge[axis]
                } else {
                    0.0
                };
                self.offset[axis] = (self.offset[axis] + moved).clamp(lo, hi);
                self.velocity[axis] = 0.0;
            } else {
                (self.offset[axis], self.velocity[axis]) =
                    spring(self.offset[axis], self.velocity[axis], 0.0, SPRING, dt);
                self.offset[axis] = self.offset[axis].clamp(lo, hi);
            }
        }
        let azimuth = az0 + ARC * sweep + self.offset[0];
        let polar = (polar_base + self.offset[1]).min(POLAR_MAX);
        let scale = if aspect.is_finite() && aspect < NARROW {
            PULL_BACK
        } else {
            1.0
        };
        let r = (base + self.offset[2]).clamp(DISTANCE_MIN, DISTANCE_MAX) * scale;
        self.output = [
            TARGET[0] + r * polar.sin() * azimuth.sin(),
            TARGET[1] + r * polar.cos(),
            TARGET[2] + r * polar.sin() * azimuth.cos(),
            TARGET[0],
            TARGET[1],
            TARGET[2],
        ];
        &self.output
    }

    /// The nudge offsets (azimuth, polar, distance) for tests and diagnostics.
    pub fn offset(&self) -> [f32; 3] {
        self.offset
    }
}

/// Create the camera state once. Free with `camera_free`.
#[unsafe(no_mangle)]
pub extern "C" fn camera_new() -> *mut Camera {
    Box::into_raw(Box::new(Camera::new()))
}

/// Release a camera from `camera_new`. Null is ignored.
///
/// # Safety
/// `camera` is null or came from `camera_new` and has not been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn camera_free(camera: *mut Camera) {
    if !camera.is_null() {
        drop(unsafe { Box::from_raw(camera) });
    }
}

/// One frame; returns position x, y, z and target x, y, z (null for a null pointer).
/// `held` and `reduced` are flags (>= 0.5 means yes). Hostile numbers count as no movement.
///
/// # Safety
/// `camera` is null or a live pointer from `camera_new`.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn camera_step(
    camera: *mut Camera,
    time: f64,
    delta: f32,
    azimuth: f32,
    polar: f32,
    distance: f32,
    held: f32,
    reduced: f32,
    aspect: f32,
    tension: f32,
) -> *const f32 {
    unsafe { camera.as_mut() }.map_or(core::ptr::null(), |c| {
        c.step(
            time,
            delta,
            [azimuth, polar, distance],
            held >= 0.5,
            reduced >= 0.5,
            aspect,
            tension,
        )
        .as_ptr()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::testing::*;

    fn spherical(o: &[f32; CAMERA_LEN]) -> (f32, f32, f32) {
        let d = [o[0] - o[3], o[1] - o[4], o[2] - o[5]];
        let r = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        (d[0].atan2(d[2]), (d[1] / r).acos(), r)
    }

    fn shot() -> (f32, f32, f32) {
        let mut o = [0.0; CAMERA_LEN];
        o[..3].copy_from_slice(&SHOT);
        o[3..].copy_from_slice(&TARGET);
        spherical(&o)
    }

    #[test]
    fn the_arc_sweeps_both_sides_and_rests_at_its_ends() {
        let az0 = shot().0;
        let mut c = Camera::new();
        let (mut lo, mut hi, mut still) = (0.0f32, 0.0f32, 0);
        let mut last = f32::NAN;
        for i in 1..=(ARC_SECONDS as u32) * 60 {
            let o = *c.step(
                f64::from(i) / 60.0,
                DT,
                [0.0; 3],
                false,
                false,
                16.0 / 9.0,
                0.0,
            );
            let (az, polar, r) = spherical(&o);
            lo = lo.min(az - az0);
            hi = hi.max(az - az0);
            if (az - last).abs() < 1e-7 {
                still += 1;
            }
            last = az;
            assert!(
                polar <= POLAR_MAX + 1e-4 && (r - CALM_DISTANCE).abs() < 1e-3,
                "{polar} {r}"
            );
            assert_eq!(&o[3..], &TARGET);
        }
        assert!(hi > 0.99 * ARC && lo < -0.99 * ARC, "{lo} {hi}");
        assert!(hi <= ARC + 1e-4 && lo >= -ARC - 1e-4);
        // Brief stillness: about ARC_HOLD of the cycle rests at the two ends.
        let share = still as f32 / (ARC_SECONDS * 60.0);
        assert!((share - ARC_HOLD).abs() < 0.03, "{share}");
    }

    #[test]
    fn reduced_motion_has_no_drift_but_keeps_the_nudge_on_release() {
        let mut c = Camera::new();
        let first = *c.step(0.0, DT, [0.0; 3], false, true, 1.5, 0.0);
        c.step(0.1, DT, [0.3, 0.0, 0.0], true, true, 1.5, 0.0);
        for i in 0..10 * 60 {
            c.step(0.1, DT, [0.0; 3], false, true, 1.5, 0.0);
            assert!(c.offset()[0] >= 0.0, "{i}");
        }
        let back = *c.step(0.1, DT, [0.0; 3], false, true, 1.5, 0.0);
        assert!(
            (0..3).all(|k| (back[k] - first[k]).abs() < 1e-3),
            "{back:?}"
        );
    }

    #[test]
    fn the_nudge_is_held_inside_its_window() {
        let mut c = Camera::new();
        for _ in 0..100 {
            c.step(0.0, DT, [0.1, -0.1, 0.5], true, true, 1.5, 0.0);
        }
        let (_, polar, r) = spherical(&c.output);
        assert_eq!(c.offset()[0], NUDGE_AZIMUTH);
        assert!(
            (polar - (shot().1 - STORM_LIFT * BUILD_TENSION / STORM_TENSION - NUDGE_POLAR_UP))
                .abs()
                < 1e-3,
            "{polar}"
        );
        assert!((r - DISTANCE_MAX).abs() < 1e-3, "{r}");
        for _ in 0..100 {
            c.step(0.0, DT, [-0.1, 0.1, -0.5], true, true, 1.5, 0.0);
        }
        let (_, polar, r) = spherical(&c.output);
        assert_eq!(c.offset()[0], -NUDGE_AZIMUTH);
        assert!(
            polar <= POLAR_MAX + 1e-4 && (r - DISTANCE_MIN).abs() < 1e-3,
            "{polar} {r}"
        );
    }

    #[test]
    fn release_eases_back_within_three_seconds_without_overshoot() {
        for hz in [30.0, 60.0, 144.0] {
            let dt = 1.0 / hz as f32;
            let mut c = Camera::new();
            c.step(0.0, dt, [0.4, -0.2, 1.0], true, false, 1.5, 0.0);
            let start = c.offset();
            for i in 1..=(3.0 * hz) as u32 {
                c.step(
                    i as f64 * f64::from(dt),
                    dt,
                    [0.0; 3],
                    false,
                    false,
                    1.5,
                    0.0,
                );
                let now = c.offset();
                assert!(
                    now.iter().zip(start).all(|(x, s)| x * s >= 0.0),
                    "{hz}: overshoot {now:?}"
                );
            }
            let end = c.offset();
            assert!(
                end.iter()
                    .zip(start)
                    .all(|(x, s)| x.abs() <= 0.01 * s.abs()),
                "{hz}: {end:?}"
            );
        }
        let back = |hz: f64| {
            let mut c = Camera::new();
            c.step(
                0.0,
                (1.0 / hz) as f32,
                [0.4, 0.0, 0.0],
                true,
                false,
                1.5,
                0.0,
            );
            for i in 1..=(hz as u32) {
                c.step(
                    i as f64 / hz,
                    (1.0 / hz) as f32,
                    [0.0; 3],
                    false,
                    false,
                    1.5,
                    0.0,
                );
            }
            c.offset()[0]
        };
        assert!(
            (back(30.0) - back(144.0)).abs() < 1e-3,
            "frame-rate invariant"
        );
    }

    #[test]
    fn portrait_screens_pull_back() {
        let r =
            |aspect| spherical(Camera::new().step(0.0, DT, [0.0; 3], false, true, aspect, 0.0)).2;
        assert!((r(0.6) / r(1.5) - PULL_BACK).abs() < 1e-3);
        assert!((r(1.5) - BUILD_DISTANCE).abs() < 1e-3);
    }

    #[test]
    fn hostile_input_stays_finite() {
        let mut c = Camera::new();
        for a in HOSTILE {
            for b in HOSTILE {
                let o = *c.step(f64::from(a), b, [a, b, a], b >= 0.5, a >= 0.5, b, 0.0);
                assert!(o.iter().all(|v| v.is_finite()), "{a} {b} {o:?}");
                let (_, polar, r) = spherical(&o);
                assert!(polar <= POLAR_MAX + 1e-4 && r <= DISTANCE_MAX * PULL_BACK + 1e-3);
            }
        }
    }

    /// Distance from the target at the end of a run of `seconds` at `hz` with `tension(t)`.
    fn run(c: &mut Camera, from: f64, seconds: f64, hz: f64, tension: impl Fn(f64) -> f32) -> f32 {
        let mut o = [0.0; CAMERA_LEN];
        for i in 1..=(seconds * hz) as u32 {
            let t = from + f64::from(i) / hz;
            o = *c.step(
                t,
                (1.0 / hz) as f32,
                [0.0; 3],
                false,
                false,
                1.5,
                tension(t),
            );
        }
        spherical(&o).2
    }

    #[test]
    fn camera_follows_sustained_tension_without_onset_pumping() {
        // Calm, then a sustained storm: the frame widens monotonically, without overshoot.
        let mut c = Camera::new();
        let calm = run(&mut c, 0.0, 20.0, 60.0, |_| 0.0);
        assert!((calm - CALM_DISTANCE).abs() < 0.05, "calm {calm}");
        let mut last = calm;
        for i in 1..=30 * 60 {
            let o = *c.step(
                20.0 + f64::from(i) / 60.0,
                DT,
                [0.0; 3],
                false,
                false,
                1.5,
                0.8,
            );
            let r = spherical(&o).2;
            assert!(r >= last - 1e-4, "widening must not reverse: {last} -> {r}");
            assert!(r <= STORM_DISTANCE + 1e-3, "no overshoot: {r}");
            last = r;
        }
        assert!((last - STORM_DISTANCE).abs() < 0.05, "storm {last}");
        // Isolated one-frame peaks (single onsets) barely move the lens.
        let mut steady = Camera::new();
        let mut spiky = Camera::new();
        run(&mut steady, 0.0, 20.0, 60.0, |_| 0.2);
        run(&mut spiky, 0.0, 20.0, 60.0, |_| 0.2);
        let (mut most, mut swing) = (0.0f32, (f32::MAX, f32::MIN));
        for i in 1..=10 * 60 {
            let t = 20.0 + f64::from(i) / 60.0;
            let spike = if i % 30 == 0 { 1.0 } else { 0.2 };
            let a = spherical(steady.step(t, DT, [0.0; 3], false, false, 1.5, 0.2)).2;
            let b = spherical(spiky.step(t, DT, [0.0; 3], false, false, 1.5, spike)).2;
            most = most.max((a - b).abs());
            if i > 5 * 60 {
                swing = (swing.0.min(b - a), swing.1.max(b - a));
            }
        }
        assert!(most < 0.15, "spikes pushed the camera {most} m");
        assert!(
            swing.1 - swing.0 < 0.02,
            "the lens pumps with the onsets: {swing:?}"
        );
    }

    #[test]
    fn camera_pose_is_bounded_and_continuous_across_seek_and_loop() {
        let mut c = Camera::new();
        let mut previous = *c.step(0.0, DT, [0.0; 3], false, false, 1.5, 0.0);
        let mut t = 0.0;
        for i in 1..=120 * 60 {
            // A loop wrap every 7 s, a seek forward at 40 s and back at 80 s.
            t = match i {
                2400 => 300.0,
                4800 => 2.0,
                _ if i % 420 == 0 => 0.0,
                _ => t + f64::from(DT),
            };
            let tension = if (30 * 60..90 * 60).contains(&i) {
                0.9
            } else {
                0.1
            };
            let o = *c.step(t, DT, [0.0; 3], false, false, 1.5, tension);
            let moved = (0..3)
                .map(|k| (o[k] - previous[k]).powi(2))
                .sum::<f32>()
                .sqrt();
            assert!(moved < 0.02, "frame {i}: jumped {moved} m");
            let (az, polar, r) = spherical(&o);
            assert!(
                (DISTANCE_MIN - 1e-3..=DISTANCE_MAX + 1e-3).contains(&r),
                "{r}"
            );
            assert!(
                polar <= POLAR_MAX + 1e-4 && (az - shot().0).abs() <= ARC + 1e-3,
                "{az} {polar}"
            );
            assert_eq!(&o[3..], &TARGET);
            previous = o;
        }
    }

    #[test]
    fn camera_same_timeline_matches_at_30_and_144_hz() {
        let at = |hz: f64| {
            let mut c = Camera::new();
            run(&mut c, 0.0, 60.0, hz, |t| {
                if t > 15.0 && t < 40.0 { 0.7 } else { 0.15 }
            });
            *c.step(60.0, 0.0, [0.0; 3], false, false, 1.5, 0.15)
        };
        let (a, b) = (at(30.0), at(144.0));
        let gap = (0..3).map(|k| (a[k] - b[k]).powi(2)).sum::<f32>().sqrt();
        assert!(gap <= 0.02, "{gap} m: {a:?} vs {b:?}");
    }

    #[test]
    fn reduced_motion_keeps_the_composed_view_and_manual_nudge() {
        let mut c = Camera::new();
        let first = *c.step(0.0, DT, [0.0; 3], false, true, 1.5, 0.0);
        for i in 1..600 {
            let tension = (i % 2) as f32; // even a storm does not move it
            assert_eq!(
                *c.step(f64::from(i) / 6.0, DT, [0.0; 3], false, true, 1.5, tension),
                first
            );
        }
        assert!((spherical(&first).2 - BUILD_DISTANCE).abs() < 1e-3);
        let moved = *c.step(100.0, DT, [0.3, 0.0, 0.0], true, true, 1.5, 0.0);
        assert_ne!(moved, first);
    }
}
