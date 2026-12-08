//! Firefly swarm: positions, size, colour and four of them as fog lights, from the
//! seed, media time and the Rust values. Three.js copies the output into an InstancedMesh.
//! Homes come from the same LCG as the JS layout code, so seed 427 gives the same swarm.

use crate::util::unit;
use std::f64::consts::TAU;

pub const SWARM_MAX: usize = 300;
pub const SWARM_LIGHTS: usize = 4;
/// Output: SWARM_MAX matrices (16 floats, column-major), SWARM_MAX RGB colours, then
/// SWARM_LIGHTS lights as x, y, z, level.
pub const SWARM_LEN: usize = SWARM_MAX * 16 + SWARM_MAX * 3 + SWARM_LIGHTS * 4;
/// A firefly at the lens fills the screen: homes keep this far (metres, horizontally) from
/// every camera position rust/src/camera.rs can reach; 1.5 m plus the largest drift (0.85 m).
const CAMERA_CLEAR: f64 = 2.35;
/// Share of a firefly's brightness its own slow blink may take away.
const BLINK: f64 = 0.2;

/// Horizontal distance from (x, z) to the sector the camera can reach around Titania: the
/// composed azimuth +- (arc + nudge), from the closest nudged lens to the portrait pull-back.
fn from_cameras(x: f64, z: f64) -> f64 {
    use crate::camera::{
        ARC, DISTANCE_MAX, DISTANCE_MIN, NUDGE_AZIMUTH, NUDGE_POLAR_UP, PULL_BACK, SHOT,
        STORM_LIFT, TARGET,
    };
    let d = [
        SHOT[0] - TARGET[0],
        SHOT[1] - TARGET[1],
        SHOT[2] - TARGET[2],
    ];
    let r0 = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    let highest = f64::from((d[1] / r0).acos() - STORM_LIFT - NUDGE_POLAR_UP);
    let (inner, outer) = (
        f64::from(DISTANCE_MIN) * highest.sin(),
        f64::from(DISTANCE_MAX * PULL_BACK),
    );
    let composed = f64::from(d[0]).atan2(f64::from(d[2]));
    let (radius, angle) = (x.hypot(z), x.atan2(z));
    let apart =
        ((angle - composed + 3.0 * std::f64::consts::PI) % TAU - std::f64::consts::PI).abs();
    let beyond = (apart - f64::from(ARC + NUDGE_AZIMUTH)).max(0.0);
    let nearest = radius.clamp(inner, outer);
    // Law of cosines between the home and the nearest reachable lens.
    (radius * radius + nearest * nearest - 2.0 * radius * nearest * beyond.cos())
        .max(0.0)
        .sqrt()
}

#[derive(Clone, Copy, Default)]
struct Home {
    x: f64,
    y: f64,
    z: f64,
    phase: f64,
    speed: f64,
    blink: f64,
}

pub struct Swarm {
    homes: [Home; SWARM_MAX],
    brightness: [f32; SWARM_MAX],
    output: [f32; SWARM_LEN],
}

/// Next value in 0..1 of the LCG used across the scene (state * 1664525 + 1013904223).
fn next(state: &mut u32) -> f64 {
    *state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    f64::from(*state) / 4_294_967_296.0
}

impl Swarm {
    pub fn new(seed: u32) -> Self {
        let mut state = seed;
        let mut homes = [Home::default(); SWARM_MAX];
        let mut count = 0;
        while count < SWARM_MAX {
            let (angle, radius) = (next(&mut state) * TAU, 1.2 + next(&mut state) * 9.0);
            let home = Home {
                x: angle.cos() * radius,
                y: 0.3 + next(&mut state) * 2.6,
                z: angle.sin() * radius,
                phase: next(&mut state) * TAU,
                speed: 0.3 + next(&mut state) * 0.7,
                blink: 0.6 + next(&mut state) * 1.4,
            };
            if from_cameras(home.x, home.z) > CAMERA_CLEAR {
                homes[count] = home;
                count += 1;
            }
        }
        Swarm {
            homes,
            brightness: [0.0; SWARM_MAX],
            output: [0.0; SWARM_LEN],
        }
    }

