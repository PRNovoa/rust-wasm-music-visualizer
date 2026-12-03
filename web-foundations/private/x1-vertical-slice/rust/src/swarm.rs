//! Firefly swarm: positions, size, colour and the four brightest as fog lights, from the
//! seed, media time and the Rust values. Three.js copies the output into an InstancedMesh.
//! Homes come from the same LCG as the JS layout code, so seed 427 gives the same swarm.

use crate::util::unit;
use std::f64::consts::TAU;

pub const SWARM_MAX: usize = 300;
pub const SWARM_LIGHTS: usize = 4;
/// Output: SWARM_MAX matrices (16 floats, column-major), SWARM_MAX RGB colours, then
/// SWARM_LIGHTS lights as x, y, z, level.
pub const SWARM_LEN: usize = SWARM_MAX * 16 + SWARM_MAX * 3 + SWARM_LIGHTS * 4;
/// The composed camera's ground position (three.js x, z); a firefly at the lens fills the
/// screen, and 2 m also covers its drift.
const CAMERA_XZ: (f64, f64) = (-2.6, 7.2);
const CAMERA_CLEAR: f64 = 2.0;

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
            if (home.x - CAMERA_XZ.0).hypot(home.z - CAMERA_XZ.1) > CAMERA_CLEAR {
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
        let reach = 0.25 + 0.6 * f64::from(unit(tension));
        let colours = SWARM_MAX * 16;
        for (i, h) in self.homes.iter().enumerate().take(count) {
            let s = t * h.speed;
            let b =
                (level * (0.35 + 0.65 * (0.5 + 0.5 * (t * h.blink * 3.0 + h.phase).sin()))) as f32;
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
        // The four brightest (first wins a tie) light the fog cards.
        let lights = SWARM_MAX * 19;
        let mut taken = [usize::MAX; SWARM_LIGHTS];
        for n in 0..SWARM_LIGHTS {
            let best =
                (0..count)
                    .filter(|i| !taken.contains(i))
                    .fold(None, |best: Option<usize>, i| match best {
                        Some(b) if self.brightness[i] <= self.brightness[b] => Some(b),
                        _ => Some(i),
                    });
            let at = lights + n * 4;
            match best {
                Some(i) => {
                    taken[n] = i;
                    self.output.copy_within(i * 16 + 12..i * 16 + 15, at); // its position
                    self.output[at + 3] = self.brightness[i];
                }
                None => self.output[at + 3] = 0.0,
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
            assert!((h.x - CAMERA_XZ.0).hypot(h.z - CAMERA_XZ.1) > CAMERA_CLEAR);
        }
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
    fn lights_are_the_four_brightest_of_the_first_count() {
        let mut s = Box::new(Swarm::new(427));
        for count in [SWARM_MAX, 120] {
            s.step(5.5, 0.8, 0.3, false, count);
            let mut levels: Vec<f32> = (0..count).map(|i| s.output[i * 16] - 0.5).collect();
            levels.sort_by(|a, b| b.total_cmp(a));
            for (n, expected) in levels.iter().take(SWARM_LIGHTS).enumerate() {
                let [x, y, z, level] = light(&s, n);
                assert!((level - expected).abs() < 1e-5, "{count}: light {n}");
                assert!(
                    (0..count).any(|i| position(&s, i) == [x, y, z]),
                    "{count}: light {n} sits on a drawn firefly"
                );
            }
        }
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
