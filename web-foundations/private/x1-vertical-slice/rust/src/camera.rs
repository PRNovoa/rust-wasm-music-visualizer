//! The camera: a calm drift around the composed shot that ignores the music, plus the
//! viewer's nudge inside a window, eased back by a critically damped spring on release.
//! JS forwards pointer deltas and copies the position and target into Three.js.

use crate::util::frame;
use std::f64::consts::TAU;

/// The composed shot (metres): camera position and the point it looks at.
pub const SHOT: [f32; 3] = [-2.6, 2.4, 7.2];
pub const TARGET: [f32; 3] = [0.0, 1.9, 0.0];
/// Drift: azimuth swing (12 degrees) and its period, push-in fraction and period, height
/// breath (polar radians) and period. Unrelated periods so the path never repeats exactly.
pub const DRIFT_AZIMUTH: f32 = 0.209;
pub const DRIFT_AZIMUTH_SECONDS: f64 = 40.0;
pub const DRIFT_PUSH: f32 = 0.06;
pub const DRIFT_PUSH_SECONDS: f64 = 53.0;
pub const DRIFT_BREATH: f32 = 0.025;
pub const DRIFT_BREATH_SECONDS: f64 = 29.0;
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

/// Nudge offsets (azimuth, polar, distance) and their spring velocities.
pub struct Camera {
    offset: [f32; 3],
    velocity: [f32; 3],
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
            output: [0.0; CAMERA_LEN],
        }
    }

    /// One frame. `time` is media time (drives the drift), `delta` the raw frame interval,
    /// `nudge` the pointer movement since the last frame (azimuth and polar radians,
    /// distance metres), `held` whether the pointer is down.
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        time: f64,
        delta: f32,
        nudge: [f32; 3],
        held: bool,
        reduced: bool,
        aspect: f32,
    ) -> &[f32; CAMERA_LEN] {
        let dt = frame(delta);
        let [az0, polar0, r0] = shot();
        let window = [
            (-NUDGE_AZIMUTH, NUDGE_AZIMUTH),
            (-NUDGE_POLAR_UP, POLAR_MAX - polar0),
            (DISTANCE_MIN - r0, DISTANCE_MAX - r0),
        ];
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
                // Exact critically damped step: the same path at any frame rate, no overshoot.
                let (x, v) = (self.offset[axis], self.velocity[axis]);
                let decay = (-SPRING * dt).exp();
                let k = v + SPRING * x;
                self.offset[axis] = (x + k * dt) * decay;
                self.velocity[axis] = (v - SPRING * k * dt) * decay;
            }
        }
        let t = if time.is_finite() && !reduced {
            time
        } else {
            0.0
        };
        let wave = |seconds: f64| (TAU * t / seconds).sin() as f32;
        let drift = if reduced { 0.0 } else { 1.0 };
        let azimuth = az0 + drift * DRIFT_AZIMUTH * wave(DRIFT_AZIMUTH_SECONDS) + self.offset[0];
        // The breath only rises: the shot already sits near the lowest allowed angle.
        let breath = drift * DRIFT_BREATH * (0.5 + 0.5 * wave(DRIFT_BREATH_SECONDS));
        let polar = (polar0 - breath + self.offset[1]).min(POLAR_MAX);
        let push = 1.0 + drift * DRIFT_PUSH * wave(DRIFT_PUSH_SECONDS);
        let scale = if aspect.is_finite() && aspect < NARROW {
            PULL_BACK
        } else {
            1.0
        };
        let r = (r0 * push + self.offset[2]).clamp(DISTANCE_MIN, DISTANCE_MAX) * scale;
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
) -> *const f32 {
    unsafe { camera.as_mut() }.map_or(core::ptr::null(), |c| {
        c.step(
            time,
            delta,
            [azimuth, polar, distance],
            held >= 0.5,
            reduced >= 0.5,
            aspect,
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
    fn the_drift_stays_in_the_window_and_moves() {
        let (az0, _, r0) = shot();
        let mut c = Camera::new();
        let (mut lo, mut hi) = (0.0f32, 0.0f32);
        for i in 0..200 * 60 {
            let o = *c.step(i as f64 / 60.0, DT, [0.0; 3], false, false, 16.0 / 9.0);
            let (az, polar, r) = spherical(&o);
            lo = lo.min(az - az0);
            hi = hi.max(az - az0);
            assert!(polar <= POLAR_MAX + 1e-4, "{polar}");
            assert!((r / r0 - 1.0).abs() <= DRIFT_PUSH + 1e-3, "{r}");
            assert_eq!(&o[3..], &TARGET);
        }
        assert!(
            hi > 0.9 * DRIFT_AZIMUTH && lo < -0.9 * DRIFT_AZIMUTH,
            "{lo} {hi}"
        );
        assert!(hi <= DRIFT_AZIMUTH + 1e-4 && lo >= -DRIFT_AZIMUTH - 1e-4);
    }

    #[test]
    fn reduced_motion_has_no_drift_but_keeps_the_nudge() {
        let mut c = Camera::new();
        let first = *c.step(0.0, DT, [0.0; 3], false, true, 1.5);
        for i in 1..600 {
            assert_eq!(
                *c.step(i as f64 / 6.0, DT, [0.0; 3], false, true, 1.5),
                first
            );
        }
        let moved = *c.step(100.0, DT, [0.3, 0.0, 0.0], true, true, 1.5);
        assert_ne!(moved, first);
    }

    #[test]
    fn the_nudge_is_held_inside_its_window() {
        let mut c = Camera::new();
        for _ in 0..100 {
            c.step(0.0, DT, [0.1, -0.1, 0.5], true, true, 1.5);
        }
        let (_, polar, r) = spherical(&c.output);
        assert_eq!(c.offset()[0], NUDGE_AZIMUTH);
        assert!(
            (polar - (shot().1 - NUDGE_POLAR_UP)).abs() < 1e-3,
            "{polar}"
        );
        assert!((r - DISTANCE_MAX).abs() < 1e-3, "{r}");
        for _ in 0..100 {
            c.step(0.0, DT, [-0.1, 0.1, -0.5], true, true, 1.5);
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
            c.step(0.0, dt, [0.4, -0.2, 1.0], true, false, 1.5);
            let start = c.offset();
            for i in 1..=(3.0 * hz) as u32 {
                c.step(i as f64 * f64::from(dt), dt, [0.0; 3], false, false, 1.5);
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
            c.step(0.0, (1.0 / hz) as f32, [0.4, 0.0, 0.0], true, false, 1.5);
            for i in 1..=(hz as u32) {
                c.step(
                    i as f64 / hz,
                    (1.0 / hz) as f32,
                    [0.0; 3],
                    false,
                    false,
                    1.5,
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
        let r = |aspect| spherical(Camera::new().step(0.0, DT, [0.0; 3], false, true, aspect)).2;
        assert!((r(0.6) / r(1.5) - PULL_BACK).abs() < 1e-3);
        assert!((r(1.5) - shot().2).abs() < 1e-3);
    }

    #[test]
    fn hostile_input_stays_finite() {
        let mut c = Camera::new();
        for a in HOSTILE {
            for b in HOSTILE {
                let o = *c.step(f64::from(a), b, [a, b, a], b >= 0.5, a >= 0.5, b);
                assert!(o.iter().all(|v| v.is_finite()), "{a} {b} {o:?}");
                let (_, polar, r) = spherical(&o);
                assert!(polar <= POLAR_MAX + 1e-4 && r <= DISTANCE_MAX * PULL_BACK + 1e-3);
            }
        }
    }
}