    /// Place the first `count` fireflies at media time `time`. Reduced motion freezes the
    /// drift and the blink at t = 0; brightness still follows `fireflies`.
    pub fn step(
        &mut self,
        time: f64,
        fireflies: f32,
        tension: f32,
        reduced: bool,
        count: usize,
    ) -> &[f32; SWARM_LEN] {
        let count = count.min(SWARM_MAX);
        let t = if reduced || !time.is_finite() {
            0.0
        } else {
            time
        };
        let level = f64::from(unit(fireflies));
        // The music sets the brightness; each firefly's own blink only shades it by BLINK, so
        // a steady input reads steady (Designed, Task 12c: it swung 0.21..0.60 at input 0.6).
        let reach = 0.25 + 0.6 * f64::from(unit(tension));
        let colours = SWARM_MAX * 16;
        for (i, h) in self.homes.iter().enumerate().take(count) {
            let s = t * h.speed;
            let blink = 0.5 + 0.5 * (t * h.blink + h.phase).sin();
            let b = (level * (1.0 - BLINK + BLINK * blink)) as f32;
            self.brightness[i] = b;
            let size = 0.5 + b;
            let m = &mut self.output[i * 16..i * 16 + 16];
            m.fill(0.0);
            (m[0], m[5], m[10], m[15]) = (size, size, size, 1.0);
            m[12] = (h.x + (s + h.phase).sin() * reach) as f32;
            m[13] = (h.y + (s * 1.3 + h.phase * 2.0).sin() * reach * 0.5) as f32;
            m[14] = (h.z + (s * 0.8 + h.phase).cos() * reach) as f32;
            // Above 1 so bloom catches it; a warm yellow-green.
            self.output[colours + i * 3..colours + i * 3 + 3].copy_from_slice(&[
                2.0 * b,
                2.0 * b,
                (1.4 * f64::from(b)) as f32,
            ]);
        }
        // The first four fireflies light the fog cards: always the same ones, so the fog's
        // light drifts with them instead of jumping between fireflies every frame.
        let lights = SWARM_MAX * 19;
        for i in 0..SWARM_LIGHTS {
            let at = lights + i * 4;
            if i < count {
                self.output.copy_within(i * 16 + 12..i * 16 + 15, at); // its position
                self.output[at + 3] = self.brightness[i];
            } else {
                self.output[at + 3] = 0.0;
            }
        }
        &self.output
    }
}

/// Create a swarm from `seed`; free it with `swarm_free`.
#[unsafe(no_mangle)]
pub extern "C" fn swarm_new(seed: u32) -> *mut Swarm {
    Box::into_raw(Box::new(Swarm::new(seed)))
}

/// Release a swarm from `swarm_new`. Null is ignored.
///
/// # Safety
/// `swarm` is null or came from `swarm_new` and has not been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_free(swarm: *mut Swarm) {
    if !swarm.is_null() {
        drop(unsafe { Box::from_raw(swarm) });
    }
}

/// Advance the swarm; returns the output array (SWARM_LEN floats), null for a null swarm.
/// `reduced >= 0.5` means reduced motion; `count` is clamped to SWARM_MAX.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_step(
    swarm: *mut Swarm,
    time: f64,
    fireflies: f32,
    tension: f32,
    reduced: f32,
    count: u32,
) -> *const f32 {
    unsafe { swarm.as_mut() }.map_or(core::ptr::null(), |s| {
        s.step(time, fireflies, tension, reduced >= 0.5, count as usize)
            .as_ptr()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn light(s: &Swarm, n: usize) -> [f32; 4] {
        let at = SWARM_MAX * 19 + n * 4;
        s.output[at..at + 4].try_into().unwrap()
    }
    fn position(s: &Swarm, i: usize) -> [f32; 3] {
        s.output[i * 16 + 12..i * 16 + 15].try_into().unwrap()
    }

    #[test]
    fn same_seed_and_time_give_the_same_swarm() {
        let (mut a, mut b) = (Box::new(Swarm::new(427)), Box::new(Swarm::new(427)));
        a.step(12.3, 0.7, 0.4, false, SWARM_MAX);
        b.step(40.0, 0.2, 0.9, false, SWARM_MAX);
        b.step(12.3, 0.7, 0.4, false, SWARM_MAX);
        assert_eq!(a.output[..], b.output[..]);
        a.step(13.3, 0.7, 0.4, false, SWARM_MAX);
        assert_ne!(position(&a, 0), position(&b, 0), "time moves fireflies");
    }

    #[test]
    fn reduced_motion_holds_the_swarm_still() {
        let mut s = Box::new(Swarm::new(427));
        s.step(1.0, 0.7, 0.4, true, SWARM_MAX);
        let first = s.output;
        s.step(9.0, 0.7, 0.4, true, SWARM_MAX);
        assert_eq!(first[..], s.output[..]);
    }

    #[test]
    fn homes_keep_clear_of_the_camera() {
        let s = Swarm::new(427);
        for h in &s.homes {
            assert!(from_cameras(h.x, h.z) > CAMERA_CLEAR);
        }
        // The sector itself: the composed lens, a nudged one and the portrait pull-back.
        assert!(from_cameras(-2.6, 7.2) < 1e-6);
        assert!(from_cameras(-2.6 * 1.5, 7.2 * 1.5) < 1e-6);
        assert!(from_cameras(2.6, -7.2) > 10.0, "behind Titania");
    }

    #[test]
    fn brightness_and_size_follow_the_fireflies_value() {
        let mut s = Box::new(Swarm::new(427));
        s.step(3.0, 0.6, 0.5, false, SWARM_MAX);
        for i in 0..SWARM_MAX {
            let scale = s.output[i * 16];
            let red = s.output[SWARM_MAX * 16 + i * 3];
            assert!((0.5..=1.1).contains(&scale), "{i}: {scale}");
            assert!(
                (red / 2.0 - (scale - 0.5)).abs() < 1e-5,
                "colour is 2x brightness"
            );
        }
        s.step(3.0, 0.0, 0.5, false, SWARM_MAX);
        assert!(
            (0..SWARM_MAX).all(|i| s.output[i * 16] == 0.5),
            "dark swarm at fireflies 0"
        );
    }

    #[test]
    fn steady_music_gives_steady_fireflies_and_fixed_fog_lights() {
        let mut s = Box::new(Swarm::new(427));
        let (mut low, mut high) = ([f32::MAX; SWARM_LIGHTS], [0.0f32; SWARM_LIGHTS]);
        let mut last: Option<[[f32; 4]; SWARM_LIGHTS]> = None;
        for frame in 0..600 {
            s.step(frame as f64 / 60.0, 0.6, 0.3, false, SWARM_MAX);
            let now: [[f32; 4]; SWARM_LIGHTS] = core::array::from_fn(|n| light(&s, n));
            for n in 0..SWARM_LIGHTS {
                assert_eq!(
                    &now[n][..3],
                    &position(&s, n)[..],
                    "light {n} is firefly {n}"
                );
                low[n] = low[n].min(now[n][3]);
                high[n] = high[n].max(now[n][3]);
                if let Some(prev) = last {
                    let moved: f32 = (0..3).map(|k| (now[n][k] - prev[n][k]).powi(2)).sum();
                    assert!(moved.sqrt() < 0.05, "light {n} jumped at frame {frame}");
                }
            }
            last = Some(now);
        }
        for n in 0..SWARM_LIGHTS {
            assert!(
                low[n] >= 0.6 * (1.0 - BLINK as f32) - 1e-6 && high[n] <= 0.6,
                "{low:?} {high:?}"
            );
        }
        s.step(1.0, 0.6, 0.3, false, 2);
        assert_eq!(
            (light(&s, 2)[3], light(&s, 3)[3]),
            (0.0, 0.0),
            "only drawn fireflies light"
        );
    }

    #[test]
    fn hostile_input_stays_finite() {
        let mut s = Box::new(Swarm::new(0));
        for v in [f32::NAN, f32::INFINITY, -1.0, 100.0] {
            s.step(f64::from(v), v, v, false, 100_000);
            assert!(s.output.iter().all(|x| x.is_finite()), "{v}");
        }
    }
}
